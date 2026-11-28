const $ = (selector) => document.querySelector(selector);
const messagesEl = $("#messages");
const promptBox = $("#prompt");
const content = $("#content");

const STORAGE_KEY = "space-conversations-v3";
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_SESSIONS = 20;
const MAX_MESSAGES_PER_SESSION = 60;
const MAX_STORED_CHARACTERS = 280000;
const volatileFiles = new Map();

let sessions = [];
let activeSessionId = null;
let busy = false;
let preparing = false;
let pendingFile = null;

const MIME_BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  pdf: "application/pdf",
  mp3: "audio/mp3", wav: "audio/wav", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac", aiff: "audio/aiff",
  mp4: "video/mp4", m4v: "video/mp4", mpeg: "video/mpeg", mpg: "video/mpg",
  mov: "video/mov", webm: "video/webm", avi: "video/avi", flv: "video/x-flv", wmv: "video/wmv", "3gp": "video/3gpp"
};

const ALLOWED_MIME_TYPES = new Set(Object.values(MIME_BY_EXTENSION));
const MIME_ALIASES = { "audio/x-wav": "audio/wav", "audio/mpeg": "audio/mp3", "video/quicktime": "video/mov", "video/x-msvideo": "video/avi", "video/x-ms-wmv": "video/wmv" };

function uid() {
  return window.crypto?.randomUUID?.() ||
    "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
}

function icon(name, className = "icon") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "/assets/icons.svg#" + name);
  svg.append(use);
  return svg;
}

function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3000);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    theme === "dark" ? "#08090b" : "#f1f1f2";
  try { localStorage.setItem("space-theme", theme); } catch {}
}

function setTheme() {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}

try {
  const savedTheme = localStorage.getItem("space-theme");
  if (savedTheme === "light" || savedTheme === "dark") applyTheme(savedTheme);
} catch {}

function loadSessions() {
  try {
    const currentStored = localStorage.getItem(STORAGE_KEY);
    const legacyStored = currentStored ? null : localStorage.getItem("space-conversations-v2");
    const raw = JSON.parse(currentStored || legacyStored || "[]");
    if (!Array.isArray(raw)) return;
    sessions = raw
      .filter((item) => item && typeof item.id === "string" && Array.isArray(item.messages))
      .map((item) => ({
        id: item.id,
        title: typeof item.title === "string" ? item.title.slice(0, 80) : "Conversa",
        updatedAt: Number(item.updatedAt) || Date.now(),
        messages: item.messages
          .filter((message) =>
            message &&
            ["user", "model"].includes(message.role) &&
            typeof message.text === "string"
          )
          .slice(-MAX_MESSAGES_PER_SESSION)
          .map((message) => ({
            id: typeof message.id === "string" ? message.id : uid(),
            role: message.role,
            text: message.text.slice(0, 16000),
            attachment: message.attachment && typeof message.attachment.name === "string"
              ? {
                  name: message.attachment.name.slice(0, 180),
                  mimeType: message.attachment.mimeType || "application/octet-stream",
                  size: Number(message.attachment.size) || 0
                }
              : null
          }))
      }))
      .filter((item) => item.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSIONS);

    if (legacyStored && !currentStored) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
      localStorage.removeItem("space-conversations-v2");
    }
  } catch {
    sessions = [];
    toast("Não foi possível recuperar o histórico salvo neste navegador.");
  }
}

function saveSessions() {
  try {
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    if (sessions.length > MAX_SESSIONS) sessions.length = MAX_SESSIONS;
    let chars = 0;

    for (const session of sessions) {
      if (session.messages.length > MAX_MESSAGES_PER_SESSION) {
        session.messages.splice(0, session.messages.length - MAX_MESSAGES_PER_SESSION);
      }
      while (session.messages.length) {
        const size = session.messages.reduce((sum, message) => sum + message.text.length, 0);
        if (chars + size <= MAX_STORED_CHARACTERS) {
          chars += size;
          break;
        }
        session.messages.shift();
      }
    }

    sessions = sessions.filter((session) => session.messages.length > 0);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    toast("O armazenamento local está cheio. Exclua conversas antigas.");
  }
}

