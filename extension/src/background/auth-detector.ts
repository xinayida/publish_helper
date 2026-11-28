import { PLATFORMS, getPlatformById } from "@shared/platforms";
import type { PlatformDefinition, PlatformId } from "@shared/types";
import type { PlatformAuthStatus } from "@/types";

const FETCH_TIMEOUT_MS = 7000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function hasAnyAuthCookie(platform: PlatformDefinition): Promise<boolean> {
  const checks = await Promise.all(
    platform.cookieDomains.map((domain) =>
      chrome.cookies.getAll({ domain: domain.replace(/^\./, "") }).catch(() => []),
    ),
  );
  const cookies = checks.flat();
  const names = new Set(cookies.filter((c) => Boolean(c.value)).map((c) => c.name));
  return platform.authCookies.some((key) => names.has(key));
}

function loggedOut(platformId: PlatformId, source: "cookie" | "api" | "probe" = "cookie"): PlatformAuthStatus {
  return { platformId, state: "logged_out", checkedAt: Date.now(), source };
}

function loggedIn(
  platformId: PlatformId,
  account: { accountName?: string; accountId?: string; avatarUrl?: string },
  source: "api" | "cookie" | "probe" = "api",
): PlatformAuthStatus {
  return {
    platformId,
    state: "logged_in",
    accountName: account.accountName || "已登录账号",
    accountId: account.accountId,
    avatarUrl: account.avatarUrl,
    checkedAt: Date.now(),
    source,
  };
}

async function detectBilibili(): Promise<PlatformAuthStatus> {
  const res = await fetchWithTimeout("https://api.bilibili.com/x/web-interface/nav");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json?.code === 0 && json?.data?.isLogin) {
    return loggedIn("bilibili", {
      accountName: json.data.uname,
      accountId: json.data.mid ? String(json.data.mid) : undefined,
      avatarUrl: json.data.face,
    });
  }
  return loggedOut("bilibili", "api");
}

async function detectDouyin(): Promise<PlatformAuthStatus> {
  const endpoints = [
    "https://creator.douyin.com/web/api/media/user/info/",
    "https://www.douyin.com/aweme/v1/web/user/profile/self/",
  ];
  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, {
        headers: { Accept: "application/json, text/plain, */*" },
      });
      if (!res.ok) continue;
      const json = await res.json();
      const user = json?.user || json?.user_info || json?.data;
      if (user && (user.nickname || user.unique_id || user.uid || user.sec_uid)) {
        return loggedIn("douyin", {
          accountName: user.nickname || user.unique_id || "抖音创作者",
          accountId: user.unique_id || (user.uid ? String(user.uid) : undefined),
          avatarUrl: user.avatar_thumb?.url_list?.[0] || user.avatar_larger?.url_list?.[0] || user.avatar,
        });
      }
      if (json?.status_code === 8 || json?.status_code === 2154 || json?.code === 401) {
        return loggedOut("douyin", "api");
      }
    } catch {
      // try next endpoint
    }
  }
  // 兜底检查创作者首页是否重定向到登录
  const homeRes = await fetchWithTimeout("https://creator.douyin.com/creator-micro/home", {
    redirect: "manual",
  });
  if (homeRes.type === "opaqueredirect" || homeRes.status === 302 || homeRes.status === 301) {
    return loggedOut("douyin", "probe");
  }
  if (homeRes.ok) {
    const html = await homeRes.text();
    if (html.includes("login") && !html.includes("creator-micro")) {
      return loggedOut("douyin", "probe");
    }
    return loggedIn("douyin", { accountName: "抖音创作者（已登录）" }, "cookie");
  }
  return loggedOut("douyin", "cookie");
}

async function detectXiaohongshu(): Promise<PlatformAuthStatus> {
  const endpoints = [
    "https://creator.xiaohongshu.com/api/galaxy/user/info",
    "https://edith.xiaohongshu.com/api/sns/web/v2/user/me",
  ];
  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, {
        headers: { Accept: "application/json, text/plain, */*" },
      });
      if (!res.ok) continue;
      const json = await res.json();
      const user = json?.data;
      if (json?.success === true && user && (user.userName || user.nickname || user.redId || user.userId)) {
        return loggedIn("xiaohongshu", {
          accountName: user.userName || user.nickname || "小红书创作者",
          accountId: user.redId || user.red_id || user.userId || user.user_id,
          avatarUrl: user.userAvatar || user.images || user.imageb,
        });
      }
      if (json?.code === -100 || json?.code === 401 || json?.msg?.includes("登录")) {
        return loggedOut("xiaohongshu", "api");
      }
    } catch {
      // try next
    }
  }
  // 兜底页面检测
  const res = await fetchWithTimeout("https://creator.xiaohongshu.com/creator/home", {
    redirect: "manual",
  });
  if (res.type === "opaqueredirect" || res.status === 302) {
    return loggedOut("xiaohongshu", "probe");
  }
  const hasSession = await hasAnyAuthCookie(getPlatformById("xiaohongshu")!);
  return hasSession
    ? loggedIn("xiaohongshu", { accountName: "小红书创作者（已登录）" }, "cookie")
    : loggedOut("xiaohongshu", "cookie");
}

