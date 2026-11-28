const MODEL_ID = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const SYSTEM_INSTRUCTION = [
  "Você é o Space, um assistente de IA útil, preciso e cordial.",
  "Responda sempre em português brasileiro, a menos que o usuário peça outro idioma.",
  "Use linguagem clara, exemplos práticos e formatação legível.",
  "Não invente fatos, fontes, resultados de ferramentas ou ações que não executou.",
  "Quando não souber algo, diga isso com transparência."
].join("\n");

function json(statusCode,payload){
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(payload)
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return json(405,{error:"Método não permitido. Use POST."});
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json(503,{error:"Backend sem configuração. Adicione GEMINI_API_KEY nas variáveis de ambiente do Netlify."});
  }

  if (!/^[a-zA-Z0-9._-]+$/.test(MODEL_ID)) {
    return json(500,{error:"Identificador do modelo inválido."});
  }

  if (!event.body || Buffer.byteLength(event.body,"utf8") > 900000) {
    return json(413,{error:"Solicitação vazia ou acima do tamanho permitido."});
  }

  let body;
  try { body = JSON.parse(event.body); }
  catch { return json(400,{error:"O corpo precisa ser um JSON válido."}); }

  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return json(400,{error:"Envie entre 1 e 30 mensagens."});
  }

  let total = 0;
  const contents = [];
  for (const message of messages) {
    if (!message || !["user","model"].includes(message.role) ||
        typeof message.text !== "string" || !message.text.trim() ||
        message.text.length > 16000) {
      return json(400,{error:"Mensagem inválida ou acima de 16.000 caracteres."});
    }
    total += message.text.length;
    contents.push({role:message.role,parts:[{text:message.text}]});
  }

  if (total > 60000) {
    return json(413,{error:"Histórico muito grande. Inicie uma nova conversa."});
  }
  if (messages[messages.length-1].role !== "user") {
    return json(400,{error:"A última mensagem precisa ser do usuário."});
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),25000);

  try {
    const upstream = await fetch(`${API_BASE}/${MODEL_ID}:generateContent`,{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "x-goog-api-key":apiKey
      },
      body:JSON.stringify({
        systemInstruction:{parts:[{text:SYSTEM_INSTRUCTION}]},
        contents,
        generationConfig:{
          temperature:0.7,
          topP:0.95,
          maxOutputTokens:8192
        }
      }),
      signal:controller.signal
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("Gemini API error:",upstream.status,data?.error?.message || "Unknown error");
      if (upstream.status === 429) {
        return json(429,{error:"Quota ou limite de uso do Gemini atingido. Verifique o projeto no Google AI Studio."});
      }
      if (upstream.status === 401 || upstream.status === 403) {
        return json(502,{error:"O Google recusou a autenticação. Confira GEMINI_API_KEY e as permissões do projeto."});
      }
      return json(502,{error:`Gemini retornou HTTP ${upstream.status}. Verifique a disponibilidade do modelo e a configuração da API.`});
    }

    const candidate = data?.candidates?.[0];
    const text = candidate?.content?.parts
      ?.map(part => typeof part.text === "string" ? part.text : "")
      .join("")
      .trim();

    if (!text) {
      const reason = data?.promptFeedback?.blockReason;
      return json(502,{error:reason
        ? `Solicitação bloqueada pelo modelo (${reason}). Reformule e tente novamente.`
        : "Gemini não retornou texto nesta resposta."});
    }

    return json(200,{text,model:MODEL_ID,usage:data?.usageMetadata || null});
  } catch (error) {
    if (error?.name === "AbortError") {
      return json(504,{error:"O Gemini excedeu o tempo limite. Tente novamente."});
    }
    console.error("Backend Gemini error:",error);
    return json(500,{error:"Erro interno ao consultar o Gemini."});
  } finally {
    clearTimeout(timeout);
  }
};
