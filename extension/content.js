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
      margin-bottom: 8px; width: 380px; max-height: 360px; overflow-y: auto;
      background: #0f172a; border: 1px solid #334155; border-radius: 12px;
      padding: 12px; box-shadow: 0 12px 32px rgba(0,0,0,.5); display: none;
    }
    .panel.open { display: block; }
    .panel.expanded { width: min(680px, 88vw); max-height: 78vh; font-size: 13px; }
    .panel-head {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      padding-bottom: 8px; border-bottom: 1px solid #1e293b;
    }
    .panel-title { font-weight: 700; font-size: 13px; color: #f8fafc; }
    .panel-btn {
      background: #1e293b; color: #f8fafc; border: 1px solid #334155;
      border-radius: 6px; padding: 3px 8px; cursor: pointer; font-size: 11px;
    }
    .stats {
      display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0;
    }
    .stat {
      font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px;
      background: #1e293b; border: 1px solid #334155; cursor: pointer; color: #cbd5e1;
    }
    .stat.active { outline: 2px solid #3b82f6; }
    .stat.sup { color: #34d399; }
    .stat.con { color: #f87171; }
    .stat.ins { color: #fbbf24; }
    .item {
      padding: 8px; margin-top: 6px; border-radius: 8px;
      background: #1e293b; border-left: 3px solid #f59e0b;
    }
    .item.supported { border-left-color: #10b981; }
    .item.contradicted { border-left-color: #ef4444; }
    .item-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
    .badge {
      font-size: 10px; font-weight: 700; text-transform: uppercase;
      padding: 2px 6px; border-radius: 999px;
    }
    .badge.supported { background: rgba(16,185,129,.2); color: #34d399; }
    .badge.contradicted { background: rgba(239,68,68,.2); color: #f87171; }
    .badge.insufficient_evidence, .badge.unverifiable { background: rgba(245,158,11,.2); color: #fbbf24; }
    .conf { font-size: 11px; color: #94a3b8; }
    .claim { font-weight: 600; line-height: 1.35; margin-bottom: 3px; color: #f8fafc; }
    .exp { color: #94a3b8; font-size: 11px; line-height: 1.35; }
    .src { margin-top: 4px; font-size: 11px; color: #cbd5e1; background: #0f172a; padding: 5px 7px; border-radius: 6px; }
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

  const statsBar = document.createElement("div");
  statsBar.className = "stats";

  const panelBody = document.createElement("div");
  panelBody.className = "panel-body";
  panel.append(panelHead, statsBar, panelBody);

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

const VERDICT_ORDER = { contradicted: 0, supported: 1, insufficient_evidence: 2, unverifiable: 3 };
const VERDICT_LABEL = {
  supported: "Supported",
  contradicted: "Contradicted",
  insufficient_evidence: "Unverified",
  unverifiable: "Unverified"
};

function renderPill(data, filter = "all") {
  const shadow = ensurePill();
  const dot = shadow.querySelector(".dot");
  const label = shadow.querySelector(".label");
  const panelTitle = shadow.querySelector(".panel-title");
  const statsBar = shadow.querySelector(".stats");
  const panelBody = shadow.querySelector(".panel-body");

  const results = [...(data.results || [])].sort(
    (a, b) => (VERDICT_ORDER[a.verdict] ?? 9) - (VERDICT_ORDER[b.verdict] ?? 9)
  );
  const supCount = results.filter((r) => r.verdict === "supported").length;
  const conCount = results.filter((r) => r.verdict === "contradicted").length;
  const insCount = results.length - supCount - conCount;

  dot.className = `dot ${data.overall_status}`;
  const seasPct = data.seas_score !== null && data.seas_score !== undefined
    ? ` · Score ${Math.round(data.seas_score * 100)}%`
    : "";
  label.textContent = `TruthLens: ${supCount}✓ ${conCount}✕ ${insCount}?${seasPct}`;
  panelTitle.textContent = `${data.overall_status.replace(/_/g, " ").toUpperCase()}${seasPct}`;

  statsBar.replaceChildren();
  const tabs = [
    ["all", `All (${results.length})`, ""],
    ["supported", `Supported (${supCount})`, "sup"],
    ["contradicted", `Contradicted (${conCount})`, "con"],
    ["unverified", `Unverified (${insCount})`, "ins"]
  ];
  for (const [key, text, cls] of tabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `stat ${cls} ${filter === key ? "active" : ""}`.trim();
    btn.textContent = text;
    btn.addEventListener("click", () => renderPill(data, key));
    statsBar.appendChild(btn);
  }

  const visible = results.filter((r) => {
    if (filter === "supported") return r.verdict === "supported";
    if (filter === "contradicted") return r.verdict === "contradicted";
    if (filter === "unverified") return r.verdict !== "supported" && r.verdict !== "contradicted";
    return true;
  });

  panelBody.replaceChildren();
  for (const r of visible) {
    const item = document.createElement("div");
    item.className = `item ${r.verdict}`;

    const top = document.createElement("div");
    top.className = "item-top";

    const badge = document.createElement("span");
    badge.className = `badge ${r.verdict}`;
    badge.textContent = VERDICT_LABEL[r.verdict] || r.verdict;

    const conf = document.createElement("span");
    conf.className = "conf";
    conf.textContent = r.confidence ? `${Math.round(r.confidence * 100)}%` : "";

    top.append(badge, conf);

    const c = document.createElement("div");
    c.className = "claim";
    c.textContent = r.claim;

    const e = document.createElement("div");
    e.className = "exp";
    e.textContent = r.explanation;

    item.append(top, c, e);

    if (r.evidence?.length) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.className = "conf";
      summary.style.cursor = "pointer";
      summary.style.marginTop = "4px";
      summary.textContent = "Source snippet";
      const src = document.createElement("div");
      src.className = "src";
      src.textContent = r.evidence[0].slice(0, 260) + (r.evidence[0].length > 260 ? "..." : "");
      details.append(summary, src);
      item.appendChild(details);
    }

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