function parseShipinhaoAuthData(
  json: unknown,
  source: "api" | "probe" = "api",
): { status: PlatformAuthStatus; explicitLoggedOut: boolean } {
  const data = json as {
    errCode?: number;
    data?: {
      finderUser?: {
        nickname?: string;
        finderUsername?: string;
        uniqId?: string;
        headImgUrl?: string;
      };
      userAttr?: {
        nickname?: string;
        username?: string;
        headImgUrl?: string;
      };
    };
  };
  const finder = data?.data?.finderUser;
  const userAttr = data?.data?.userAttr;
  if (data?.errCode === 0 && (finder || userAttr)) {
    return {
      status: loggedIn(
        "shipinhao",
        {
          accountName: finder?.nickname || userAttr?.nickname || finder?.finderUsername || "微信视频号（已登录）",
          accountId: finder?.finderUsername || finder?.uniqId || userAttr?.username,
          avatarUrl: finder?.headImgUrl || userAttr?.headImgUrl,
        },
        source,
      ),
      explicitLoggedOut: false,
    };
  }
  return {
    status: loggedOut("shipinhao", source === "probe" ? "probe" : "api"),
    explicitLoggedOut: typeof data?.errCode === "number" && data.errCode !== 0,
  };
}

async function probeShipinhaoTab(): Promise<PlatformAuthStatus | null> {
  try {
    const tabs = await chrome.tabs.query({});
    const candidates = tabs.filter(
      (t) => t.id !== undefined && t.url && t.url.includes("channels.weixin.qq.com"),
    );
    // 优先探测 /platform 业务页，而非登录页
    const match =
      candidates.find((t) => t.url && !/login/i.test(new URL(t.url).pathname)) || candidates[0];
    if (!match?.id) return null;

    const results = await chrome.scripting.executeScript({
      target: { tabId: match.id },
      func: async () => {
        const path = location.pathname.toLowerCase();
        if (path.includes("login")) {
          return { isLoginPage: true };
        }
        let apiJson: unknown = null;
        try {
          const res = await fetch("/cgi-bin/mmfinderassistant-bin/auth/auth_data", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              timestamp: String(Date.now()),
              _log_finder_uin: "",
              _log_finder_id: "",
              rawKeyBuff: null,
              pluginSessionId: null,
              scene: 7,
              reqScene: 7,
            }),
          });
          if (res.ok) {
            apiJson = await res.json();
          }
        } catch {
          // ignore same-origin fetch failure and fall back to DOM probe
        }

        const text = document.body?.innerText || "";
        const hasQrPrompt = /微信扫码登录|请使用微信扫一扫|扫码登录/.test(text) && !path.includes("/post/");
        const img = document.querySelector<HTMLImageElement>(
          'img[src*="avatar"], img[class*="avatar"], [class*="avatar"] img',
        );
        const nameEl = document.querySelector<HTMLElement>(
          '[class*="nickname"], [class*="finder-name"], [class*="user-name"], [class*="username"]',
        );
        return {
          isLoginPage: false,
          isPlatformPage: path.startsWith("/platform"),
          hasQrPrompt,
          apiJson,
          accountName: nameEl?.innerText?.trim() || "",
          avatarUrl: img?.src || "",
        };
      },
    });

    const info = results?.[0]?.result as
      | {
          isLoginPage?: boolean;
          isPlatformPage?: boolean;
          hasQrPrompt?: boolean;
          apiJson?: unknown;
          accountName?: string;
          avatarUrl?: string;
        }
      | undefined;
    if (!info) return null;
    if (info.isLoginPage) return loggedOut("shipinhao", "probe");

    if (info.apiJson) {
      const parsed = parseShipinhaoAuthData(info.apiJson, "probe");
      if (parsed.status.state === "logged_in" || parsed.explicitLoggedOut) {
        return parsed.status;
      }
    }

    if (info.hasQrPrompt) return loggedOut("shipinhao", "probe");
    if (info.isPlatformPage) {
      return loggedIn(
        "shipinhao",
        {
          accountName: info.accountName || "微信视频号创作者（已登录）",
          avatarUrl: info.avatarUrl || undefined,
        },
        "probe",
      );
    }
    return null;
  } catch {
    return null;
  }
}

