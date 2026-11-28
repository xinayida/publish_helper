import type { PlatformDefinition, PlatformId } from "@shared/types";

const UPLOAD_PATH_PREFIXES: Partial<Record<PlatformId, string[]>> = {
  douyin: ["/creator-micro/content/upload", "/creator-micro/content/post/video"],
  bilibili: ["/platform/upload/video"],
};

function safeParseUrl(rawUrl?: string): URL | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function isAuthUrl(parsed: URL): boolean {
  const path = parsed.pathname.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  return (
    host === "accounts.google.com" ||
    host.startsWith("passport.") ||
    path.includes("login") ||
    path.includes("passport") ||
    path.includes("servicelogin")
  );
}

/**
 * 判断标签页 URL 是否为对应平台的可复用发布/上传页。
 */
export function isPlatformUploadUrl(platform: PlatformDefinition, rawUrl?: string): boolean {
  const parsed = safeParseUrl(rawUrl);
  const uploadParsed = safeParseUrl(platform.uploadUrl);
  if (!parsed || !uploadParsed) return false;
  if (parsed.origin !== uploadParsed.origin) return false;
  if (isAuthUrl(parsed)) return false;

  if (uploadParsed.pathname === "/") {
    return true;
  }

  const prefixes = UPLOAD_PATH_PREFIXES[platform.id] ?? [uploadParsed.pathname];
  const pathname = parsed.pathname;
  return prefixes.some((prefix) => {
    const normalized = prefix.endsWith("/") && prefix.length > 1 ? prefix.slice(0, -1) : prefix;
    return pathname === normalized || pathname.startsWith(`${normalized}/`);
  });
}

function isSamePlatformOrigin(platform: PlatformDefinition, rawUrl?: string): boolean {
  const parsed = safeParseUrl(rawUrl);
  if (!parsed) return false;
  const knownUrls = [platform.uploadUrl, platform.homeUrl, platform.loginUrl];
  return knownUrls.some((target) => {
    const targetParsed = safeParseUrl(target);
    return targetParsed !== null && targetParsed.origin === parsed.origin;
  });
}

/**
 * 从当前打开的标签页中筛选最适合复用的平台发布页。
 */
export function selectReusableUploadTab(
  platform: PlatformDefinition,
  tabs: chrome.tabs.Tab[],
  preferredTabId?: number,
): chrome.tabs.Tab | null {
  if (preferredTabId !== undefined) {
    const preferred = tabs.find(
      (t) => t.id === preferredTabId && isPlatformUploadUrl(platform, t.url || t.pendingUrl),
    );
    if (preferred) return preferred;
  }

  const candidates = tabs.filter(
    (t) => t.id !== undefined && isPlatformUploadUrl(platform, t.url || t.pendingUrl),
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aDiscarded = a.discarded ? 1 : 0;
    const bDiscarded = b.discarded ? 1 : 0;
    if (aDiscarded !== bDiscarded) return aDiscarded - bDiscarded;

    const aComplete = a.status === "complete" ? 0 : 1;
    const bComplete = b.status === "complete" ? 0 : 1;
    if (aComplete !== bComplete) return aComplete - bComplete;

    const aActive = a.active ? 0 : 1;
    const bActive = b.active ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    return (b.id ?? 0) - (a.id ?? 0);
  });

  return candidates[0];
}

async function activateExistingTab(
  tab: chrome.tabs.Tab,
  activateTab: boolean,
): Promise<chrome.tabs.Tab | null> {
  if (tab.id === undefined) return null;
  try {
    const current = activateTab
      ? await chrome.tabs.update(tab.id, { active: true })
      : await chrome.tabs.get(tab.id);
    if (activateTab && tab.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return current ?? tab;
  } catch {
    return null;
  }
}

export interface ResolvedPlatformTab {
  tab: chrome.tabs.Tab;
  reused: boolean;
  navigated: boolean;
}

/**
 * 解析平台发布标签页：在允许复用时优先复用已打开的平台发布页（或原任务同平台标签页），否则新建标签页。
 */
export async function resolvePlatformTab(
  platform: PlatformDefinition,
  options: {
    activateTab: boolean;
    reuseExistingTab?: boolean;
    preferredTabId?: number;
  },
): Promise<ResolvedPlatformTab> {
  if (options.reuseExistingTab) {
    const allTabs = await chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]);
    const uploadMatch = selectReusableUploadTab(platform, allTabs, options.preferredTabId);
    if (uploadMatch) {
      const activeTab = await activateExistingTab(uploadMatch, options.activateTab);
      if (activeTab) {
        return { tab: activeTab, reused: true, navigated: false };
      }
    }

    if (options.preferredTabId !== undefined) {
      const prevTab = allTabs.find((t) => t.id === options.preferredTabId);
      if (prevTab?.id !== undefined && isSamePlatformOrigin(platform, prevTab.url || prevTab.pendingUrl)) {
        try {
          const updated = await chrome.tabs.update(prevTab.id, {
            url: platform.uploadUrl,
            ...(options.activateTab ? { active: true } : {}),
          });
          if (options.activateTab && prevTab.windowId !== undefined) {
            await chrome.windows.update(prevTab.windowId, { focused: true }).catch(() => {});
          }
          if (updated) {
            return { tab: updated, reused: true, navigated: true };
          }
        } catch {
          // 标签页可能已关闭，回退到新建标签页
        }
      }
    }
  }

  const created = await chrome.tabs.create({
    url: platform.uploadUrl,
    active: options.activateTab,
  });
  return { tab: created, reused: false, navigated: true };
}
