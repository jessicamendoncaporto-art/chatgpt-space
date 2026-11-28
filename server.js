require("dotenv").config();

const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const API_CONFIGURED = Boolean(API_KEY) && !API_KEY.toLowerCase().includes("cole_sua_chave_aqui");
const PUBLIC_DIR = path.join(__dirname, "public");
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SYSTEM_INSTRUCTION = [
  "Você é o Space, um assistente de IA útil, preciso e cordial.",
  "Responda em português brasileiro, a menos que o usuário peça outro idioma.",
  "Use linguagem clara, exemplos práticos e formatação legível.",
  "Não invente fatos, fontes, resultados de ferramentas ou ações que não executou.",
  "Quando não souber algo, diga isso com transparência."
].join("\n");

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: null
    }
  },
  crossOriginEmbedderPolicy: false
}));

app.use(express.json({ limit: "6mb", strict: true }));

const chatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 25,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Muitas mensagens em pouco tempo. Aguarde alguns minutos antes de tentar novamente."
  }
});

function isValidModelId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(value);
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

  let totalCharacters = 0;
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

    totalCharacters += message.text.length;

    if (message.attachment !== undefined) {
      if (message.role !== "user" || !message.attachment ||
          typeof message.attachment !== "object") {
        return "Anexos só podem ser enviados em mensagens do usuário.";
      }

      const { mimeType, data, name } = message.attachment;
      if (typeof mimeType !== "string" || !ALLOWED_MIME_TYPES.has(mimeType)) {
        return "Formato de arquivo não suportado. Envie uma imagem, PDF, áudio ou vídeo compatível.";
      }
      if (typeof data !== "string" || !data.length) {
        return "O conteúdo do arquivo anexado está ausente.";
      }
      if (data.length > Math.ceil(MAX_INLINE_FILE_BYTES / 3) * 4 + 8) {
        return "O arquivo excede o limite de 4 MB.";
      }
      if (name !== undefined &&
          (typeof name !== "string" || name.length > 180)) {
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

  if (totalCharacters > 60000) {
    return "O histórico excede 60.000 caracteres. Inicie uma nova conversa.";
  }
  if (totalFileBytes > MAX_INLINE_FILE_BYTES) {
    return "Envie apenas um arquivo por mensagem, com até 4 MB.";
  }
  if (messages[messages.length - 1].role !== "user") {
    return "A última mensagem precisa ser enviada pelo usuário.";
  }
  return null;
}

app.get("/api/health", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    status: "ok",
    runtime: "node",
    model: MODEL_ID,
    apiConfigured: API_CONFIGURED
  });
});

app.post("/api/chat", chatLimiter, async (req, res) => {
  if (!API_CONFIGURED) {
    return res.status(503).json({
      error: "A API ainda não foi configurada. Defina GEMINI_API_KEY no arquivo .env ou nas variáveis do servidor."
    });
  }

  if (!isValidModelId(MODEL_ID)) {
    return res.status(500).json({ error: "O identificador do modelo configurado é inválido." });
  }

  const messages = req.body?.messages;
  const validationError = validateMessages(messages);
  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const contents = messages.map(({ role, text, attachment }) => {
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
  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const upstream = await fetch(
      `${GEMINI_API_BASE}/${MODEL_ID}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_INSTRUCTION }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            topP: 0.95,
            maxOutputTokens: 8192
          }
        }),
        signal: controller.signal
      }
    );

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      const providerMessage = data?.error?.message || "Unknown provider error";
      console.error("Gemini API error:", upstream.status, providerMessage);

      if (upstream.status === 429) {
        return res.status(429).json({
          error: "O limite ou a quota do Gemini foi atingido. Verifique o uso do projeto no Google AI Studio."
        });
      }

      if (upstream.status === 401 || upstream.status === 403) {
        return res.status(502).json({
          error: "O Google recusou a autenticação. Confira GEMINI_API_KEY e as permissões do projeto."
        });
      }

      return res.status(502).json({
        error: `O Gemini retornou HTTP ${upstream.status}. Verifique a disponibilidade do modelo e a configuração da API.`
      });
    }

    const candidate = data?.candidates?.[0];
    const answer = candidate?.content?.parts
      ?.map((part) => typeof part.text === "string" ? part.text : "")
      .join("")
      .trim();

    if (!answer) {
      const reason = data?.promptFeedback?.blockReason;
      return res.status(502).json({
        error: reason
          ? `A solicitação foi bloqueada pelo modelo (${reason}). Reformule a mensagem e tente novamente.`
          : "O Gemini não retornou texto nesta resposta."
      });
    }

    res.set("Cache-Control", "no-store");
    return res.json({
      text: answer,
      model: MODEL_ID,
      usage: data?.usageMetadata || null
    });
  } catch (error) {
    if (error.name === "AbortError") {
      return res.status(504).json({
        error: "O Gemini excedeu o tempo limite de 60 segundos. Tente novamente."
      });
    }

    console.error("Chat endpoint error:", error);
    return res.status(500).json({
      error: "Ocorreu um erro interno ao consultar o Gemini."
    });
  } finally {
    clearTimeout(timeout);
  }
});

app.use(express.static(PUBLIC_DIR, {
  index: "index.html",
  etag: true,
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0
}));

app.get("*", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.use((error, _req, res, _next) => {
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "A solicitação excede o limite de 1 MB." });
  }

  if (error instanceof SyntaxError && "body" in error) {
    return res.status(400).json({ error: "O corpo da solicitação precisa ser um JSON válido." });
  }

  console.error("Server error:", error);
  return res.status(500).json({ error: "Erro interno do servidor." });
});

app.listen(PORT, () => {
  console.log(`Space rodando em http://localhost:${PORT}`);
  console.log(`Modelo: ${MODEL_ID}`);
  console.log(`Chave Gemini: ${API_KEY ? "configurada" : "não configurada"}`);
});