async function detectShipinhao(): Promise<PlatformAuthStatus> {
  let explicitLoggedOut = false;
  try {
    const res = await fetchWithTimeout(
      "https://channels.weixin.qq.com/cgi-bin/mmfinderassistant-bin/auth/auth_data",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timestamp: String(Date.now()),
          _log_finder_uin: "",
          _log_finder_id: "",
          rawKeyBuff: null,
          pluginSessionId: null,
          scene: 7,
          reqScene: 7,
        }),
      },
    );
    if (res.ok) {
      const json = await res.json();
      const parsed = parseShipinhaoAuthData(json, "api");
      if (parsed.status.state === "logged_in") {
        return parsed.status;
      }
      explicitLoggedOut = parsed.explicitLoggedOut;
    }
  } catch {
    // 后台 fetch 可能受 CORS(Allow-Origin: * + credentials) 或网络影响，继续走页面与 Cookie 兜底
  }

  // 优先用已打开的视频号页面同源探测，既能避开后台 CORS 限制又能拿到真实账号信息
  const tabResult = await probeShipinhaoTab();
  if (tabResult) {
    return tabResult;
  }

  // 若接口明确返回未登录错误码且无已登录标签页，判定为未登录
  if (explicitLoggedOut) {
    return loggedOut("shipinhao", "api");
  }

  // 若后台 fetch 失败（如 CORS）且未打开标签页，则回退到 Cookie 存在性判断
  const hasCookie = await hasAnyAuthCookie(getPlatformById("shipinhao")!);
  return hasCookie
    ? loggedIn("shipinhao", { accountName: "微信视频号（已登录）" }, "cookie")
    : loggedOut("shipinhao", "cookie");
}

async function detectKuaishou(): Promise<PlatformAuthStatus> {
  const endpoints = [
    { url: "https://cp.kuaishou.com/rest/v2/creator/pc/user/info", method: "GET" },
    { url: "https://cp.kuaishou.com/rest/cp/creator/pc/authority/account/current", method: "POST", body: "{}" },
  ];
  for (const ep of endpoints) {
    try {
      const res = await fetchWithTimeout(ep.url, {
        method: ep.method,
        headers: { "Content-Type": "application/json" },
        ...(ep.body ? { body: ep.body } : {}),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const user = json?.data?.userInfo || json?.data || json?.userInfo;
      if ((json?.result === 1 || json?.result === 0) && user && (user.userName || user.name || user.userId)) {
        return loggedIn("kuaishou", {
          accountName: user.userName || user.name || "快手创作者",
          accountId: user.userId ? String(user.userId) : undefined,
          avatarUrl: user.headUrl || user.avatar,
        });
      }
      if (json?.result === 109 || json?.result === 401) {
        return loggedOut("kuaishou", "api");
      }
    } catch {
      // continue
    }
  }
  const hasCookie = await hasAnyAuthCookie(getPlatformById("kuaishou")!);
  return hasCookie
    ? loggedIn("kuaishou", { accountName: "快手创作者（已登录）" }, "cookie")
    : loggedOut("kuaishou", "cookie");
}

async function detectTiktok(): Promise<PlatformAuthStatus> {
  try {
    const res = await fetchWithTimeout("https://www.tiktok.com/passport/web/account/info/");
    if (res.ok) {
      const json = await res.json();
      if (json?.message === "success" && json?.data && (json.data.username || json.data.screen_name)) {
        return loggedIn("tiktok", {
          accountName: json.data.screen_name || `@${json.data.username}`,
          accountId: json.data.username ? `@${json.data.username}` : json.data.user_id_str,
          avatarUrl: json.data.avatar_url,
        });
      }
      if (json?.data?.error_code) {
        return loggedOut("tiktok", "api");
      }
    }
  } catch {
    // fallback
  }
  const hasCookie = await hasAnyAuthCookie(getPlatformById("tiktok")!);
  return hasCookie
    ? loggedIn("tiktok", { accountName: "TikTok Creator" }, "cookie")
    : loggedOut("tiktok", "cookie");
}

async function detectYoutube(): Promise<PlatformAuthStatus> {
  try {
    const res = await fetchWithTimeout("https://studio.youtube.com/", { redirect: "manual" });
    if (res.type === "opaqueredirect" || res.status === 302 || res.status === 301) {
      return loggedOut("youtube", "probe");
    }
    if (res.ok) {
      const html = await res.text();
      if (html.includes("ServiceLogin") && !html.includes("CHANNEL_ID")) {
        return loggedOut("youtube", "probe");
      }
      const channelTitleMatch = html.match(/"channelTitle"\s*:\s*"([^"]+)"/) ||
        html.match(/"title"\s*:\s*"([^"]+)"\s*,\s*"avatar"/);
      const channelIdMatch = html.match(/"CHANNEL_ID"\s*:\s*"([^"]+)"/) ||
        html.match(/"externalChannelId"\s*:\s*"([^"]+)"/);
      const avatarMatch = html.match(/"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*\[\s*\{\s*"url"\s*:\s*"([^"]+)"/);
      if (channelIdMatch || channelTitleMatch) {
        return loggedIn(
          "youtube",
          {
            accountName: channelTitleMatch?.[1] || "YouTube 频道",
            accountId: channelIdMatch?.[1],
            avatarUrl: avatarMatch?.[1],
          },
          "probe",
        );
      }
    }
  } catch {
    // fallback below
  }
  const hasCookie = await hasAnyAuthCookie(getPlatformById("youtube")!);
  return hasCookie
    ? loggedIn("youtube", { accountName: "Google / YouTube 已登录" }, "cookie")
    : loggedOut("youtube", "cookie");
}

