const DASHBOARD_PATH = "dashboard.html";

export async function openOrFocusDashboard(): Promise<void> {
  const url = chrome.runtime.getURL(DASHBOARD_PATH);
  const existing = await chrome.tabs.query({ url });
  if (existing.length > 0 && existing[0].id !== undefined) {
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId !== undefined) {
      await chrome.windows.update(existing[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url, active: true });
}

export function broadcastToDashboard(message: Record<string, unknown>): void {
  chrome.runtime.sendMessage(message).catch(() => {
    // Dashboard 未打开时忽略
  });
}
