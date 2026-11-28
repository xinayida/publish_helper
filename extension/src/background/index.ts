import type { PlatformId } from "@shared/types";
import type { ExecuteFromDashboardPayload } from "@/types";
import { detectAllPlatformsAuth, detectPlatformAuth } from "./auth-detector";
import { broadcastToDashboard, openOrFocusDashboard } from "./dashboard-window";
import { openPlatformLoginTab, registerLoginWatcher } from "./login-watcher";
import { connectNativeBridge, getBridgeState, subscribeBridgeState } from "./native-bridge";
import {
  cancelTask,
  getTaskRecord,
  retryPlatformInTask,
  runDashboardTask,
  subscribeTaskUpdates,
} from "./task-runner";

const KEEPALIVE_ALARM = "publish-helper-keepalive";

chrome.action.onClicked.addListener(() => {
  void openOrFocusDashboard();
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
  connectNativeBridge(false);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
  connectNativeBridge(false);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    connectNativeBridge(false);
  }
});

registerLoginWatcher((status) => {
  broadcastToDashboard({ type: "AUTH_STATUS_UPDATED", payload: status });
});

subscribeTaskUpdates((task) => {
  broadcastToDashboard({ type: "TASK_UPDATED", payload: task });
});

subscribeBridgeState((state) => {
  broadcastToDashboard({ type: "BRIDGE_STATE_UPDATED", payload: state });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handle = async () => {
    switch (msg?.type) {
      case "GET_BRIDGE_STATE":
        return { ok: true, state: getBridgeState() };
      case "RECONNECT_BRIDGE":
        return { ok: true, state: connectNativeBridge(true) };
      case "DETECT_ALL_AUTH":
        return { ok: true, statuses: await detectAllPlatformsAuth() };
      case "DETECT_PLATFORM_AUTH":
        return { ok: true, status: await detectPlatformAuth(msg.platformId as PlatformId) };
      case "OPEN_LOGIN_TAB":
        return { ok: true, tabId: await openPlatformLoginTab(msg.platformId as PlatformId) };
      case "EXECUTE_DASHBOARD_TASK": {
        const task = await runDashboardTask(msg.payload as ExecuteFromDashboardPayload);
        return { ok: true, task };
      }
      case "RETRY_PLATFORM_TASK": {
        const task = await retryPlatformInTask(
          String(msg.requestId || ""),
          msg.platformId as PlatformId,
          msg.fallback as Parameters<typeof retryPlatformInTask>[2],
        );
        return { ok: true, task };
      }
      case "CANCEL_TASK":
        return { ok: true, ...cancelTask(String(msg.requestId || "")) };
      case "GET_TASKS":
        return { ok: true, tasks: getTaskRecord() };
      default:
        return { ok: false, error: "未知消息类型" };
    }
  };

  void handle()
    .then(sendResponse)
    .catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
  return true;
});

// 初始化连接一次
connectNativeBridge(false);