function getActiveSession() {
  return sessions.find((session) => session.id === activeSessionId) || null;
}

function createSession() {
  const session = { id: uid(), title: "Nova conversa", updatedAt: Date.now(), messages: [] };
  sessions.unshift(session);
  activeSessionId = session.id;
  return session;
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function renderHistory() {
  const nav = $("#history");
  nav.replaceChildren();

  if (!sessions.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Suas conversas aparecerão aqui.";
    nav.append(empty);
    return;
  }

  for (const session of sessions) {
    const entry = document.createElement("div");
    entry.className = "history-entry" + (session.id === activeSessionId ? " active" : "");

    const open = document.createElement("button");
    open.type = "button";
    open.className = "history-item";
    open.title = session.title;
    open.disabled = busy;
    open.append(icon("message-circle", "icon history-icon"));
    const label = document.createElement("span");
    label.className = "history-entry-title";
    label.textContent = session.title;
    open.append(label);
    open.addEventListener("click", () => openSession(session.id));

    const date = document.createElement("span");
    date.className = "history-entry-date";
    date.textContent = formatDate(session.updatedAt);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "history-delete";
    remove.setAttribute("aria-label", "Excluir " + session.title);
    remove.title = "Excluir conversa";
    remove.append(icon("trash"));
    remove.disabled = busy;
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteSession(session.id);
    });

    entry.append(open, date, remove);
    nav.append(entry);
  }
}

function scrollToLatest(behavior = "smooth", force = false) {
  const nearBottom = content.scrollHeight - content.scrollTop - content.clientHeight < 180;
  if (!force && !nearBottom) return;
  requestAnimationFrame(() => content.scrollTo({ top: content.scrollHeight, behavior }));
}

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeHref(value) {
  try {
    const url = new URL(value.replace(/&amp;/g, "&"));
    if (url.protocol === "https:" || url.protocol === "http:") return escapeHTML(url.href);
  } catch {}
  return "";
}

function renderInline(source) {
  let text = escapeHTML(source);
  const codeTokens = [];
  text = text.replace(/\x60([^\x60]+)\x60/g, (_match, code) => {
    const token = "\u0000CODE" + codeTokens.length + "\u0000";
    codeTokens.push('<code class="inline-code">' + code + "</code>");
    return token;
  });
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_match, label, href) => {
    const safe = safeHref(href);
    return safe ? '<a href="' + safe + '" target="_blank" rel="noopener noreferrer">' + label + "</a>" : label;
  });
  text = text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/_(.+?)_/g, "<em>$1</em>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>");
  return text.replace(/\u0000CODE(\d+)\u0000/g, (_match, index) => codeTokens[Number(index)] || "");
}

