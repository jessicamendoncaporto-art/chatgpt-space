exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return {
      statusCode: 405,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ error: "Método não permitido. Use GET." })
    };
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const apiConfigured = Boolean(apiKey) &&
    !apiKey.toLowerCase().includes("cole_sua_chave_aqui");

  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify({
      status: "ok",
      runtime: "node",
      model: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
      apiConfigured
    })
  };
};
