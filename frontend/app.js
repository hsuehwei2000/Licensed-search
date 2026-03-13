const chat = document.getElementById("chat");
const chatInner = document.getElementById("chatInner");
const questionInput = document.getElementById("question");
const modelSelect = document.getElementById("modelSelect");
const errorBox = document.getElementById("error");
const debugBaseUrl = document.getElementById("debugBaseUrl");
const debugModel = document.getElementById("debugModel");
const debugCount = document.getElementById("debugCount");
const statusBox = document.getElementById("tollbitStatus");
const totalBudgetUsedEl = document.getElementById("totalBudgetUsed");
const lastQueryCostEl = document.getElementById("lastQueryCost");
const totalRequestsEl = document.getElementById("totalRequests");
const publisherCountEl = document.getElementById("publisherCount");
const sourceCountEl = document.getElementById("sourceCount");
const budgetBarFillEl = document.getElementById("budgetBarFill");
const budgetPctEl = document.getElementById("budgetPct");

const API_BASE = (() => {
  const { hostname, port, protocol } = window.location;
  if (protocol === "file:") return "http://127.0.0.1:8000";
  if ((hostname === "127.0.0.1" || hostname === "localhost") && port === "5500") {
    return "http://127.0.0.1:8000";
  }
  return "";
})();
const SESSION_BUDGET_TARGET = 0.05;

const state = {
  models: [],
  selectedModel: "",
  baseUrl: "",
  isSending: false,
  totalBudgetUsed: 0,
  totalRequests: 0,
  totalSources: 0,
  publishersSeen: new Set(),
  messages: [],
};

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function autoResizeQuestion() {
  questionInput.style.height = "auto";
  questionInput.style.height = `${Math.min(questionInput.scrollHeight, 180)}px`;
}

function setError(message) {
  errorBox.textContent = message || "";
}