function highlightCode(source, language) {
  const lang = String(language || "").toLowerCase();
  const keywords = new Set([
    "const","let","var","function","return","if","else","for","while","do","switch","case","break",
    "continue","try","catch","finally","throw","new","class","extends","this","super","import","export",
    "from","as","async","await","yield","typeof","instanceof","in","of","delete","void","static",
    "public","private","protected","interface","type","enum","implements","package","default",
    "def","lambda","pass","and","or","not","is","None","True","False","self","elif","except",
    "with","raise","assert","global","nonlocal","int","float","double","char","bool","string","long",
    "short","unsigned","signed","struct","typedef","sizeof","include","define","using","namespace",
    "std","auto","nullptr","NULL","SELECT","FROM","WHERE","JOIN","LEFT","RIGHT","INNER","OUTER","ON",
    "INSERT","INTO","VALUES","UPDATE","SET","DELETE","CREATE","TABLE","INDEX","PRIMARY","KEY",
    "FOREIGN","REFERENCES","ORDER","BY","GROUP","HAVING","LIMIT","OFFSET","DISTINCT","AND","OR","NOT",
    "TRUE","FALSE"
  ]);
  const tokenPattern = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|<!--[\s\S]*?-->|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b|[{}()[\].,;:+*/%=!<>?&|~-]/g;
  let output = "";
  let cursor = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const token = match[0];
    output += escapeHTML(source.slice(cursor, match.index));
    let tokenClass = "punctuation";
    if (/^(?:\/\/|\/\*|<!--)/.test(token) || (token.startsWith("#") && ["python","py","bash","sh","yaml","yml"].includes(lang))) tokenClass = "comment";
    else if (token.startsWith("#")) tokenClass = "keyword";
    else if (/^["'\x60]/.test(token)) tokenClass = "string";
    else if (/^\d/.test(token)) tokenClass = "number";
    else if (keywords.has(token) || (lang === "sql" && keywords.has(token.toUpperCase()))) tokenClass = "keyword";
    else if (/^[A-Z_][A-Z0-9_]*$/.test(token)) tokenClass = "constant";
    else if (/^[A-Za-z_$]/.test(token)) tokenClass = "identifier";
    output += '<span class="token ' + tokenClass + '">' + escapeHTML(token) + "</span>";
    cursor = match.index + token.length;
  }
  return output + escapeHTML(source.slice(cursor));
}

function parseMarkdownTableRow(line) {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|") && !value.endsWith("\\|")) value = value.slice(0, -1);
  const cells = [];
  let cell = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "\\" && value[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (char === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function isMarkdownTableDivider(line) {
  if (!line || !line.includes("|")) return false;
  return parseMarkdownTableRow(line).every(cell => /^:?-{3,}:?$/.test(cell));
}

function renderMarkdownTable(headerLine, dividerLine, bodyLines) {
  const headers = parseMarkdownTableRow(headerLine);
  const dividers = parseMarkdownTableRow(dividerLine);
  const alignments = headers.map((_cell, index) => {
    const divider = dividers[index] || "---";
    if (divider.startsWith(":") && divider.endsWith(":")) return "center";
    if (divider.endsWith(":")) return "right";
    return "left";
  });
  const renderCells = (cells, tag) => headers.map((_header, index) => {
    const align = alignments[index];
    const scope = tag === "th" ? ' scope="col"' : "";
    return "<" + tag + scope + ' class="align-' + align + '">' +
      renderInline(cells[index] || "") + "</" + tag + ">";
  }).join("");
  return '<div class="markdown-table-wrap"><table class="markdown-table"><thead><tr>' +
    renderCells(headers, "th") + "</tr></thead><tbody>" +
    bodyLines.map(line => "<tr>" + renderCells(parseMarkdownTableRow(line), "td") + "</tr>").join("") +
    "</tbody></table></div>";
}

function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const output = [];
  let paragraph = [];
  let listType = null;
  let listStart = 1;
  let listItems = [];
  let quoteLines = [];
  let inCode = false;
  let codeLanguage = "";
  let codeLines = [];
  let fenceCharacter = "";
  let fenceLength = 0;

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push("<p>" + paragraph.map(renderInline).join("<br>") + "</p>");
      paragraph = [];
    }
  };
  const flushList = () => {
    if (!listType) return;
    const start = listType === "ol" && listStart !== 1 ? ' start="' + listStart + '"' : "";
    const items = listItems.map(item => {
      if (item.task !== null) {
        const checked = item.task ? " checked" : "";
        const label = item.task ? "Concluída" : "Pendente";
        return '<li class="task-list-item"><input type="checkbox" disabled' + checked +
          ' aria-label="Tarefa ' + label + '">' + renderInline(item.text) + "</li>";
      }
      return "<li>" + renderInline(item.text) + "</li>";
    }).join("");
    const taskClass = listItems.some(item => item.task !== null) ? ' class="task-list"' : "";
    output.push("<" + listType + taskClass + start + ">" + items + "</" + listType + ">");
    listType = null;
    listStart = 1;
    listItems = [];
  };
  const flushQuote = () => {
    if (!quoteLines.length) return;
    output.push("<blockquote><p>" + quoteLines.map(renderInline).join("<br>") + "</p></blockquote>");
    quoteLines = [];
  };
  const flushCode = () => {
    const safeLanguage = escapeHTML(codeLanguage || "código");
    const highlightedLines = codeLines.map(line =>
      '<span class="code-line">' + highlightCode(line, codeLanguage) + "</span>"
    ).join("");
    output.push(
      '<div class="code-block"><div class="code-block-head">' +
      '<span class="code-language"><span class="code-language-dot"></span>' + safeLanguage + "</span>" +
      '<button type="button" class="code-copy" data-copy-code aria-label="Copiar bloco de código">' +
      '<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#copy"></use></svg><span>Copiar</span></button>' +
      '</div><pre tabindex="0" aria-label="Código ' + safeLanguage + '"><code>' +
      highlightedLines + "</code></pre></div>"
    );
    codeLines = [];
    codeLanguage = "";
    fenceCharacter = "";
    fenceLength = 0;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = line.match(/^\s*(\x60{3,}|~{3,})\s*([\w#+.-]*)?.*$/);
    if (fence && !inCode) {
      flushParagraph();
      flushList();
      flushQuote();
      inCode = true;
      fenceCharacter = fence[1][0];
      fenceLength = fence[1].length;
      codeLanguage = fence[2] || "código";
      continue;
    }
    if (inCode) {
      const closingFence = line.match(/^\s*(\x60{3,}|~{3,})\s*$/);
      if (closingFence && closingFence[1][0] === fenceCharacter && closingFence[1].length >= fenceLength) {
        flushCode();
        inCode = false;
      } else {
        codeLines.push(line);
      }
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }
    if (line.includes("|") && isMarkdownTableDivider(lines[index + 1])) {
      flushParagraph();
      flushList();
      flushQuote();
      const bodyLines = [];
      let next = index + 2;
      while (next < lines.length && lines[next].trim() && lines[next].includes("|")) {
        bodyLines.push(lines[next]);
        next += 1;
      }
      output.push(renderMarkdownTable(line, lines[index + 1], bodyLines));
      index = next - 1;
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushParagraph();flushList();flushQuote();
      output.push('<hr class="markdown-rule">');
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();flushList();flushQuote();
      const level = heading[1].length;
      output.push("<h" + level + ">" + renderInline(heading[2]) + "</h" + level + ">");
      continue;
    }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      flushParagraph();flushList();
      quoteLines.push(quote[1]);
      continue;
    }
    flushQuote();
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ordered || unordered) {
      flushParagraph();
      const type = ordered ? "ol" : "ul";
      if (listType && listType !== type) flushList();
      if (!listType) {
        listType = type;
        listStart = ordered ? Number(ordered[1]) || 1 : 1;
      }
      const itemText = ordered ? ordered[2] : unordered[1];
      const task = itemText.match(/^\[([ xX])\]\s+(.+)$/);
      listItems.push({text:task ? task[2] : itemText,task:task ? task[1].toLowerCase() === "x" : null});
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();flushList();flushQuote();
  if (inCode) flushCode();
  return output.join("");
}
function fileKind(mimeType) {
  if (mimeType.startsWith("image/")) return "file-image";
  if (mimeType.startsWith("video/")) return "file-video";
  if (mimeType.startsWith("audio/")) return "file-audio";
  if (mimeType === "application/pdf") return "file-pdf";
  return "file";
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function createFileCard(attachment, temporary = false) {
  const card = document.createElement("div");
  card.className = "file-card" + (temporary ? " temporary-file-card" : "");
  const iconWrap = document.createElement("span");
  iconWrap.className = "file-card-icon";
  iconWrap.append(icon(fileKind(attachment.mimeType)));
  const meta = document.createElement("span");
  meta.className = "file-card-meta";
  const name = document.createElement("strong");
  name.textContent = attachment.name;
  const details = document.createElement("small");
  details.textContent = formatBytes(attachment.size) +
    (temporary ? " · pronto para enviar" : " · anexo enviado");
  meta.append(name, details);
  card.append(iconWrap, meta);
  return card;
}

function updateHeader() {
  const session = getActiveSession();
  $("#chatHeading").textContent = session?.title || "Nova conversa";
  $("#clearBtn").disabled = !session;
  $("#clearBtn").style.opacity = session ? "1" : ".45";
  $("#exportBtn").disabled = !session?.messages?.length;
  $("#exportBtn").style.opacity = session?.messages?.length ? "1" : ".45";
}

function addMessage(text, who, extraClass = "", options = {}) {
  const row = document.createElement("article");
  row.className = ("message " + who + " " + extraClass).trim();

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  if (who === "user") avatar.textContent = "ES";
  else avatar.append(icon("sparkles"));

  const body = document.createElement("div");
  body.className = "message-body";
  const name = document.createElement("div");
  name.className = "message-name";
  name.textContent = who === "user" ? "Você" : "Space · Gemini 4 Hydrogen";

  body.append(name);

  if (options.attachment) {
    body.append(createFileCard(options.attachment));
    if (!volatileFiles.has(options.messageId)) {
      const note = document.createElement("small");
      note.className = "attachment-note";
      note.textContent = "Anexe o arquivo novamente para consultá-lo mais uma vez.";
      body.append(note);
    }
  }

  const bubble = document.createElement("div");
  bubble.className = "message-text";
  bubble.dataset.rawText = text;
  if (who === "assistant" && !extraClass.includes("error")) {
    bubble.innerHTML = renderMarkdown(text);
  } else {
    bubble.textContent = text;
  }

  body.append(bubble);

  if (who === "assistant" && !extraClass.includes("error")) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "message-action";
    copy.dataset.copyMessage = "true";
    copy.setAttribute("aria-label", "Copiar resposta");
    copy.append(icon("copy"));
    const copyLabel = document.createElement("span");
    copyLabel.textContent = "Copiar resposta";
    copy.append(copyLabel);
    actions.append(copy);
    body.append(actions);
  }

  if (options.retryText) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "retry-button";
    retry.textContent = "Tentar novamente";
    retry.addEventListener("click", () => {
      if (row.previousElementSibling?.classList.contains("user")) row.previousElementSibling.remove();
      row.remove();
      send(options.retryText);
    });
    body.append(retry);
  }

  row.append(avatar, body);
  messagesEl.append(row);
  if (options.scroll !== false) scrollToLatest("smooth", who === "user");
  return row;
}

function showTyping(hasAttachment = false) {
  const status = hasAttachment ? "Analisando seu arquivo" : "Preparando sua resposta";
  const el = document.createElement("article");
  el.className = "message assistant thinking-message";
  el.id = "typing";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("aria-atomic", "true");
  el.innerHTML =
    '<div class="avatar thinking-avatar"><svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#sparkles"></use></svg></div>' +
    '<div class="message-body thinking-body">' +
      '<div class="message-name">Space <span class="thinking-caption">· em andamento</span></div>' +
      '<div class="thinking-card">' +
        '<div class="thinking-status"><span class="thinking-pulse"></span><span>' + status + '</span><span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>' +
        '<div class="thinking-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '</div>' +
    '</div>';
  messagesEl.append(el);
  scrollToLatest("smooth", true);
}
function setComposerStatus(message) {
  const status = $("#composerStatus");
  status.textContent = message;
  status.hidden = !message;
}

function resizeInput() {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 150) + "px";
}

function showPendingFile(file, mimeType) {
  pendingFile = { file, mimeType };
  $("#attachmentName").textContent = file.name;
  $("#attachmentMeta").textContent = formatBytes(file.size) + " · pronto para análise";
  const iconEl = $("#attachmentPreviewIcon");
  iconEl?.replaceChildren(icon(fileKind(mimeType)));
  $("#attachmentPreview").hidden = false;
  updateSendState();
}

function clearPendingFile() {
  pendingFile = null;
  $("#fileInput").value = "";
  $("#attachmentPreview").hidden = true;
  updateSendState();
}

function inferMimeType(file) {
  const detected = MIME_ALIASES[file.type] || file.type;
  if (detected && ALLOWED_MIME_TYPES.has(detected)) return detected;
  const extension = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
  return MIME_BY_EXTENSION[extension] || "";
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) return reject(new Error("Não foi possível ler o arquivo."));
      resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("Falha ao ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });
}

function renderSession(session) {
  messagesEl.replaceChildren();
  const hasMessages = Boolean(session?.messages?.length);
  $("#welcome").hidden = hasMessages;
  if (session) {
    for (const message of session.messages) {
      addMessage(
        message.text,
        message.role === "user" ? "user" : "assistant",
        "",
        { scroll: false, attachment: message.attachment, messageId: message.id }
      );
    }
  }
  updateHeader();
  renderHistory();
  scrollToLatest("auto", true);
}

function setSidebarOpen(isOpen) {
  const sidebar = $("#sidebar");
  const appShell = $("#app");
  const menuButton = $("#menuBtn");

  sidebar.classList.toggle("open", isOpen);
  appShell.classList.toggle("menu-open", isOpen);
  menuButton.setAttribute("aria-expanded", String(isOpen));
  menuButton.setAttribute("aria-label", isOpen ? "Fechar menu" : "Abrir menu");
  menuButton.replaceChildren(icon(isOpen ? "x" : "menu"));
}

function startNewChat() {
  if (busy) {
    toast("Aguarde a resposta atual antes de iniciar outra conversa.");
    return;
  }
  activeSessionId = null;
  messagesEl.replaceChildren();
  $("#welcome").hidden = false;
  promptBox.value = "";
  resizeInput();
  clearPendingFile();
  updateHeader();
  renderHistory();
  setSidebarOpen(false);
  scrollToLatest("auto", true);
  promptBox.focus();
}

function openSession(id) {
  if (busy) {
    toast("Aguarde a resposta atual antes de trocar de conversa.");
    return;
  }
  activeSessionId = id;
  const session = getActiveSession();
  if (!session) return;
  renderSession(session);
  setSidebarOpen(false);
}

function deleteSession(id) {
  if (busy) {
    toast("Aguarde a resposta atual antes de excluir uma conversa.");
    return;
  }
  const target = sessions.find((session) => session.id === id);
  target?.messages.forEach((message) => volatileFiles.delete(message.id));
  sessions = sessions.filter((session) => session.id !== id);
  if (activeSessionId === id) activeSessionId = null;
  saveSessions();
  renderSession(getActiveSession());
  if (!activeSessionId) {
    messagesEl.replaceChildren();
    $("#welcome").hidden = true;
    updateHeader();
  }
  toast("Conversa excluída.");
}

function clearCurrentChat() {
  const session = getActiveSession();
  if (session) deleteSession(session.id);
}

function compactHistory(session, newText) {
  const context = () => session.messages.reduce((sum, item) => sum + item.text.length, 0);
  while (session.messages.length >= MAX_MESSAGES_PER_SESSION ||
         (session.messages.length && context() + newText.length > 54000)) {
    if (session.messages.length < 2) break;
    const removed = session.messages.splice(0, 2);
    removed.forEach((message) => volatileFiles.delete(message.id));
  }
}

function updateSessionAfterMessage(session) {
  session.updatedAt = Date.now();
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  saveSessions();
  renderHistory();
  updateHeader();
}

function updateSendState() {
  $("#sendBtn").disabled = busy || preparing || (!promptBox.value.trim() && !pendingFile);
}

async function send(text) {
  text = text.trim();
  if (busy || preparing || (!text && !pendingFile)) return;
  if (text.length > 16000) {
    toast("Sua mensagem excede o limite de 16.000 caracteres.");
    return;
  }

  let filePayload = null;
  let attachmentMeta = null;
  if (pendingFile) {
    if (pendingFile.file.size > MAX_FILE_BYTES) {
      toast("O limite é 4 MB por arquivo. Escolha um arquivo menor.");
      return;
    }
    preparing = true;
    setComposerStatus("Preparando arquivo para envio…");
    updateSendState();
    $("#attachBtn").disabled = true;
    $("#removeAttachment").disabled = true;
    try {
      filePayload = await fileToBase64(pendingFile.file);
      attachmentMeta = {
        name: pendingFile.file.name,
        mimeType: pendingFile.mimeType,
        size: pendingFile.file.size
      };
    } catch (error) {
      preparing = false;
      setComposerStatus("");
      $("#attachBtn").disabled = false;
      $("#removeAttachment").disabled = false;
      updateSendState();
      toast(error.message || "Não foi possível ler o anexo.");
      return;
    }
    preparing = false;
    setComposerStatus("");
  }

  if (!text && attachmentMeta) {
    text = "Analise o arquivo anexado. Identifique seu conteúdo e apresente os principais pontos.";
  }

  let session = getActiveSession();
  if (!session) {
    session = createSession();
    activeSessionId = session.id;
  }

  compactHistory(session, text);
  const messageId = uid();
  const userMessage = {
    id: messageId,
    role: "user",
    text,
    attachment: attachmentMeta
  };
  session.messages.push(userMessage);
  if (filePayload && attachmentMeta) {
    // Keep only the most recently attached source available for follow-up questions.
    session.messages.forEach((message) => {
      if (message.id !== messageId && message.attachment) volatileFiles.delete(message.id);
    });
    volatileFiles.set(messageId, { name: attachmentMeta.name, mimeType: attachmentMeta.mimeType, data: filePayload });
  }

  if (session.title === "Nova conversa") {
    session.title = text.slice(0, 52) || attachmentMeta?.name || "Arquivo enviado";
  }
  updateSessionAfterMessage(session);

  $("#welcome").hidden = true;
  const userRow = addMessage(text, "user", "", {
    attachment: attachmentMeta,
    messageId
  });
  promptBox.value = "";
  resizeInput();
  clearPendingFile();
  busy = true;
  updateSendState();
  $("#attachBtn").disabled = true;
  $("#removeAttachment").disabled = true;
  promptBox.disabled = true;
  $("#newChat").disabled = true;
  renderHistory();
  showTyping(Boolean(attachmentMeta));

  try {
    const apiMessages = session.messages.slice(-30).map((message) => {
      const payload = volatileFiles.get(message.id);
      const missingAttachmentNote = message.attachment && !payload
        ? "\n[O anexo " + message.attachment.name + " não está disponível nesta sessão. Solicite que o usuário o envie novamente se precisar analisá-lo.]"
        : "";
      return {
        role: message.role,
        text: message.text + missingAttachmentNote,
        ...(payload ? { attachment: payload } : {})
      };
    });

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: apiMessages })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Falha ao consultar o backend.");
    if (typeof result.text !== "string" || !result.text.trim()) {
      throw new Error("O modelo retornou uma resposta vazia.");
    }

    session.messages.push({ id: uid(), role: "model", text: result.text, attachment: null });
    session.updatedAt = Date.now();
    updateSessionAfterMessage(session);
    addMessage(result.text, "assistant");
  } catch (error) {
    userRow.remove();
    session.messages = session.messages.filter((message) => message.id !== messageId);
    volatileFiles.delete(messageId);
    updateSessionAfterMessage(session);
    addMessage(
      "Não foi possível obter uma resposta. " + (error.message || "Erro inesperado."),
      "assistant",
      "error",
      { retryText: attachmentMeta ? null : text }
    );
    toast("Não foi possível consultar o Gemini.");
    checkHealth();
  } finally {
    $("#typing")?.remove();
    setComposerStatus("");
    busy = false;
    promptBox.disabled = false;
    $("#attachBtn").disabled = false;
    $("#removeAttachment").disabled = false;
    $("#newChat").disabled = false;
    renderHistory();
    updateSendState();
    promptBox.focus();
    scrollToLatest();
  }
}

