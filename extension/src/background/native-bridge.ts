import { PLATFORMS } from "@shared/platforms";
import { NATIVE_HOST_NAME, PROTOCOL_VERSION, createBridgeResponse } from "@shared/protocol";
import { readDashboardState, writeDashboardPrefill, writeDashboardState } from "@/shared/dashboard-state";
import type { BridgeConnectionState } from "@/types";
import { detectAllPlatformsAuth } from "./auth-detector";
import { broadcastToDashboard, openOrFocusDashboard } from "./dashboard-window";
import { cancelTask, getTaskRecord, runCliTask } from "./task-runner";

let port: chrome.runtime.Port | null = null;
let bridgeState: BridgeConnectionState = { connected: false };
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
const stateListeners = new Set<(state: BridgeConnectionState) => void>();

export function getBridgeState(): BridgeConnectionState {
  return { ...bridgeState };
}

export function subscribeBridgeState(fn: (state: BridgeConnectionState) => void): () => void {
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
}

function setBridgeState(next: BridgeConnectionState): void {
  bridgeState = next;
  for (const fn of stateListeners) {
    try {
      fn({ ...bridgeState });
    } catch {
      // ignore
    }
  }
}

async function handleNativeRequest(req: {
  id: string;
  action: string;
  payload?: Record<string, unknown>;
}): Promise<void> {
  if (!port) return;
  const reply = (ok: boolean, body: Record<string, unknown>) => {
    try {
      port?.postMessage(
        createBridgeResponse({
          id: req.id,
          ok,
          ...(ok ? { result: body } : { error: body as { code: string; message: string } }),
        }),
      );
    } catch {
      // ignore closed port
    }
  };

  try {
    switch (req.action) {
      case "ping": {
        reply(true, {
          alive: true,
          extensionId: chrome.runtime.id,
          extensionVersion: chrome.runtime.getManifest().version,
          timestamp: Date.now(),
        });
        break;
      }
      case "platforms": {
        const [authMap, dashboardState] = await Promise.all([
          detectAllPlatformsAuth(),
          readDashboardState(),
        ]);
        reply(true, {
          platforms: PLATFORMS.map((p) => ({
            id: p.id,
            name: p.name,
            region: p.region,
            limits: p.limits,
            extraFields: p.extraFields,
            auth: authMap[p.id],
          })),
          dashboardState,
        });
        break;
      }
      case "fill":
      case "publish": {
        const payload = req.payload as Parameters<typeof runCliTask>[0];
        const dashboardState = await readDashboardState();
        let platforms = payload.platforms;
        if (!Array.isArray(platforms) || platforms.length === 0) {
          platforms = dashboardState.selectedPlatforms;
        }
        const taskMode = req.action === "publish" ? "publish" : "fill";
        // 任务未显式指定时沿用工作台「顺序执行」开关
        const sequential =
          typeof payload.sequential === "boolean" ? payload.sequential : dashboardState.sequential;
        const data = payload.data || {};
        await writeDashboardState({ selectedPlatforms: platforms, mode: taskMode, sequential });
        const initialPrefill = await writeDashboardPrefill({
          selectedPlatforms: platforms,
          mode: taskMode,
          sequential,
          data,
        });
        broadcastToDashboard({ type: "DASHBOARD_PREFILL_UPDATED", payload: initialPrefill });
        await openOrFocusDashboard();
        // 留出页面挂载监听时间，让用户先看到已填入的 Dashboard 内容
        await new Promise((r) => setTimeout(r, 350));

        const task = await runCliTask({
          ...payload,
          platforms,
          mode: taskMode,
          sequential,
          onAssetsCached: async (assetRefs) => {
            const updatedPrefill = await writeDashboardPrefill({
              selectedPlatforms: platforms,
              mode: taskMode,
              sequential,
              data,
              assets: assetRefs,
            });
            broadcastToDashboard({ type: "DASHBOARD_PREFILL_UPDATED", payload: updatedPrefill });
          },
        });
        reply(true, task as unknown as Record<string, unknown>);
        break;
      }
      case "status": {
        const requestId = typeof req.payload?.requestId === "string" ? req.payload.requestId : undefined;
        const result = getTaskRecord(requestId);
        reply(true, { status: result });
        break;
      }
      case "cancel": {
        const requestId = String(req.payload?.requestId || "");
        reply(true, cancelTask(requestId));
        break;
      }
      default:
        reply(false, { code: "UNSUPPORTED_ACTION", message: `未知 action: ${req.action}` });
    }
  } catch (err) {
    reply(false, {
      code: "EXTENSION_EXECUTION_ERROR",
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export function connectNativeBridge(manual = false): BridgeConnectionState {
  if (port) return getBridgeState();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    const nextPort = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    port = nextPort;
    nextPort.postMessage({
      kind: "bridge_registration",
      protocolVersion: PROTOCOL_VERSION,
      extensionId: chrome.runtime.id,
      extensionVersion: chrome.runtime.getManifest().version,
    });
    setBridgeState({ connected: true, lastConnectedAt: Date.now() });

    nextPort.onMessage.addListener((msg) => {
      if (msg?.kind === "request" && msg.id && msg.action) {
        void handleNativeRequest(msg);
      }
    });

    nextPort.onDisconnect.addListener(() => {
      const lastError = chrome.runtime.lastError?.message;
      port = null;
      setBridgeState({
        connected: false,
        error: lastError || "本机 CLI Host 未安装或已断开",
      });
      // 若曾成功连接或用户手动重试过，15 秒后尝试温和重连一次
      if (!manual && !lastError?.includes("not found")) {
        reconnectTimer = setTimeout(() => connectNativeBridge(false), 15_000);
      }
    });
  } catch (err) {
    port = null;
    setBridgeState({
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return getBridgeState();
}
