const DEFAULT_API_URL = "http://127.0.0.1:8000";

const BADGE_STYLE = {
  verified: { text: "OK", color: "#10b981" },
  partially_verified: { text: "PART", color: "#3b82f6" },
  mixed: { text: "MIX", color: "#ef4444" },
  contradicted: { text: "!", color: "#ef4444" },
  insufficient_evidence: { text: "?", color: "#f59e0b" },
  no_claims_found: { text: "-", color: "#64748b" }
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "truthlens-verify",
    title: "Verify selection with TruthLens",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "truthlens-verify" || !info.selectionText) return;
  await chrome.storage.local.set({ pendingText: info.selectionText.trim() });
  if (chrome.action && chrome.action.openPopup) {
    try {
      await chrome.action.openPopup();
    } catch {
      // Popup will load pendingText on next open.
    }
  }
});

async function verifyWithApi(answer) {
  const { apiUrl } = await chrome.storage.local.get("apiUrl");
  const baseUrl = (apiUrl || DEFAULT_API_URL).replace(/\/+$/, "");

  const resp = await fetch(`${baseUrl}/api/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answer })
  });

  if (!resp.ok) {
    throw new Error(`API returned ${resp.status}`);
  }
  return resp.json();
}

function updateBadge(tabId, status) {
  const style = BADGE_STYLE[status] || BADGE_STYLE.insufficient_evidence;
  chrome.action.setBadgeText({ tabId, text: style.text });
  chrome.action.setBadgeBackgroundColor({ tabId, color: style.color });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "VERIFY_CHATBOT_RESPONSE" || !message.text) return false;

  verifyWithApi(message.text)
    .then(async (data) => {
      if (sender.tab?.id) {
        updateBadge(sender.tab.id, data.overall_status);
      }
      await chrome.storage.local.set({
        latestAutoResult: {
          url: sender.tab?.url || "",
          text: message.text,
          data,
          timestamp: Date.now()
        }
      });
      sendResponse({ ok: true, data });
    })
    .catch((err) => {
      sendResponse({ ok: false, error: err.message });
    });

  return true;
});
