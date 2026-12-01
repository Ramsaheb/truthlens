const CHATBOT_SELECTORS = {
  "chatgpt.com": '[data-message-author-role="assistant"] .markdown, [data-turn="assistant"] .markdown, [data-message-author-role="assistant"], .markdown.prose, article',
  "chat.openai.com": '[data-message-author-role="assistant"] .markdown, [data-turn="assistant"] .markdown, [data-message-author-role="assistant"], .markdown.prose, article',
  "claude.ai": '[data-is-streaming="false"] .font-claude-response, .font-claude-message, .standard-markdown',
  "gemini.google.com": "model-response .markdown, message-content.model-response-text, model-response",
  "www.perplexity.ai": ".prose",
  "perplexity.ai": ".prose",
  "chat.deepseek.com": ".ds-markdown",
  "copilot.microsoft.com": '[data-content="ai-message"]',
  "poe.com": '[class*="Message_botMessageBubble"]',
  "grok.com": ".message-bubble"
};

const DEBOUNCE_MS = 1200;
let debounceTimer = null;
let lastVerifiedKey = "";
let lastUrl = location.href;
let pillHost = null;

function getLatestAssistantText() {
  const hostList = (CHATBOT_SELECTORS[location.hostname] || "").split(",").map((s) => s.trim()).filter(Boolean);
  const candidates = [
    ...hostList,
    '[data-message-author-role="assistant"]',
    '[data-role="assistant"]',
    ".markdown",
    ".prose",
    "article"
  ];

  for (const sel of candidates) {
    const nodes = document.querySelectorAll(sel);
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].closest("form, nav, aside, [contenteditable='true']")) continue;
      const text = (nodes[i].innerText || nodes[i].textContent || "").trim();
      if (text.length >= 20) return text;
    }
  }

  // Universal fallback: walk up from the last paragraph inside <main>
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
    const len = (parent.innerText || "").trim().length;
    if (len > 8000) break;
    box = parent;
  }
  return (box.innerText || box.textContent || "").trim();
}

