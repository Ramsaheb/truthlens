const DEFAULT_API_URL = "http://127.0.0.1:8000";

const apiUrlInput = document.getElementById("apiUrl");
const settingsPanel = document.getElementById("settingsPanel");
const toggleSettingsBtn = document.getElementById("toggleSettings");
const toggleSizeBtn = document.getElementById("toggleSize");
const answerInput = document.getElementById("answerInput");
const grabSelectionBtn = document.getElementById("grabSelection");
const verifyBtn = document.getElementById("verifyBtn");
const statusBar = document.getElementById("statusBar");
const summaryBar = document.getElementById("summaryBar");
const filterBar = document.getElementById("filterBar");
const resultsList = document.getElementById("resultsList");

const VERDICT_ORDER = { contradicted: 0, supported: 1, insufficient_evidence: 2, unverifiable: 3 };
const VERDICT_LABEL = {
  supported: "Supported",
  contradicted: "Contradicted",
  insufficient_evidence: "Unverified",
  unverifiable: "Unverified"
};

function setStatus(message) {
  statusBar.textContent = message;
  statusBar.classList.toggle("hidden", !message);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function getSelectedTextFromTab(tab) {
  try {
    if (!tab?.id) return "";
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.getSelection()?.toString().trim() || ""
    });
    return result || "";
  } catch {
    return "";
  }
}

async function getLatestChatbotText(tab) {
  try {
    if (!tab?.id) return "";
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "GET_LATEST_CHATBOT_TEXT" });
    if (resp?.text) return resp.text;
  } catch {
    // Content script may not be injected on tabs opened before extension reload; fall back to scripting.
  }

  try {
    if (!tab?.id) return "";
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selectors = [
          '[data-message-author-role="assistant"] .markdown',
          '[data-turn="assistant"] .markdown',
          '[data-message-author-role="assistant"]',
          '[data-turn="assistant"]',
          "model-response .markdown",
          ".font-claude-response",
          ".ds-markdown",
          ".markdown",
          ".prose",
          "article"
        ];
        for (const sel of selectors) {
          const nodes = document.querySelectorAll(sel);
          for (let i = nodes.length - 1; i >= 0; i--) {
            if (nodes[i].closest("form, nav, aside, [contenteditable='true']")) continue;
            const text = (nodes[i].innerText || nodes[i].textContent || "").trim();
            if (text.length >= 20) return text;
          }
        }

        const root = document.querySelector("main") || document.body;
        const paras = Array.from(root.querySelectorAll("p, li")).filter(
          (el) => !el.closest("form, nav, aside, header, footer, [contenteditable='true']") &&
                  (el.innerText || "").trim().length >= 20
        );
        if (!paras.length) return "";

        let box = paras[paras.length - 1];
        while (box.parentElement && box.parentElement !== root) {
          const parent = box.parentElement;
          if (parent.querySelector("form, textarea, [contenteditable='true']")) break;
          if ((parent.innerText || "").trim().length > 8000) break;
          box = parent;
        }
        return (box.innerText || box.textContent || "").trim();
      }
    });
    return result || "";
  } catch {
    return "";
  }
}