async function probeOpenCreatorTab(platform: PlatformDefinition): Promise<PlatformAuthStatus | null> {
  try {
    const tabs = await chrome.tabs.query({});
    const host = new URL(platform.homeUrl).hostname;
    const match = tabs.find((t) => t.id && t.url && t.url.includes(host));
    if (!match?.id) return null;
    const results = await chrome.scripting.executeScript({
      target: { tabId: match.id },
      func: () => {
        const text = document.body?.innerText || "";
        const img = document.querySelector<HTMLImageElement>(
          'img[src*="avatar"], img[class*="avatar"], [class*="avatar"] img',
        );
        const nameEl = document.querySelector<HTMLElement>(
          '[class*="nickname"], [class*="user-name"], [class*="username"], [class*="channel-name"]',
        );
        return {
          url: location.href,
          title: document.title,
          hasLoginPrompt: /login|登录|扫码/i.test(location.pathname),
          accountName: nameEl?.innerText?.trim() || "",
          avatarUrl: img?.src || "",
          snippetLen: text.length,
        };
      },
    });
    const info = results?.[0]?.result;
    if (!info) return null;
    if (info.hasLoginPrompt) return loggedOut(platform.id, "probe");
    if (info.accountName) {
      return loggedIn(platform.id, { accountName: info.accountName, avatarUrl: info.avatarUrl }, "probe");
    }
    return null;
  } catch {
    return null;
  }
}

const DETECTORS: Record<PlatformId, () => Promise<PlatformAuthStatus>> = {
  bilibili: detectBilibili,
  douyin: detectDouyin,
  xiaohongshu: detectXiaohongshu,
  shipinhao: detectShipinhao,
  kuaishou: detectKuaishou,
  tiktok: detectTiktok,
  youtube: detectYoutube,
};

export async function detectPlatformAuth(platformId: PlatformId): Promise<PlatformAuthStatus> {
  const platform = getPlatformById(platformId);
  if (!platform) {
    return { platformId, state: "error", checkedAt: Date.now(), error: "未知平台" };
  }

  try {
    const hasCookie = await hasAnyAuthCookie(platform);
    if (!hasCookie) {
      if (platformId === "shipinhao") {
        return await detectShipinhao();
      }
      // YouTube 等平台仍可检查是否已有已打开的创作者页面兜底
      const tabResult = await probeOpenCreatorTab(platform);
      return tabResult ?? loggedOut(platformId, "cookie");
    }

    const result = await DETECTORS[platformId]();
    if (result.state === "logged_in" && (!result.accountName || result.accountName.includes("（已登录）"))) {
      const tabResult =
        platformId === "shipinhao"
          ? await probeShipinhaoTab()
          : await probeOpenCreatorTab(platform);
      if (tabResult?.state === "logged_in" && tabResult.accountName) {
        return tabResult;
      }
    }
    return result;
  } catch (err) {
    return {
      platformId,
      state: "error",
      checkedAt: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function detectAllPlatformsAuth(): Promise<Record<PlatformId, PlatformAuthStatus>> {
  const entries = await Promise.all(
    PLATFORMS.map(async (p) => [p.id, await detectPlatformAuth(p.id)] as const),
  );
  return Object.fromEntries(entries) as Record<PlatformId, PlatformAuthStatus>;
}
