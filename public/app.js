const $ = (selector) => document.querySelector(selector);
const messagesEl = $("#messages");
const promptBox = $("#prompt");
const content = $("#content");

const STORAGE_KEY = "space-conversations-v2";
const MAX_SESSIONS = 20;
const MAX_MESSAGES_PER_SESSION = 60;
const MAX_STORED_CHARACTERS = 280000;

let sessions = [];
let activeSessionId = null;
let busy = false;

function uid() {
  return window.crypto?.randomUUID?.() ||
    "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
}

function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    theme === "dark" ? "#0f1420" : "#f4f6fb";
  try { localStorage.setItem("space-theme", theme); } catch {}
}

function setTheme() {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
}

try {
  const savedTheme = localStorage.getItem("space-theme");
  if (savedTheme === "light" || savedTheme === "dark") applyTheme(savedTheme);
} catch {}

function loadSessions() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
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
          .map((message) => ({ role: message.role, text: message.text.slice(0, 16000) }))
      }))
      .filter((item) => item.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSIONS);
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
  const session = {
    id: uid(),
    title: "Nova conversa",
    updatedAt: Date.now(),
    messages: []
  };
  sessions.unshift(session);
  activeSessionId = session.id;
  return session;
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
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
    const icon = document.createElement("span");
    icon.className = "history-entry-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "◷";
    const label = document.createElement("span");
    label.className = "history-entry-title";
    label.textContent = session.title;
    open.append(icon, label);
    open.addEventListener("click", () => openSession(session.id));

    const date = document.createElement("span");
    date.className = "history-entry-date";
    date.textContent = formatDate(session.updatedAt);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "history-delete";
    remove.setAttribute("aria-label", "Excluir " + session.title);
    remove.title = "Excluir conversa";
    remove.textContent = "×";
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
    const decoded = value.replace(/&amp;/g, "&");
    const url = new URL(decoded);
    if (url.protocol === "https:" || url.protocol === "http:") return escapeHTML(url.href);
  } catch {}
  return "";
}

function renderInline(source) {
  let text = escapeHTML(source);
  const codeTokens = [];
  text = text.replace(/\x60([^\x60]+)\x60/g, (_match, code) => {
    const token = "§§CODE" + codeTokens.length + "§§";
    codeTokens.push('<code class="inline-code">' + code + "</code>");
    return token;
  });
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_match, label, href) => {
    const safe = safeHref(href);
    return safe
      ? '<a href="' + safe + '" target="_blank" rel="noopener noreferrer">' + label + "</a>"
      : label;
  });
  text = text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/_(.+?)_/g, "<em>$1</em>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>");
  return text.replace(/§§CODE(\d+)§§/g, (_match, index) => codeTokens[Number(index)] || "");
}

