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
      // Fallback: popup will read pendingText when user clicks the extension icon.
    }
  }
});