function setFileSelection(file) {
  if (!file) return;
  if (file.size <= 0) {
    toast("O arquivo está vazio.");
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    toast("O limite é 4 MB por arquivo.");
    return;
  }
  const mimeType = inferMimeType(file);
  if (!mimeType) {
    toast("Formato não suportado. Use imagem, PDF, áudio ou vídeo compatível.");
    return;
  }
  showPendingFile(file, mimeType);
}

async function copyText(text, button) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const fallback = document.createElement("textarea");
      fallback.value = text;
      fallback.setAttribute("readonly", "");
      fallback.style.position = "fixed";
      fallback.style.opacity = "0";
      document.body.append(fallback);
      fallback.select();
      const copied = document.execCommand("copy");
      fallback.remove();
      if (!copied) throw new Error("Clipboard indisponível");
    }
    const label = button.querySelector("span") || button;
    const previousLabel = label.textContent;
    label.textContent = "Copiado";
    button.classList.add("copied");
    button.setAttribute("aria-label", "Conteúdo copiado");
    window.setTimeout(() => {
      label.textContent = previousLabel;
      button.classList.remove("copied");
      button.removeAttribute("aria-label");
    }, 1600);
  } catch {
    toast("Não foi possível copiar. Verifique a permissão da área de transferência.");
  }
}
function exportCurrentChat() {
  const session = getActiveSession();
  if (!session?.messages?.length) {
    toast("Não há mensagens para exportar.");
    return;
  }
  const markdown = [
    "# " + session.title,
    "",
    ...session.messages.flatMap((message) => [
      message.role === "user" ? "## Você" : "## Space",
      "",
      message.attachment ? "[Arquivo anexado: " + message.attachment.name + "]" : "",
      message.text,
      ""
    ])
  ].join("\n");
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const filename = session.title.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "").slice(0, 48) || "conversa";
  anchor.href = url;
  anchor.download = "space-" + filename + ".md";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Conversa exportada em Markdown.");
}