function ensurePill() {
  if (pillHost) return pillHost.shadowRoot;
  pillHost = document.createElement("div");
  pillHost.id = "truthlens-auto-pill";
  pillHost.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
  const shadow = pillHost.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    .wrap { font-family: system-ui, -apple-system, sans-serif; font-size: 12px; color: #f8fafc; }
    .pill {
      display: flex; align-items: center; gap: 8px; padding: 8px 12px;
      background: #0f172a; border: 1px solid #334155; border-radius: 999px;
      box-shadow: 0 8px 24px rgba(0,0,0,.35); cursor: pointer;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; }
    .dot.verified { background: #10b981; }
    .dot.contradicted, .dot.mixed { background: #ef4444; }
    .dot.partially_verified { background: #3b82f6; }
    .panel {
      margin-bottom: 8px; width: 340px; max-height: 280px; overflow-y: auto;
      background: #0f172a; border: 1px solid #334155; border-radius: 10px;
      padding: 10px; box-shadow: 0 12px 32px rgba(0,0,0,.45); display: none;
    }
    .panel.open { display: block; }
    .panel.expanded { width: min(640px, 88vw); max-height: 75vh; font-size: 13px; }
    .panel-head {
      display: flex; justify-content: space-between; align-items: center;
      padding-bottom: 6px; margin-bottom: 6px; border-bottom: 1px solid #1e293b;
      font-weight: 600; color: #cbd5e1;
    }
    .panel-btn {
      background: #1e293b; color: #f8fafc; border: 1px solid #334155;
      border-radius: 6px; padding: 2px 8px; cursor: pointer; font-size: 12px;
    }
    .item { padding: 6px 0; border-top: 1px solid #1e293b; }
    .item:first-child { border-top: none; }
    .verdict { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #94a3b8; }
    .claim { font-weight: 600; margin: 2px 0; }
    .exp { color: #94a3b8; font-size: 11px; }
  `;

  const panel = document.createElement("div");
  panel.className = "panel";

  const panelHead = document.createElement("div");
  panelHead.className = "panel-head";

  const panelTitle = document.createElement("span");
  panelTitle.className = "panel-title";
  panelTitle.textContent = "TruthLens Summary";

  const expandBtn = document.createElement("button");
  expandBtn.className = "panel-btn";
  expandBtn.type = "button";
  expandBtn.title = "Expand / Collapse";
  expandBtn.textContent = "Expand";
  expandBtn.addEventListener("click", () => {
    const isExpanded = panel.classList.toggle("expanded");
    expandBtn.textContent = isExpanded ? "Shrink" : "Expand";
  });

  panelHead.append(panelTitle, expandBtn);

  const panelBody = document.createElement("div");
  panelBody.className = "panel-body";
  panel.append(panelHead, panelBody);

  const pill = document.createElement("button");
  pill.className = "pill";
  pill.type = "button";
  pill.addEventListener("click", () => panel.classList.toggle("open"));

  const dot = document.createElement("span");
  dot.className = "dot";

  const label = document.createElement("span");
  label.className = "label";
  label.textContent = "TruthLens";

  pill.append(dot, label);

  const wrap = document.createElement("div");
  wrap.className = "wrap";
  wrap.append(panel, pill);
  shadow.append(style, wrap);
  document.documentElement.appendChild(pillHost);
  return shadow;
}

function renderPill(data) {
  const shadow = ensurePill();
  const dot = shadow.querySelector(".dot");
  const label = shadow.querySelector(".label");
  const panelTitle = shadow.querySelector(".panel-title");
  const panelBody = shadow.querySelector(".panel-body");

  dot.className = `dot ${data.overall_status}`;
  const seas = data.seas_score !== null && data.seas_score !== undefined ? ` | SEAS ${data.seas_score}` : "";
  label.textContent = `TruthLens: ${data.overall_status.replace(/_/g, " ")}${seas}`;
  panelTitle.textContent = `Claims: ${data.total_claims}${seas}`;

  panelBody.replaceChildren();
  for (const r of data.results || []) {
    const item = document.createElement("div");
    item.className = "item";

    const v = document.createElement("div");
    v.className = "verdict";
    v.textContent = `${r.verdict.replace(/_/g, " ")} (${Math.round((r.confidence || 0) * 100)}%)`;

    const c = document.createElement("div");
    c.className = "claim";
    c.textContent = r.claim;

    const e = document.createElement("div");
    e.className = "exp";
    e.textContent = r.explanation;

    item.append(v, c, e);
    panelBody.appendChild(item);
  }
}

function renderPillStatus(statusText, dotClass = "") {
  const shadow = ensurePill();
  shadow.querySelector(".dot").className = `dot ${dotClass}`.trim();
  shadow.querySelector(".label").textContent = statusText;
}

function scheduleAutoVerify() {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    lastVerifiedKey = "";
  }
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const text = getLatestAssistantText();
    if (text.length < 20) return;

    const key = `${text.slice(0, 120)}:${text.length}`;
    if (key === lastVerifiedKey) return;
    lastVerifiedKey = key;

    renderPillStatus("TruthLens: Verifying...");
    chrome.runtime.sendMessage(
      { type: "VERIFY_CHATBOT_RESPONSE", text: text.slice(0, 10000) },
      (resp) => {
        if (chrome.runtime.lastError) {
          renderPillStatus("TruthLens: Reload page", "contradicted");
          return;
        }
        if (resp?.ok && resp.data) {
          renderPill(resp.data);
        } else {
          renderPillStatus(`TruthLens: ${resp?.error || "API error"}`, "contradicted");
        }
      }
    );
  }, DEBOUNCE_MS);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GET_LATEST_CHATBOT_TEXT") {
    sendResponse({ text: getLatestAssistantText() });
    return true;
  }
  return false;
});

const observer = new MutationObserver(scheduleAutoVerify);
observer.observe(document.body, { childList: true, subtree: true, characterData: true });
scheduleAutoVerify();
