const MODEL_ID = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SYSTEM_INSTRUCTION = [
  "Você é o Space, um assistente de IA útil, preciso e cordial.",
  "Responda em português brasileiro, a menos que o usuário peça outro idioma.",
  "Use linguagem clara, exemplos práticos e formatação legível.",
  "Não invente fatos, fontes, resultados de ferramentas ou ações que não executou.",
  "Quando não souber algo, diga isso com transparência."
].join("\n");

function response(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    },
    body: JSON.stringify(payload)
  };
}

const MAX_INLINE_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
  "application/pdf",
  "audio/wav", "audio/x-wav", "audio/mp3", "audio/aiff", "audio/aac", "audio/ogg", "audio/flac",
  "video/mp4", "video/mpeg", "video/mov", "video/avi", "video/x-flv", "video/mpg", "video/webm", "video/wmv", "video/3gpp"
]);

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return "Envie entre 1 e 30 mensagens na conversa.";
  }

  let total = 0;
  let totalFileBytes = 0;

  for (const message of messages) {
    if (
      !message ||
      !["user", "model"].includes(message.role) ||
      typeof message.text !== "string" ||
      !message.text.trim() ||
      message.text.length > 16000
    ) {
      return "Uma mensagem está vazia, inválida ou excede 16.000 caracteres.";
    }
    total += message.text.length;

    if (message.attachment !== undefined) {
      if (message.role !== "user" || !message.attachment ||
          typeof message.attachment !== "object") {
        return "Anexos só podem ser enviados em mensagens do usuário.";
      }
      const { mimeType, data, name } = message.attachment;
      if (typeof mimeType !== "string" || !ALLOWED_MIME_TYPES.has(mimeType)) {
        return "Formato não suportado. Envie imagem, PDF, áudio ou vídeo compatível.";
      }
      if (typeof data !== "string" || !data.length) {
        return "O conteúdo do arquivo anexado está ausente.";
      }
      if (data.length > Math.ceil(MAX_INLINE_FILE_BYTES / 3) * 4 + 8) {
        return "O arquivo excede o limite de 4 MB.";
      }
      if (name !== undefined && (typeof name !== "string" || name.length > 180)) {
        return "O nome do arquivo anexado é inválido.";
      }
      const decoded = Buffer.from(data, "base64");
      if (!decoded.length || decoded.length > MAX_INLINE_FILE_BYTES ||
          decoded.toString("base64").replace(/=+$/, "") !== data.replace(/=+$/, "")) {
        return "O arquivo está corrompido ou excede o limite de 4 MB.";
      }
      totalFileBytes += decoded.length;
    }
  }

  if (total > 60000) {
    return "O histórico excede 60.000 caracteres. Inicie uma nova conversa.";
  }
  if (totalFileBytes > MAX_INLINE_FILE_BYTES) {
    return "Envie somente um arquivo por solicitação, com até 4 MB.";
  }
  if (messages[messages.length - 1].role !== "user") {
    return "A última mensagem precisa ser enviada pelo usuário.";
  }
  return null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return response(405, { error: "Método não permitido. Use POST." });
  }

  if (!API_KEY || API_KEY.toLowerCase().includes("cole_sua_chave_aqui")) {
    return response(503, {
      error: "Configure GEMINI_API_KEY nas variáveis de ambiente do site no Netlify."
    });
  }

  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(MODEL_ID)) {
    return response(500, { error: "O identificador do modelo configurado é inválido." });
  }

  if (!event.body || Buffer.byteLength(event.body, "utf8") > 5800000) {
    return response(413, { error: "Solicitação vazia ou acima do limite de 5,8 MB." });
  }

  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return response(400, { error: "O corpo da solicitação precisa ser um JSON válido." });
  }

  const validationError = validateMessages(body?.messages);
  if (validationError) {
    return response(400, { error: validationError });
  }

  const contents = body.messages.map(({ role, text, attachment }) => {
    const parts = [{ text: attachment?.name ? text + "\\nArquivo anexado: " + attachment.name : text }];
    if (attachment?.data && attachment?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: attachment.mimeType,
          data: attachment.data
        }
      });
    }
    return { role, parts };
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);

  try {
    const upstream = await fetch(`${API_BASE}/${MODEL_ID}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": API_KEY
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 8192
        }
      }),
      signal: controller.signal
    });

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      console.error("Gemini API error:", upstream.status, data?.error?.message || "Unknown error");

      if (upstream.status === 429) {
        return response(429, {
          error: "A quota ou o limite de uso do Gemini foi atingido. Verifique seu projeto no Google AI Studio."
        });
      }

      if (upstream.status === 401 || upstream.status === 403) {
        return response(502, {
          error: "O Google recusou a autenticação. Confira GEMINI_API_KEY e as permissões do projeto."
        });
      }

      return response(502, {
        error: `O Gemini retornou HTTP ${upstream.status}. Verifique o modelo e a configuração da API.`
      });
    }

    const text = data?.candidates?.[0]?.content?.parts
      ?.map((part) => typeof part.text === "string" ? part.text : "")
      .join("")
      .trim();

    if (!text) {
      const reason = data?.promptFeedback?.blockReason;
      return response(502, {
        error: reason
          ? `A solicitação foi bloqueada pelo modelo (${reason}). Reformule e tente novamente.`
          : "O Gemini não retornou texto nesta resposta."
      });
    }

    return response(200, {
      text,
      model: MODEL_ID,
      usage: data?.usageMetadata || null
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      return response(504, { error: "O Gemini excedeu o tempo limite. Tente novamente." });
    }
    console.error("Netlify Gemini function error:", error);
    return response(500, { error: "Erro interno ao consultar o Gemini." });
  } finally {
    clearTimeout(timeout);
  }
};