messagesEl.addEventListener("click", (event) => {
  const copyMessage = event.target.closest("[data-copy-message]");
  if (copyMessage) {
    const bubble = copyMessage.closest(".message")?.querySelector(".message-text");
    copyText(bubble?.dataset.rawText || bubble?.innerText || "", copyMessage);
    return;
  }
  const copyCode = event.target.closest("[data-copy-code]");
  if (copyCode) {
    const code = copyCode.closest(".code-block")?.querySelector("pre code");
    const rawCode = code
      ? Array.from(code.querySelectorAll(".code-line"), line => line.textContent).join("\n")
      : "";
    copyText(rawCode, copyCode);
  }
});

$("#themeTop").addEventListener("click", setTheme);
$("#themeSide").addEventListener("click", setTheme);
$("#menuBtn").addEventListener("click", () =>
  setSidebarOpen(!$("#sidebar").classList.contains("open"))
);
$("#sidebarScrim").addEventListener("click", () => setSidebarOpen(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("#sidebar").classList.contains("open")) {
    setSidebarOpen(false);
    $("#menuBtn").focus();
  }
});
$("#aboutBtn").addEventListener("click", () =>
  toast("Histórico local • Gemini 4 Hydrogen • arquivos multimodais")
);
$("#newChat").addEventListener("click", startNewChat);
$("#clearBtn").addEventListener("click", clearCurrentChat);
$("#exportBtn").addEventListener("click", exportCurrentChat);
$("#chatForm").addEventListener("submit", (event) => {
  event.preventDefault();
  send(promptBox.value);
});
promptBox.addEventListener("input", () => {
  resizeInput();
  updateSendState();
});
promptBox.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    send(promptBox.value);
  }
});
document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => send(button.dataset.prompt));
});

