# ChatGPT Space

Chatbot Material Design 3 em escala monocromática (preto e cinza), com Gemini 4 Hydrogen e backend Node.js.

## Recursos

- Tema escuro monocromático por padrão, com opção de tema claro em escala de cinza.
- Ícones SVG locais reutilizáveis, favicon e ícone para tela inicial.
- Histórico de até 20 conversas salvo no navegador.
- Renderização segura de Markdown, cópia de respostas e blocos de código.
- Exportação da conversa em Markdown.
- Anexos multimodais: imagens, PDFs, áudios e vídeos.
- A API Gemini é chamada exclusivamente pelo backend; a chave não é enviada ao navegador.

## Formatos multimodais

| Categoria | Formatos aceitos |
|---|---|
| Imagens | JPEG, PNG, WebP, HEIC, HEIF |
| Documentos | PDF |
| Áudio | WAV, MP3, AAC, OGG, FLAC, AIFF |
| Vídeo | MP4, MPEG, MOV, AVI, FLV, MPG, WebM, WMV, 3GPP |

- Limite: **um arquivo por mensagem**, até **4 MB**.
- O frontend converte o arquivo para Base64 e o backend valida o MIME type, o conteúdo e o tamanho antes de enviar ao Gemini em `inlineData`. Os tipos MIME de áudio e vídeo são normalizados no navegador para os formatos aceitos pelo endpoint Gemini.
- Arquivos não são gravados no histórico local como Base64. O nome e o tipo ficam no histórico; após recarregar a página, será necessário anexar o arquivo novamente para fazer novas perguntas sobre seu conteúdo.
- Quando se anexa um novo arquivo à mesma conversa, o aplicativo mantém disponível apenas o anexo mais recente para perguntas de acompanhamento.

## Deploy no Netlify

O `netlify.toml` publica `public/` e configura as funções Node em `netlify/functions/`.

1. Abra as configurações do site no Netlify.
2. Em **Environment variables**, adicione:
   - `GEMINI_API_KEY`: sua chave privada do Google AI Studio.
   - `GEMINI_MODEL`: opcional; padrão `gemini-4-hydrogen`.
3. Salve as variáveis.
4. Execute **Trigger deploy → Deploy site**.

Rotas:
- `GET /api/health` → Netlify Function `health`.
- `POST /api/chat` → Netlify Function `chat`.

A função limita o corpo da solicitação a 5,8 MB, valida até 30 mensagens e até 4 MB totais de dados multimodais.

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

Inicie em desenvolvimento com `npm run dev` ou em produção com `npm start`. Abra http://localhost:3000.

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

Informa se o backend está ativo, qual modelo está configurado e se a chave existe. Nunca retorna a chave secreta.

### `POST /api/chat`

Exemplo de mensagem simples:

```json
{
  "messages": [
    { "role": "user", "text": "Olá!" }
  ]
}
```

Exemplo de mensagem com imagem ou outro arquivo inline:

```json
{
  "messages": [
    {
      "role": "user",
      "text": "Descreva este arquivo.",
      "attachment": {
        "mimeType": "image/jpeg",
        "name": "foto.jpg",
        "data": "BASE64_SEM_PREFIXO_DATA_URL"
      }
    }
  ]
}
```

O backend transforma esse anexo em uma parte `inlineData` na chamada `generateContent` do Gemini.

## Estrutura

```text
chatgpt-space/
├── netlify/
│   └── functions/
│       ├── chat.js
│       └── health.js
├── public/
│   ├── assets/
│   │   ├── app-icon.svg
│   │   └── icons.svg
│   ├── app.js
│   ├── favicon.svg
│   ├── index.html
│   └── styles.css
├── .env.example
├── .gitignore
├── netlify.toml
├── package.json
├── server.js
└── README.md
```
