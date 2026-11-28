# ChatGPT Space

Chatbot Material Design 3 com backend serverless para o **Gemini 4 Hydrogen**.

## Stack
- Frontend: HTML, CSS e JavaScript puro.
- Backend: Netlify Function (Node.js).
- Modelo: `gemini-4-hydrogen`.
- API: Gemini API `generateContent`.
- A chave é lida exclusivamente no backend pela variável `GEMINI_API_KEY`.

## Configuração no Netlify
1. Importe este repositório como um site no Netlify.
2. Abra **Site configuration → Environment variables**.
3. Adicione `GEMINI_API_KEY` com sua chave criada no Google AI Studio.
4. Opcionalmente, adicione `GEMINI_MODEL=gemini-4-hydrogen`. O backend já usa esse modelo por padrão.
5. Faça um novo deploy.

Nunca coloque a chave no HTML, no JavaScript do navegador ou em arquivos versionados.

## Desenvolvimento local
Instale a Netlify CLI e execute:

```bash
npm install -g netlify-cli
netlify dev
```

Defina `GEMINI_API_KEY` no ambiente local antes de iniciar o servidor. Não envie arquivos com chaves ao Git.

## Endpoint
`POST /api/chat`

```json
{
  "messages": [
    { "role": "user", "text": "Olá!" },
    { "role": "model", "text": "Olá! Como posso ajudar?" },
    { "role": "user", "text": "Explique uma API." }
  ]
}
```

A função valida o histórico, aplica instruções de sistema, limita tamanho e quantidade de mensagens e trata erros de autenticação, quota e timeout.

## Escopo atual
O chat por texto está conectado. O botão de anexos ainda não envia arquivos ao modelo; imagem, vídeo, áudio e PDF ficam para uma próxima etapa com validação de tipo e limites de upload.