$("#attachBtn").addEventListener("click", () => $("#fileInput").click());
$("#removeAttachment").addEventListener("click", clearPendingFile);
$("#fileInput").addEventListener("change", (event) => {
  setFileSelection(event.target.files?.[0]);
  event.target.value = "";
});
$("#prompt").addEventListener("paste", (event) => {
  const item = Array.from(event.clipboardData?.items || []).find((entry) =>
    entry.kind === "file" && entry.type.startsWith("image/")
  );
  if (item) {
    const file = item.getAsFile();
    if (file) {
      event.preventDefault();
      setFileSelection(file);
    }
  }
});

async function checkHealth() {
  const dot = $("#modelDot");
  const label = $("#modelLabel");
  try {
    const response = await fetch("/api/health", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Servidor indisponível");
    const data = await response.json();
    if (data.apiConfigured) {
      dot.classList.remove("offline");
      label.textContent = data.model || "Gemini 4 Hydrogen";
      label.title = "Gemini pronto para receber mensagens e arquivos";
    } else {
      dot.classList.add("offline");
      label.textContent = "Configure a chave da API";
      label.title = "Defina GEMINI_API_KEY no ambiente do servidor";
    }
  } catch {
    dot.classList.add("offline");
    label.textContent = "Servidor indisponível";
    label.title = "Não foi possível alcançar o backend";
  }
}

loadSessions();
renderHistory();
const lastSession = sessions[0];
if (lastSession) {
  activeSessionId = lastSession.id;
  renderSession(lastSession);
} else {
  renderSession(null);
}
updateSendState();
checkHealth();