function formatUsd(value) {
  return `USD ${Number(value || 0).toFixed(3)}`;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function renderMarkdown(markdown) {
  const source = String(markdown || "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const html = [];
  let inList = false;
  let inCodeBlock = false;
  let codeBuffer = [];

  function closeList() {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  }

  function closeCodeBlock() {
    if (inCodeBlock) {
      html.push(`<pre><code>${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
      inCodeBlock = false;
      codeBuffer = [];
    }
  }

  lines.forEach((line) => {
    if (line.trim().startsWith("```")) {
      closeList();
      if (inCodeBlock) {
        closeCodeBlock();
      } else {
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      return;
    }

    if (!line.trim()) {
      closeList();
      return;
    }

    if (/^>\s?/.test(line)) {
      closeList();
      html.push(`<blockquote>${inlineMarkdown(line.replace(/^>\s?/, ""))}</blockquote>`);
      return;
    }

    if (/^###\s+/.test(line)) {
      closeList();
      html.push(`<h3>${inlineMarkdown(line.replace(/^###\s+/, ""))}</h3>`);
      return;
    }

    if (/^##\s+/.test(line)) {
      closeList();
      html.push(`<h2>${inlineMarkdown(line.replace(/^##\s+/, ""))}</h2>`);
      return;
    }

    if (/^#\s+/.test(line)) {
      closeList();
      html.push(`<h1>${inlineMarkdown(line.replace(/^#\s+/, ""))}</h1>`);
      return;
    }

    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineMarkdown(line.replace(/^[-*]\s+/, ""))}</li>`);
      return;
    }

    closeList();
    html.push(`<p>${inlineMarkdown(line)}</p>`);
  });

  closeList();
  closeCodeBlock();

  return html.join("") || `<p>${inlineMarkdown(source)}</p>`;
}

function renderEconomics() {
  totalBudgetUsedEl.textContent = formatUsd(state.totalBudgetUsed);
  totalRequestsEl.textContent = String(state.totalRequests);
  sourceCountEl.textContent = String(state.totalSources);
  publisherCountEl.textContent = String(state.publishersSeen.size);

  const pct = SESSION_BUDGET_TARGET > 0
    ? Math.min(100, (state.totalBudgetUsed / SESSION_BUDGET_TARGET) * 100)
    : 0;
  budgetBarFillEl.style.width = `${pct.toFixed(1)}%`;
  budgetPctEl.textContent = `${pct.toFixed(1)}% of session target`;
}

function calculateSourceStats(sources) {
  const safeSources = Array.isArray(sources) ? sources : [];
  let cost = 0;
  let requests = 0;

  safeSources.forEach((source) => {
    cost += Number(source.estimated_license_cost ?? 0) || 0;
    requests += Number(source.requests ?? 1) || 1;
  });

  return {
    count: safeSources.length,
    requests,
    cost,
    currency: safeSources[0]?.currency || "USD",
  };
}

function updateEconomicsFromSources(sources) {
  const safeSources = Array.isArray(sources) ? sources : [];
  const stats = calculateSourceStats(safeSources);

  safeSources.forEach((source) => {
    const publisher = String(source.publisher || "").trim();
    state.totalSources += 1;
    if (publisher) state.publishersSeen.add(publisher);
  });

  state.totalBudgetUsed += stats.cost;
  state.totalRequests += stats.requests;
  lastQueryCostEl.textContent = formatUsd(stats.cost);
  renderEconomics();
}

function updateDebug() {
  debugBaseUrl.textContent = `SEA LION base URL: ${state.baseUrl || "-"}`;
  debugModel.textContent = `Selected model: ${state.selectedModel || "-"}`;
  debugCount.textContent = `Models returned: ${state.models.length}`;
}

function buildSourceSummary(sources) {
  const stats = calculateSourceStats(sources);
  if (!stats.count) {
    return "No licensed sources used";
  }
  return `${stats.count} ${stats.count === 1 ? "licensed snippet" : "licensed snippets"} - ${formatUsd(stats.cost)}`;
}

function buildEconomicsFooter(sources) {
  const stats = calculateSourceStats(sources);
  if (!stats.count) {
    return "No licensed snippets were required for this response.";
  }

  return `This response used ${stats.count} ${stats.count === 1 ? "licensed snippet" : "licensed snippets"}, cost ${formatUsd(stats.cost)}.`;
}

function sanitizeAssistantText(text, sources = []) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const cleaned = [];
  let skippingMetadata = false;
  const sourceMatchers = (Array.isArray(sources) ? sources : []).map((source) => ({
    publisher: String(source.publisher || "").trim().toLowerCase(),
    title: String(source.title || "").trim().toLowerCase(),
  }));

  function isBibliographyLine(line) {
    if (!/^\[[0-9]+\]\s+/.test(line)) return false;
    const normalized = line.toLowerCase();
    return sourceMatchers.some((source) => {
      const hasPublisher = source.publisher && normalized.includes(source.publisher);
      const hasTitle = source.title && normalized.includes(source.title);
      const looksLikeCitation = /\(\d{4}[,)]/.test(normalized) || /".+"/.test(line);
      return (hasPublisher || hasTitle) && looksLikeCitation;
    });
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (/^Publisher:\s+/i.test(line) || /^URL:\s+/i.test(line)) {
      skippingMetadata = true;
      continue;
    }

    if (skippingMetadata) {
      if (!line) {
        continue;
      }
      if (/^Licensed sources used$/i.test(line)) {
        skippingMetadata = false;
        continue;
      }
      if (/^\[[0-9]+\]\s+/.test(line) && !isBibliographyLine(line)) {
        cleaned.push(rawLine);
        skippingMetadata = false;
        continue;
      }
      continue;
    }

    if (/^Licensed sources used$/i.test(line)) {
      break;
    }

    if (isBibliographyLine(line)) {
      continue;
    }

    cleaned.push(rawLine);
  }

  return cleaned
    .join("\n")
    .replace(/\shttps?:\/\/\S+/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderSourceFootnotes(sources) {
  const safeSources = Array.isArray(sources) ? sources : [];
  if (!safeSources.length) return "";

  return `
    <div class="sourcesSection">
      ${safeSources.map((source, index) => `
        <div class="sourceNote">
          <span class="sourceIndex">[${index + 1}]</span>
          <span class="sourcePublisher">${escapeHtml(source.publisher || "Unknown publisher")}</span>.
          <a class="sourceLink" href="${escapeHtml(source.url || "#")}" target="_blank" rel="noreferrer">${escapeHtml(source.title || "Untitled source")}</a>
          <span class="sourceCost">${formatUsd(source.estimated_license_cost || 0)}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function formatModelLabel(model) {
  const value = String(model || "").trim();
  if (!value) return "Unknown model";

  const knownLabels = {
    "aisingapore/Llama-SEA-LION-v3.5-8b-r": "SEA-LION 8B",
    "aisingapore/Llama-SEA-LION-v3.5-8b-it": "SEA-LION 8B Instruct",
    "aisingapore/Llama-SEA-LION-v3-8B-IT": "SEA-LION 8B Instruct",
    "aisingapore/Llama-SEA-LION-v3-70B-IT": "SEA-LION 70B Instruct",
    "aisingapore/Llama-SEA-LION-v3-70B": "SEA-LION 70B",
    "aisingapore/Llama-SEA-LION-v3-8B": "SEA-LION 8B",
    "aisingapore/Llama-SEA-LION-v2.1-8B-IT": "SEA-LION 8B Instruct",
    "aisingapore/Llama-SEA-LION-v2.1-7B-IT": "SEA-LION 7B Instruct",
    "aisingapore/Llama-SEA-LION-v2.1-7B": "SEA-LION 7B",
    "aisingapore/Llama-SEA-LION-v2-7B-IT": "SEA-LION 7B Instruct",
    "aisingapore/Llama-SEA-LION-v2-7B": "SEA-LION 7B",
    "aisingapore/Llama-SEA-LION-v1-7B-IT": "SEA-LION 7B Instruct",
    "aisingapore/Llama-SEA-LION-v1-7B": "SEA-LION 7B",
  };

  if (knownLabels[value]) return knownLabels[value];

  const tail = value.includes("/") ? value.split("/").pop() : value;
  const cleaned = tail
    .replace(/[_/]+/g, " ")
    .replace(/-/g, " ")
    .replace(/\bllama\b/gi, "")
    .replace(/\bsea lion\b/gi, "SEA-LION")
    .replace(/\bit\b/gi, "Instruct")
    .replace(/\bv(\d+(?:\.\d+)?)\b/gi, "v$1")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return value;
  if (/SEA-LION/i.test(cleaned)) return cleaned;
  return `SEA-LION ${cleaned}`;
}

function renderEmptyState() {
  return '<div class="emptyState"></div>';
}

function renderUserMessage(message) {
  return `
    <div class="threadItem user">
      <div class="bubbleMeta">You - ${escapeHtml(message.time)}</div>
      <div class="bubble">${escapeHtml(message.text)}</div>
    </div>
  `;
}

function renderAssistantMessage(message) {
  const sources = Array.isArray(message.payload?.sources) ? message.payload.sources : [];
  const cleanText = sanitizeAssistantText(message.text, sources);

  return `
    <div class="threadItem assistant">
      <div class="bubbleMeta">SEA LION - ${escapeHtml(message.time)}</div>
      <div class="assistantCard">
        <div class="assistantHeader">
          <div class="assistantTitle">
            <span class="assistantTitleText">Answer</span>
          </div>
          <div class="sourceSummary">${escapeHtml(buildSourceSummary(sources))}</div>
        </div>
        <div class="assistantBody">
          <div class="assistantMarkdown">${renderMarkdown(cleanText)}</div>
        </div>
        ${renderSourceFootnotes(sources)}
        <div class="answerFooter">
          <div class="answerFooterLabel">Economics</div>
          <div>${escapeHtml(buildEconomicsFooter(sources))}</div>
        </div>
      </div>
    </div>
  `;
}

function renderTypingIndicator(message) {
  return `
    <div class="threadItem assistant" id="typing-indicator">
      <div class="bubbleMeta">SEA LION - ${escapeHtml(message.time)}</div>
      <div class="assistantCard">
        <div class="assistantHeader">
          <div class="assistantTitle">
            <span class="assistantTitleText">Retrieving licensed context</span>
          </div>
          <div class="sourceSummary">Preparing answer</div>
        </div>
        <div class="assistantBody">
          <span class="typing"><i></i><i></i><i></i></span>
        </div>
      </div>
    </div>
  `;
}

function renderConversation() {
  const hasMessages = state.messages.length > 0;
  chat.classList.toggle("hasMessages", hasMessages);

  if (!hasMessages) {
    chatInner.innerHTML = renderEmptyState();
    return;
  }

  const messages = [...state.messages].reverse();
  chatInner.innerHTML = messages.map((message) => {
    if (message.kind === "typing") return renderTypingIndicator(message);
    if (message.role === "user") return renderUserMessage(message);
    return renderAssistantMessage(message);
  }).join("");

  chat.scrollTop = 0;
}

function addMessage(text, role, payload = {}) {
  state.messages.push({
    role,
    text,
    payload,
    time: formatTime(new Date()),
  });
  renderConversation();
}

function showTypingIndicator() {
  hideTypingIndicator();
  state.messages.push({
    kind: "typing",
    role: "assistant",
    text: "",
    payload: {},
    time: formatTime(new Date()),
  });
  renderConversation();
}

function hideTypingIndicator() {
  state.messages = state.messages.filter((message) => message.kind !== "typing");
  renderConversation();
}

function setStatus(ok, message) {
  statusBox.className = `statusPanel ${ok ? "ok" : "err"}`;
  statusBox.textContent = message || "";
  statusBox.style.display = message ? "block" : "none";
}

function updateRetrievalStatus(payload) {
  const ok = payload.retrieval_status !== "error";
  const message = String(payload.retrieval_message || "Licensed retrieval is active for this session.").trim();
  setStatus(ok, message);
}

function loadModelSelect() {
  modelSelect.innerHTML = "";

  if (!state.models.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No models available";
    modelSelect.appendChild(opt);
    modelSelect.disabled = true;
    return;
  }

  state.models.forEach((model) => {
    const opt = document.createElement("option");
    opt.value = model;
    opt.textContent = formatModelLabel(model);
    modelSelect.appendChild(opt);
  });

  if (!state.models.includes(state.selectedModel)) {
    state.selectedModel = state.models[0];
  }

  modelSelect.value = state.selectedModel;
  modelSelect.disabled = false;
}

async function loadConfig() {
  setError("");
  try {
    const [modelsRes, debugRes, configRes] = await Promise.all([
      fetch(`${API_BASE}/models`),
      fetch(`${API_BASE}/debug`),
      fetch(`${API_BASE}/api/config`),
    ]);

    const modelsData = await modelsRes.json();
    const debugData = await debugRes.json();
    const configData = await configRes.json();

    state.baseUrl = debugData.base_url || "";
    state.models = Array.isArray(modelsData.models) ? modelsData.models : [];
    state.selectedModel = state.models[0] || "";

    if (state.models.length === 0) {
      setError("No SEA LION models available for this API key.");
    }

    loadModelSelect();
    setStatus(true, configData.statusMessage || "Licensed retrieval is active for this session.");
    updateDebug();
  } catch {
    setError("Unable to load app configuration.");
    modelSelect.disabled = true;
    updateDebug();
  }
}

async function sendQuestion() {
  if (state.isSending) return;
  const query = questionInput.value.trim();
  if (!query) return;
  if (!state.selectedModel) {
    setError("No SEA LION models available for this API key.");
    return;
  }

  setError("");
  addMessage(query, "user");
  questionInput.value = "";
  autoResizeQuestion();
  showTypingIndicator();
  state.isSending = true;
  questionInput.disabled = true;
  modelSelect.disabled = true;

  try {
    const res = await fetch(`${API_BASE}/api/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        model: state.selectedModel,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const raw = String(data.detail || "");
      const friendly =
        res.status === 401 ||
        raw.includes("key_model_access_denied") ||
        raw.includes("not allowed to use the selected model")
          ? "This SEA LION API key is not allowed to use the selected model. Please choose another available model."
          : "Unable to complete search right now.";
      throw new Error(friendly);
    }

    hideTypingIndicator();
    addMessage(data.answer, "assistant", data);
    updateEconomicsFromSources(data.sources);
    updateRetrievalStatus(data);
  } catch (err) {
    hideTypingIndicator();
    addMessage(err.message, "assistant", {});
    setError(err.message);
    setStatus(false, String(err.message || err));
  } finally {
    state.isSending = false;
    questionInput.disabled = false;
    modelSelect.disabled = state.models.length === 0;
    questionInput.focus();
  }
}

modelSelect.addEventListener("change", () => {
  state.selectedModel = modelSelect.value;
  updateDebug();
});

questionInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendQuestion();
  }
});

questionInput.addEventListener("input", autoResizeQuestion);

loadConfig();
autoResizeQuestion();
renderEconomics();
renderConversation();
