const $ = (selector) => document.querySelector(selector);
const messagesEl = $("#messages");
const promptBox = $("#prompt");
const content = $("#content");
const chatHistory = [];
let conversationCount = 0;
let busy = false;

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

$("#themeTop").addEventListener("click", setTheme);
$("#themeSide").addEventListener("click", setTheme);
$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
$("#aboutBtn").addEventListener("click", () =>
  toast("Gemini 4 Hydrogen • Processamento pelo servidor Node.js")
);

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

function scrollToLatest(behavior = "smooth") {
  requestAnimationFrame(() => content.scrollTo({ top: content.scrollHeight, behavior }));
}

function reset() {
  messagesEl.innerHTML = "";
  $("#welcome").hidden = false;
  $("#history").innerHTML =
    '<button class="history-item active"><span>Nova conversa</span></button>';
  chatHistory.length = 0;
  conversationCount = 0;
  $("#sidebar").classList.remove("open");
  promptBox.value = "";
  resizeInput();
  promptBox.focus();
  scrollToLatest("auto");
}

$("#newChat").addEventListener("click", reset);
$("#clearBtn").addEventListener("click", reset);

function addMessage(text, who, extraClass = "") {
  const row = document.createElement("div");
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
  bubble.textContent = text;

  body.append(name, bubble);
  row.append(avatar, body);
  messagesEl.append(row);
  scrollToLatest();
  return row;
}

function showTyping() {
  const el = document.createElement("div");
  el.className = "message assistant";
  el.id = "typing";
  el.innerHTML =
    '<div class="avatar">✦</div><div class="message-body"><div class="message-name">Gemini 4 Hydrogen</div><div class="message-text typing"><i></i><i></i><i></i></div></div>';
  messagesEl.append(el);
  scrollToLatest();
}

function resizeInput() {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 150) + "px";
}

async function send(text) {
  text = text.trim();
  if (!text || busy) return;

  if (text.length > 16000) {
    toast("Sua mensagem excede o limite de 16.000 caracteres.");
    return;
  }

  $("#welcome").hidden = true;
  addMessage(text, "user");

  // Keep a recent, valid context window for the backend.
  const contextSize = () => chatHistory.reduce((sum, item) => sum + item.text.length, 0);
  while (chatHistory.length >= 28 || contextSize() + text.length > 54000) {
    if (chatHistory.length < 2) break;
    chatHistory.splice(0, 2);
  }

  chatHistory.push({ role: "user", text });
  promptBox.value = "";
  resizeInput();
  busy = true;
  $("#sendBtn").disabled = true;
  promptBox.disabled = true;
  showTyping();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chatHistory })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Falha ao consultar o backend.");
    if (typeof result.text !== "string" || !result.text.trim()) {
      throw new Error("O modelo retornou uma resposta vazia.");
    }

    chatHistory.push({ role: "model", text: result.text });
    addMessage(result.text, "assistant");

    if (conversationCount++ === 0) {
      const item = document.createElement("button");
      item.className = "history-item active";
      const label = document.createElement("span");
      label.textContent = text.slice(0, 28) + (text.length > 28 ? "…" : "");
      item.append(label);
      $("#history").prepend(item);
    }
  } catch (error) {
    chatHistory.pop();
    addMessage(
      "Não foi possível obter uma resposta. " +
        (error.message || "Erro inesperado.") +
        " Confira se GEMINI_API_KEY está configurada no servidor Node.js.",
      "assistant",
      "error"
    );
    toast("Não foi possível consultar o Gemini.");
    checkHealth();
  } finally {
    $("#typing")?.remove();
    busy = false;
    promptBox.disabled = false;
    $("#sendBtn").disabled = !promptBox.value.trim();
    promptBox.focus();
    scrollToLatest();
  }
}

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

checkHealth();
