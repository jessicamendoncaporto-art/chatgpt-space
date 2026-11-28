# ChatGPT Space

Chatbot Material Design 3 com Gemini 4 Hydrogen e backend Node.js.

O projeto oferece dois modos de execução:

1. **Netlify:** frontend estático em `public/` e API executada como Netlify Functions (Node.js).
2. **Servidor Node.js próprio:** aplicação Express completa em `server.js`, adequada a Render, Railway ou VPS.

## Tecnologias

- Node.js 20+
- Express para execução em servidor próprio
- Netlify Functions para deploy no Netlify
- HTML, CSS e JavaScript nativo
- Gemini API `generateContent`
- Histórico de conversas salvo no navegador
- Renderização segura de Markdown, cópia de respostas e exportação em `.md`

## Deploy no Netlify

O arquivo `netlify.toml` configura a pasta `public` como diretório publicado e registra as funções Node.

1. Abra as configurações do site no Netlify.
2. Em **Environment variables**, adicione:
   - `GEMINI_API_KEY`: sua chave privada do Google AI Studio.
   - `GEMINI_MODEL`: opcional; padrão `gemini-4-hydrogen`.
3. Salve as variáveis.
4. Execute **Trigger deploy → Deploy site** para gerar um novo deploy.

Não altere o diretório publicado para a raiz do repositório. A configuração correta é `public`, já declarada em `netlify.toml`.

Rotas:
- `GET /api/health` → Netlify Function `health`.
- `POST /api/chat` → Netlify Function `chat`.

Se o site estava mostrando 404, o novo deploy deve passar a servir `public/index.html`. Depois, verifique se a variável `GEMINI_API_KEY` está configurada para o contexto de deploy correto.

## Executar como servidor Node.js / Express

Requer Node.js 20 ou superior.

```bash
npm install
```

Copie `.env.example` para `.env` e configure sua chave:

```env
GEMINI_API_KEY=sua_chave_aqui
GEMINI_MODEL=gemini-4-hydrogen
PORT=3000
```

Inicie em desenvolvimento:

```bash
npm run dev
```

Ou em produção:

```bash
npm start
```

Abra http://localhost:3000.

## Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `GEMINI_API_KEY` | — | Chave secreta da Gemini API |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | ID do modelo |
| `PORT` | `3000` | Porta do Express |
| `NODE_ENV` | — | Ambiente de execução |
| `TRUST_PROXY` | `0` | Use `1` apenas atrás de proxy confiável |

Nunca coloque a chave Gemini no código frontend. O arquivo `.env` está excluído do Git.

## Endpoints

### `GET /api/health`

Informa se o backend está ativo, modelo e presença da configuração da API. Nunca retorna a chave secreta.

### `POST /api/chat`

```json
{
  "messages": [
    { "role": "user", "text": "Olá!" },
    { "role": "model", "text": "Olá! Como posso ajudar?" },
    { "role": "user", "text": "Explique uma API." }
  ]
}
```

O backend valida o histórico, limita tamanho e quantidade de mensagens e trata os erros mais comuns da Gemini API.

O histórico do chat é salvo localmente no navegador atual (não é sincronizado entre dispositivos). As respostas aceitam títulos, listas, citações, links HTTP/HTTPS e blocos de código com ação de cópia. O botão de exportação baixa a conversa atual em Markdown.

## Estrutura

```text
chatgpt-space/
├── netlify/
│   └── functions/
│       ├── chat.js
│       └── health.js
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── .env.example
├── .gitignore
├── netlify.toml
├── package.json
├── server.js
└── README.md
```
