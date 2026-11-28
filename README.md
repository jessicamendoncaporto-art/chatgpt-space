# ChatGPT Space

Chatbot com interface Material Design 3 e backend Node.js/Express integrado ao **Gemini 4 Hydrogen**.

## Stack

- **Runtime:** Node.js 20 ou superior.
- **Servidor:** Express.
- **Frontend:** HTML semântico, CSS e JavaScript nativo em `public/`.
- **IA:** Gemini API `generateContent`.
- **Segurança:** Helmet, limite de requisições, validação do histórico e chave mantida no servidor.

## Executar localmente

1. Instale Node.js 20 ou superior.
2. Clone o repositório e entre na pasta.
3. Instale as dependências:

```bash
npm install
```

4. Copie `.env.example` para `.env` e preencha `GEMINI_API_KEY` com sua chave do Google AI Studio.
5. Inicie o servidor:

```bash
npm run dev
```

Abra http://localhost:3000.

Para executar em produção, use `npm start`.

## Variáveis de ambiente

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `GEMINI_API_KEY` | Sim para IA | — | Chave privada do Gemini |
| `GEMINI_MODEL` | Não | `gemini-4-hydrogen` | ID do modelo |
| `PORT` | Não | `3000` | Porta HTTP |
| `NODE_ENV` | Não | — | Ambiente de execução |
| `TRUST_PROXY` | Não | `0` | Defina `1` somente atrás de proxy confiável |

**Nunca** coloque a chave Gemini em arquivos públicos ou no JavaScript do navegador. O arquivo `.env` já está excluído do Git.

## Endpoints

### `GET /api/health`

Retorna o estado do servidor, modelo configurado e se a chave está presente. Não retorna a chave.

### `POST /api/chat`

Exemplo de corpo:

```json
{
  "messages": [
    { "role": "user", "text": "Olá!" },
    { "role": "model", "text": "Olá! Como posso ajudar?" },
    { "role": "user", "text": "Explique uma API." }
  ]
}
```

O endpoint valida até 30 mensagens, limita os textos e o histórico agregado, aplica limite de 25 requisições por IP a cada 10 minutos e define timeout de 60 segundos para a chamada ao Gemini.

## Estrutura

```text
chatgpt-space/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── .env.example
├── .gitignore
├── package.json
├── server.js
└── README.md
```

## Deploy

Publique em um host que execute aplicações Node.js (por exemplo, Render, Railway ou um VPS). Configure `GEMINI_API_KEY` e, opcionalmente, `GEMINI_MODEL` nas variáveis de ambiente do serviço, use `npm install` no build e `npm start` no comando de inicialização.

O projeto deixou de depender de Netlify Functions. O frontend e a API são servidos pela mesma aplicação Node.js.