function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const output = [];
  let paragraph = [];
  let listType = null;
  let listItems = [];
  let inCode = false;
  let codeLanguage = "";
  let codeLines = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push("<p>" + paragraph.map(renderInline).join("<br>") + "</p>");
      paragraph = [];
    }
  };
  const flushList = () => {
    if (!listType) return;
    const tag = listType === "ol" ? "ol" : "ul";
    output.push("<" + tag + ">" + listItems.map((item) => "<li>" + renderInline(item) + "</li>").join("") + "</" + tag + ">");
    listType = null;
    listItems = [];
  };
  const flushCode = () => {
    const code = codeLines.join("\n");
    output.push(
      '<div class="code-block"><div class="code-block-head"><span>' +
      escapeHTML(codeLanguage || "código") +
      '</span><button type="button" class="code-copy" data-copy-code aria-label="Copiar código">Copiar código</button></div><pre><code>' +
      escapeHTML(code) +
      "</code></pre></div>"
    );
    codeLines = [];
    codeLanguage = "";
  };

  for (const line of lines) {
    const fence = line.match(/^\x60{3}\s*([\w#+.-]*)\s*$/);
    if (fence && !inCode) {
      flushParagraph();
      flushList();
      inCode = true;
      codeLanguage = fence[1] || "código";
      continue;
    }
    if (inCode && line.trim().startsWith("\x60\x60\x60")) {
      flushCode();
      inCode = false;
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      output.push("<h" + level + ">" + renderInline(heading[2]) + "</h" + level + ">");
      continue;
    }

    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      flushList();
      output.push("<blockquote>" + renderInline(quote[1]) + "</blockquote>");
      continue;
    }

    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ordered || unordered) {
      flushParagraph();
      const type = ordered ? "ol" : "ul";
      if (listType && listType !== type) flushList();
      listType = type;
      listItems.push((ordered || unordered)[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  if (inCode) flushCode();
  return output.join("");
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
  avatar.textContent = who === "user" ? "ES" : "✦";

  const body = document.createElement("div");
  body.className = "message-body";

  const name = document.createElement("div");
  name.className = "message-name";
  name.textContent = who === "user" ? "Você" : "Space · Gemini 4 Hydrogen";

  const bubble = document.createElement("div");
  bubble.className = "message-text";
  bubble.dataset.rawText = text;
  if (who === "assistant" && !extraClass.includes("error")) {
    bubble.innerHTML = renderMarkdown(text);
  } else {
    bubble.textContent = text;
  }

  body.append(name, bubble);

  if (who === "assistant" && !extraClass.includes("error")) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "message-action";
    copy.dataset.copyMessage = "true";
    copy.setAttribute("aria-label", "Copiar resposta");
    copy.textContent = "Copiar";
    actions.append(copy);
    body.append(actions);
  }

  if (options.retryText) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "retry-button";
    retry.textContent = "Tentar novamente";
    retry.addEventListener("click", () => {
      const previous = row.previousElementSibling;
      if (previous?.classList.contains("user")) previous.remove();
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

function showTyping() {
  const el = document.createElement("article");
  el.className = "message assistant";
  el.id = "typing";
  el.innerHTML =
    '<div class="avatar">✦</div><div class="message-body"><div class="message-name">Gemini 4 Hydrogen</div><div class="message-text typing"><i></i><i></i><i></i></div></div>';
  messagesEl.append(el);
  scrollToLatest("smooth", true);
}

function resizeInput() {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 150) + "px";
}

function renderSession(session) {
  messagesEl.replaceChildren();
  const hasMessages = Boolean(session?.messages?.length);
  $("#welcome").hidden = hasMessages;
  if (session) {
    for (const message of session.messages) {
      addMessage(message.text, message.role === "user" ? "user" : "assistant", "", { scroll: false });
    }
  }
  updateHeader();
  renderHistory();
  scrollToLatest("auto", true);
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
  updateHeader();
  renderHistory();
  $("#sidebar").classList.remove("open");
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
  $("#sidebar").classList.remove("open");
}

function deleteSession(id) {
  if (busy) {
    toast("Aguarde a resposta atual antes de excluir uma conversa.");
    return;
  }
  sessions = sessions.filter((session) => session.id !== id);
  if (activeSessionId === id) activeSessionId = null;
  saveSessions();
  renderSession(getActiveSession());
  if (!activeSessionId) {
    messagesEl.replaceChildren();
    $("#welcome").hidden = false;
    updateHeader();
  }
  toast("Conversa excluída.");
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
      message.text,
      ""
    ])
  ].join("\n");

  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const filename = session.title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "conversa";

  anchor.href = url;
  anchor.download = "space-" + filename + ".md";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Conversa exportada em Markdown.");
}

function clearCurrentChat() {
  const session = getActiveSession();
  if (!session) return;
  deleteSession(session.id);
}

function compactHistory(session, newText) {
  const context = () => session.messages.reduce((sum, item) => sum + item.text.length, 0);
  while (session.messages.length >= MAX_MESSAGES_PER_SESSION ||
         (session.messages.length && context() + newText.length > 54000)) {
    if (session.messages.length < 2) break;
    session.messages.splice(0, 2);
  }
}

function updateSessionAfterMessage(session) {
  session.updatedAt = Date.now();
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  saveSessions();
  renderHistory();
  updateHeader();
}

async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  if (text.length > 16000) {
    toast("Sua mensagem excede o limite de 16.000 caracteres.");
    return;
  }

  let session = getActiveSession();
  if (!session) {
    session = createSession();
    activeSessionId = session.id;
  }

  compactHistory(session, text);
  session.messages.push({ role: "user", text });
  session.title = session.messages.find((item) => item.role === "user")?.text.slice(0, 52) || "Nova conversa";
  updateSessionAfterMessage(session);

  $("#welcome").hidden = true;
  addMessage(text, "user");
  promptBox.value = "";
  resizeInput();
  busy = true;
  $("#sendBtn").disabled = true;
  promptBox.disabled = true;
  $("#newChat").disabled = true;
  renderHistory();
  showTyping();

  try {
    const apiMessages = session.messages.slice(-30);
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

    session.messages.push({ role: "model", text: result.text });
    session.updatedAt = Date.now();
    updateSessionAfterMessage(session);
    addMessage(result.text, "assistant");
  } catch (error) {
    session.messages.pop();
    updateSessionAfterMessage(session);
    addMessage(
      "Não foi possível obter uma resposta. " +
      (error.message || "Erro inesperado.") +
      " Confira se GEMINI_API_KEY está configurada no servidor.",
      "assistant",
      "error",
      { retryText: text }
    );
    toast("Não foi possível consultar o Gemini.");
    checkHealth();
  } finally {
    $("#typing")?.remove();
    busy = false;
    promptBox.disabled = false;
    $("#newChat").disabled = false;
    renderHistory();
    $("#sendBtn").disabled = !promptBox.value.trim();
    promptBox.focus();
    scrollToLatest();
  }
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const old = button.textContent;
    button.textContent = "Copiado";
    setTimeout(() => { button.textContent = old; }, 1400);
  } catch {
    toast("Não foi possível copiar. Verifique a permissão da área de transferência.");
  }
}

messagesEl.addEventListener("click", (event) => {
  const copyMessage = event.target.closest("[data-copy-message]");
  if (copyMessage) {
    const row = copyMessage.closest(".message");
    const bubble = row?.querySelector(".message-text");
    const text = bubble?.dataset.rawText || bubble?.innerText || "";
    copyText(text, copyMessage);
    return;
  }

  const copyCode = event.target.closest("[data-copy-code]");
  if (copyCode) {
    const code = copyCode.closest(".code-block")?.querySelector("pre code")?.innerText || "";
    copyText(code, copyCode);
  }
});

$("#themeTop").addEventListener("click", setTheme);
$("#themeSide").addEventListener("click", setTheme);
$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
$("#aboutBtn").addEventListener("click", () =>
  toast("Histórico salvo neste navegador • Gemini 4 Hydrogen")
);
$("#newChat").addEventListener("click", startNewChat);
$("#clearBtn").addEventListener("click", clearCurrentChat);
$("#exportBtn").addEventListener("click", exportCurrentChat);

$("#chatForm").addEventListener("submit", (event) => {
  event.preventDefault();
  send(promptBox.value);
});

promptBox.addEventListener("input", () => {
  $("#sendBtn").disabled = !promptBox.value.trim() || busy;
  resizeInput();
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
$("#fileInput").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) toast("O envio de anexos será adicionado em uma próxima etapa.");
  event.target.value = "";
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
      label.title = "Backend Node.js pronto";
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
checkHealth();
