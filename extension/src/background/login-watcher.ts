import { getPlatformById } from "@shared/platforms";
import type { PlatformId } from "@shared/types";
import type { PlatformAuthStatus } from "@/types";
import { detectPlatformAuth } from "./auth-detector";

const pendingLoginTabs = new Map<number, PlatformId>();

function isLikelyLoggedInUrl(platformId: PlatformId, url: string): boolean {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    if (path.includes("login") || path.includes("passport") || path.includes("servicelogin")) {
      return false;
    }
    const platform = getPlatformById(platformId);
    if (!platform) return false;
    const homeHost = new URL(platform.homeUrl).hostname;
    return parsed.hostname === homeHost || parsed.hostname.endsWith(homeHost.replace(/^[^.]+\./, "."));
  } catch {
    return false;
  }
}

export async function openPlatformLoginTab(platformId: PlatformId): Promise<number | undefined> {
  const platform = getPlatformById(platformId);
  if (!platform) return undefined;
  const tab = await chrome.tabs.create({ url: platform.loginUrl, active: true });
  if (tab.id !== undefined) {
    pendingLoginTabs.set(tab.id, platformId);
  }
  return tab.id;
}

export function registerLoginWatcher(
  onStatusUpdated: (status: PlatformAuthStatus) => void,
): void {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const platformId = pendingLoginTabs.get(tabId);
    if (!platformId) return;
    const currentUrl = changeInfo.url || tab.url;
    if (changeInfo.status === "complete" && currentUrl && isLikelyLoggedInUrl(platformId, currentUrl)) {
      void detectPlatformAuth(platformId).then((status) => {
        onStatusUpdated(status);
        if (status.state === "logged_in") {
          pendingLoginTabs.delete(tabId);
        }
      });
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    const platformId = pendingLoginTabs.get(tabId);
    if (!platformId) return;
    pendingLoginTabs.delete(tabId);
    void detectPlatformAuth(platformId).then(onStatusUpdated);
  });
}