function renderResults(data, filter = "all") {
  resultsList.replaceChildren();
  filterBar.replaceChildren();
  summaryBar.classList.remove("hidden");
  filterBar.classList.remove("hidden");

  const results = [...(data.results || [])].sort(
    (a, b) => (VERDICT_ORDER[a.verdict] ?? 9) - (VERDICT_ORDER[b.verdict] ?? 9)
  );
  const supCount = results.filter((r) => r.verdict === "supported").length;
  const conCount = results.filter((r) => r.verdict === "contradicted").length;
  const insCount = results.length - supCount - conCount;

  const scorePct = data.seas_score !== null && data.seas_score !== undefined
    ? `${Math.round(data.seas_score * 100)}%`
    : "N/A";
  const time = data.processing_time_ms !== null && data.processing_time_ms !== undefined
    ? `${Math.round(data.processing_time_ms)} ms`
    : "";

  summaryBar.textContent = `${data.overall_status.replace(/_/g, " ").toUpperCase()} · Score: ${scorePct}${time ? ` · ${time}` : ""}`;

  const tabs = [
    ["all", `All (${results.length})`],
    ["supported", `Supported (${supCount})`],
    ["contradicted", `Contradicted (${conCount})`],
    ["unverified", `Unverified (${insCount})`]
  ];
  for (const [key, label] of tabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `filter-btn ${filter === key ? "active" : ""}`.trim();
    btn.textContent = label;
    btn.addEventListener("click", () => renderResults(data, key));
    filterBar.appendChild(btn);
  }

  const visible = results.filter((r) => {
    if (filter === "supported") return r.verdict === "supported";
    if (filter === "contradicted") return r.verdict === "contradicted";
    if (filter === "unverified") return r.verdict !== "supported" && r.verdict !== "contradicted";
    return true;
  });

  for (const item of visible) {
    const li = document.createElement("li");
    li.className = `result-card ${item.verdict}`;

    const head = document.createElement("div");
    head.className = "result-head";

    const badge = document.createElement("span");
    badge.className = `badge ${item.verdict}`;
    badge.textContent = VERDICT_LABEL[item.verdict] || item.verdict;

    const conf = document.createElement("span");
    conf.className = "subtitle";
    conf.textContent = item.confidence ? `${Math.round(item.confidence * 100)}%` : "";

    head.append(badge, conf);

    const claimEl = document.createElement("div");
    claimEl.className = "claim-text";
    claimEl.textContent = item.claim;

    const expEl = document.createElement("div");
    expEl.className = "explanation";
    expEl.textContent = item.explanation;

    li.append(head, claimEl, expEl);

    if (item.evidence?.length) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.className = "subtitle";
      summary.style.cursor = "pointer";
      summary.style.marginTop = "4px";
      summary.textContent = "Source snippet";
      const src = document.createElement("div");
      src.className = "src-snippet";
      src.textContent = item.evidence[0].slice(0, 260) + (item.evidence[0].length > 260 ? "..." : "");
      details.append(summary, src);
      li.appendChild(details);
    }

    resultsList.appendChild(li);
  }
}

async function verifyClaims() {
  const answer = answerInput.value.trim();
  if (!answer) {
    setStatus("Enter or select text to verify.");
    return;
  }

  const baseUrl = (apiUrlInput.value.trim() || DEFAULT_API_URL).replace(/\/+$/, "");
  await chrome.storage.local.set({ apiUrl: baseUrl });

  verifyBtn.disabled = true;
  setStatus("Verifying claims...");
  summaryBar.classList.add("hidden");
  resultsList.replaceChildren();

  try {
    const resp = await fetch(`${baseUrl}/api/v1/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer })
    });

    if (!resp.ok) {
      throw new Error(`API returned ${resp.status}`);
    }

    const data = await resp.json();
    setStatus("");
    renderResults(data);
  } catch (err) {
    setStatus(`Error: ${err.message}. Is the TruthLens server running at ${baseUrl}?`);
  } finally {
    verifyBtn.disabled = false;
  }
}

toggleSettingsBtn.addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

toggleSizeBtn.addEventListener("click", async () => {
  const expanded = document.body.classList.toggle("expanded");
  await chrome.storage.local.set({ popupExpanded: expanded });
});

grabSelectionBtn.addEventListener("click", async () => {
  const tab = await getActiveTab();
  const selected = await getSelectedTextFromTab(tab);
  if (selected) {
    answerInput.value = selected;
    setStatus("");
  } else {
    setStatus("No text selected on the current page.");
  }
});

verifyBtn.addEventListener("click", verifyClaims);

(async function init() {
  const { apiUrl, pendingText, latestAutoResult, popupExpanded } = await chrome.storage.local.get([
    "apiUrl",
    "pendingText",
    "latestAutoResult",
    "popupExpanded"
  ]);
  if (popupExpanded) {
    document.body.classList.add("expanded");
  }
  apiUrlInput.value = apiUrl || DEFAULT_API_URL;

  if (pendingText) {
    answerInput.value = pendingText;
    await chrome.storage.local.remove("pendingText");
    await verifyClaims();
    return;
  }

  const tab = await getActiveTab();
  const selected = await getSelectedTextFromTab(tab);
  if (selected) {
    answerInput.value = selected;
    await verifyClaims();
    return;
  }

  const chatbotText = await getLatestChatbotText(tab);
  if (chatbotText) {
    answerInput.value = chatbotText;
    if (
      latestAutoResult?.data &&
      latestAutoResult.text === chatbotText.slice(0, 10000) &&
      Date.now() - latestAutoResult.timestamp < 300_000
    ) {
      renderResults(latestAutoResult.data);
    } else {
      await verifyClaims();
    }
  }
})();
