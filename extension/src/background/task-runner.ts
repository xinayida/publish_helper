import { getPlatformById } from "@shared/platforms";
import { taskFromPublishHistory } from "@shared/publish-history";
import { runPlatformSchedule } from "@shared/task-schedule";
import type {
  AssetRole,
  PlatformId,
  PlatformResultStatus,
  TaskContentData,
  TaskMode,
  TaskStatus,
} from "@shared/types";
import type { PublishHistoryRecord } from "@shared/types";
import { loadAssetBlob, saveAssetBlob } from "@/shared/asset-db";
import {
  findPublishHistoryRecord,
  upsertPublishHistoryRecord,
} from "@/shared/publish-history-store";
import type {
  DashboardAssetRef,
  ExecuteFromDashboardPayload,
  PlatformTaskProgress,
  TaskRecord,
} from "@/types";
import { detectPlatformAuth } from "./auth-detector";
import { resolvePlatformTab } from "./platform-tab";

const CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB chunks over Port

interface ResolvedAsset {
  role: AssetRole;
  name: string;
  type: string;
  size: number;
  readChunk: (offset: number, length: number) => Promise<ArrayBuffer>;
}

interface TaskExecutionContext {
  mode: TaskMode;
  data: TaskContentData;
  assets: ResolvedAsset[];
  /** 任务来源与素材引用：任务结束后据此写入发布历史 */
  source: PublishHistoryRecord["source"];
  assetRefs: DashboardAssetRef[];
}

const tasks = new Map<string, TaskRecord>();
const taskContexts = new Map<string, TaskExecutionContext>();
const cancelledRequests = new Set<string>();
const subscribers = new Set<(task: TaskRecord) => void>();

export function subscribeTaskUpdates(fn: (task: TaskRecord) => void): () => void {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

function emitTask(task: TaskRecord): void {
  for (const fn of subscribers) {
    try {
      fn({ ...task, results: { ...task.results } });
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getTaskRecord(requestId?: string): TaskRecord | TaskRecord[] | null {
  if (requestId) return tasks.get(requestId) ?? null;
  return [...tasks.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
}

export function cancelTask(requestId: string): { cancelled: boolean; task: TaskRecord | null } {
  const task = tasks.get(requestId) ?? null;
  cancelledRequests.add(requestId);
  if (!task) return { cancelled: false, task: null };
  if (task.status === "running" || task.status === "pending") {
    task.status = "cancelled";
    task.updatedAt = Date.now();
    for (const [pid, prog] of Object.entries(task.results)) {
      if (["pending", "opening", "uploading", "filling"].includes(prog.status)) {
        task.results[pid] = {
          ...prog,
          status: "cancelled",
          message: "任务已取消",
          updatedAt: Date.now(),
        };
      }
    }
    emitTask(task);
  }
  return { cancelled: true, task };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function resolveDashboardAssets(
  payload: Pick<ExecuteFromDashboardPayload, "assets">,
): Promise<ResolvedAsset[]> {
  const out: ResolvedAsset[] = [];
  for (const ref of payload.assets) {
    const stored = await loadAssetBlob(ref.assetId);
    if (!stored) {
      throw new Error(`找不到本地缓存素材: ${ref.name}，请重新选择文件`);
    }
    out.push({
      role: ref.role,
      name: stored.name || ref.name,
      type: stored.type || ref.type || "application/octet-stream",
      size: stored.blob.size,
      readChunk: (offset, length) => stored.blob.slice(offset, offset + length).arrayBuffer(),
    });
  }
  return out;
}

async function resolveCliAssets(
  requestId: string,
  assets: Array<{
    role?: AssetRole;
    name?: string;
    type?: string;
    size?: number;
    blobUrl?: string;
    path?: string;
  }>,
): Promise<{ resolved: ResolvedAsset[]; assetRefs: DashboardAssetRef[] }> {
  const out: ResolvedAsset[] = [];
  const assetRefs: DashboardAssetRef[] = [];
  for (let i = 0; i < assets.length; i += 1) {
    const asset = assets[i];
    if (!asset.blobUrl) {
      throw new Error(`CLI 素材缺少 blobUrl: ${asset.name || "unknown"}`);
    }
    const res = await fetch(asset.blobUrl, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`拉取本地 CLI 素材失败 (${res.status}): ${asset.name || asset.blobUrl}`);
    }
    const blob = await res.blob();
    const role: AssetRole = asset.role || "video";
    const name = asset.name || "video.mp4";
    const type = asset.type || blob.type || "video/mp4";
    const assetId = `${requestId}:${role}:${i}`;
    await saveAssetBlob(assetId, { name, type, size: blob.size, blob }).catch(() => {});
    assetRefs.push({
      role,
      assetId,
      name,
      type,
      size: blob.size,
      ...(asset.path ? { path: asset.path } : {}),
    });
    out.push({
      role,
      name,
      type,
      size: blob.size,
      readChunk: (offset, length) => blob.slice(offset, offset + length).arrayBuffer(),
    });
  }
  return { resolved: out, assetRefs };
}

async function waitForTabReady(tabId: number, timeoutMs = 90_000): Promise<void> {
  const current = await chrome.tabs.get(tabId);
  if (current.status === "complete") return;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      clearInterval(domPoller);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
    const done = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("等待发布页面加载超时"));
    }, timeoutMs);

    const onUpdated = (id: number, info: chrome.tabs.TabChangeInfo) => {
      if (id === tabId && info.status === "complete") {
        done();
      }
    };
    chrome.tabs.onUpdated.addListener(onUpdated);

    // 部分重型创作者页因埋点/长连接迟迟不触发 status=complete，12s 后定期检测 DOM 是否已可交互
    const startedAt = Date.now();
    const domPoller = setInterval(() => {
      if (settled || Date.now() - startedAt < 12_000) return;
      void chrome.scripting
        .executeScript({
          target: { tabId },
          func: () => ({
            readyState: document.readyState,
            hasBody: Boolean(document.body && document.body.children.length > 0),
          }),
        })
        .then((res) => {
          const info = res?.[0]?.result as { readyState?: string; hasBody?: boolean } | undefined;
          if (info?.hasBody && (info.readyState === "interactive" || info.readyState === "complete")) {
            done();
          }
        })
        .catch(() => {
          // 页面尚未注入就绪时忽略
        });
    }, 2500);
  });
}

async function streamAssetsAndExecute(
  tabId: number,
  requestId: string,
  platformId: PlatformId,
  mode: TaskMode,
  data: ExecuteFromDashboardPayload["data"],
  assets: ResolvedAsset[],
  onProgress: (status: PlatformResultStatus, message?: string, publicUrl?: string) => void,
): Promise<{ status: PlatformResultStatus; message: string; publicUrl?: string }> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content-bridge.js"],
  });

  const port = chrome.tabs.connect(tabId, { name: "publish-helper-channel" });

  return await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      try {
        port.disconnect();
      } catch {
        // ignore
      }
      fn();
    };

    port.onMessage.addListener((msg) => {
      if (msg?.type === "PROGRESS") {
        onProgress(msg.status, msg.message, msg.publicUrl);
        return;
      }
      if (msg?.type === "RESULT") {
        finish(() =>
          resolve({
            status: msg.status || (mode === "publish" ? "needs_check" : "filled"),
            message: msg.message || "处理完成",
            publicUrl: msg.publicUrl,
          }),
        );
        return;
      }
      if (msg?.type === "ERROR") {
        finish(() => reject(new Error(msg.message || "页面脚本执行失败")));
      }
    });

    port.onDisconnect.addListener(() => {
      if (!settled) {
        finish(() => reject(new Error("平台页面连接断开（可能发生页面跳转或关闭）")));
      }
    });

    void (async () => {
      try {
        for (let i = 0; i < assets.length; i += 1) {
          if (cancelledRequests.has(requestId)) {
            throw new Error("任务已取消");
          }
          const asset = assets[i];
          const assetKey = `${requestId}:${i}`;
          port.postMessage({
            type: "ASSET_START",
            assetKey,
            role: asset.role,
            name: asset.name,
            mimeType: asset.type,
            size: asset.size,
          });
          for (let offset = 0; offset < asset.size; offset += CHUNK_BYTES) {
            const buf = await asset.readChunk(offset, CHUNK_BYTES);
            port.postMessage({
              type: "ASSET_CHUNK",
              assetKey,
              base64: arrayBufferToBase64(buf),
            });
          }
          port.postMessage({ type: "ASSET_END", assetKey });
        }

        port.postMessage({
          type: "EXECUTE",
          payload: {
            requestId,
            platformId,
            mode,
            data,
          },
        });
      } catch (err) {
        finish(() => reject(err instanceof Error ? err : new Error(String(err))));
      }
    })();
  });
}

async function runPlatformStep(
  task: TaskRecord,
  platformId: PlatformId,
  data: ExecuteFromDashboardPayload["data"],
  assets: ResolvedAsset[],
  activateTab: boolean,
  options?: { reuseExistingTab?: boolean; preferredTabId?: number },
): Promise<void> {
  const update = (patch: Partial<PlatformTaskProgress>) => {
    task.results[platformId] = {
      ...task.results[platformId],
      ...patch,
      platformId,
      updatedAt: Date.now(),
    };
    task.updatedAt = Date.now();
    emitTask(task);
  };

  if (cancelledRequests.has(task.requestId)) {
    update({ status: "cancelled", message: "任务已取消" });
    return;
  }

  const platform = getPlatformById(platformId);
  if (!platform) {
    update({ status: "failed", message: `未知平台: ${platformId}` });
    return;
  }

  const auth = await detectPlatformAuth(platformId);
  if (auth.state !== "logged_in") {
    update({ status: "failed", message: `${platform.name} 未登录，请先登录后再试` });
    return;
  }

  update({
    status: "opening",
    message: options?.reuseExistingTab
      ? `正在检查 ${platform.name} 已打开的发布页...`
      : `正在打开 ${platform.name} 发布页...`,
  });

  const { tab, reused, navigated } = await resolvePlatformTab(platform, {
    activateTab,
    reuseExistingTab: options?.reuseExistingTab,
    preferredTabId: options?.preferredTabId,
  });
  if (!tab.id) {
    update({ status: "failed", message: "无法创建平台发布标签页" });
    return;
  }
  update({
    tabId: tab.id,
    message: reused
      ? navigated
        ? `已复用 ${platform.name} 页面，正在跳转到发布页...`
        : `检测到 ${platform.name} 发布页已打开，正在复用页面...`
      : `正在打开 ${platform.name} 发布页...`,
  });

  try {
    await waitForTabReady(tab.id, 90_000);
    // 给 SPA 框架留出初始挂载时间；已就绪的复用页面仅做短暂停留
    await new Promise((r) => setTimeout(r, navigated ? 2500 : 500));

    const outcome = await streamAssetsAndExecute(
      tab.id,
      task.requestId,
      platformId,
      task.mode,
      data,
      assets,
      (status, message, publicUrl) => update({ status, message, publicUrl }),
    );
    update({
      status: outcome.status,
      message: outcome.message,
      publicUrl: outcome.publicUrl,
    });
  } catch (err) {
    update({
      status: "failed",
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

function finalizeTaskStatus(task: TaskRecord): TaskStatus {
  if (cancelledRequests.has(task.requestId)) return "cancelled";
  const statuses = Object.values(task.results).map((r) => r.status);
  const okSet = new Set<PlatformResultStatus>(["filled", "published", "needs_check"]);
  const successCount = statuses.filter((s) => okSet.has(s)).length;
  if (successCount === statuses.length) return "completed";
  if (successCount > 0) return "partial";
  return "failed";
}

export async function runDashboardTask(payload: ExecuteFromDashboardPayload): Promise<TaskRecord> {
  const resolvedAssets = await resolveDashboardAssets(payload);
  return await executeResolvedTask(payload, resolvedAssets, {
    source: "dashboard",
    assetRefs: payload.assets,
  });
}

export async function runCliTask(payload: {
  requestId: string;
  mode: TaskMode;
  /** 未指定时按顺序执行（工作台开关已在 native-bridge 中解析） */
  sequential?: boolean;
  platforms: PlatformId[];
  data: TaskContentData;
  assets: Array<{
    role?: AssetRole;
    name?: string;
    type?: string;
    size?: number;
    blobUrl?: string;
    path?: string;
  }>;
  onAssetsCached?: (assetRefs: DashboardAssetRef[]) => void | Promise<void>;
}): Promise<TaskRecord> {
  const { resolved, assetRefs } = await resolveCliAssets(payload.requestId, payload.assets || []);
  if (payload.onAssetsCached) {
    await payload.onAssetsCached(assetRefs);
  }
  return await executeResolvedTask(
    {
      requestId: payload.requestId,
      mode: payload.mode,
      sequential: payload.sequential ?? true,
      platforms: payload.platforms,
      data: payload.data,
    },
    resolved,
    { source: "cli", assetRefs },
  );
}

export async function retryPlatformInTask(
  requestId: string,
  platformId: PlatformId,
  fallback?: {
    mode?: TaskMode;
    data?: TaskContentData;
    assets?: DashboardAssetRef[];
  },
): Promise<TaskRecord> {
  let existingTask = tasks.get(requestId) ?? null;
  let ctx = taskContexts.get(requestId) ?? null;
  // MV3 Service Worker 空闲后会被回收，内存中的任务随之丢失：从发布历史恢复完整的平台列表与各平台结果，
  // 使重新发布只更新对应平台，而不是用单平台任务覆盖整条历史记录
  if (!existingTask) {
    const record = await findPublishHistoryRecord(requestId);
    if (record) {
      existingTask = taskFromPublishHistory(record);
      ctx = {
        mode: record.mode,
        data: record.data,
        assets: [],
        source: record.source,
        assetRefs: record.assets,
      };
    }
  }
  const preferredTabId = existingTask?.results[platformId]?.tabId;

  const effectiveMode = fallback?.mode || existingTask?.mode || ctx?.mode || "fill";
  const effectiveData: TaskContentData = fallback?.data ||
    ctx?.data || {
      title: "",
      description: "",
      tags: [],
      publishTime: "",
      extra: {},
    };
  // 素材优先级：本次运行已解析的素材 → 表单当前素材 → 历史记录中的素材引用
  let effectiveAssets = ctx?.assets.length ? ctx.assets : undefined;
  let effectiveAssetRefs = ctx?.assetRefs;
  if (!effectiveAssets && fallback?.assets?.length) {
    effectiveAssets = await resolveDashboardAssets({ assets: fallback.assets });
    effectiveAssetRefs = fallback.assets;
  }
  if (!effectiveAssets && effectiveAssetRefs?.length) {
    effectiveAssets = await resolveDashboardAssets({ assets: effectiveAssetRefs });
  }
  if (!effectiveAssets || effectiveAssets.length === 0) {
    throw new Error("找不到原任务的视频素材缓存，请重新选择视频后再试");
  }

  cancelledRequests.delete(requestId);
  const now = Date.now();
  const task: TaskRecord = existingTask || {
    requestId,
    mode: effectiveMode,
    sequential: true,
    status: "running",
    platforms: [platformId],
    createdAt: now,
    updatedAt: now,
    results: {},
  };

  if (!task.platforms.includes(platformId)) {
    task.platforms = [...task.platforms, platformId];
  }
  task.mode = effectiveMode;
  task.status = "running";
  task.updatedAt = now;
  task.results[platformId] = {
    platformId,
    status: "pending",
    message: "准备重新发布...",
    ...(preferredTabId !== undefined ? { tabId: preferredTabId } : {}),
    updatedAt: now,
  };
  const context: TaskExecutionContext = {
    mode: effectiveMode,
    data: effectiveData,
    assets: effectiveAssets,
    source: ctx?.source ?? "dashboard",
    assetRefs: effectiveAssetRefs ?? [],
  };
  tasks.set(requestId, task);
  taskContexts.set(requestId, context);
  emitTask(task);

  await runPlatformStep(task, platformId, effectiveData, effectiveAssets, true, {
    reuseExistingTab: true,
    preferredTabId,
  });

  task.status = finalizeTaskStatus(task);
  task.updatedAt = Date.now();
  emitTask(task);
  await recordTaskHistory(task, context);
  return task;
}

/** 任务结束后写入发布历史：只保存文字内容、素材路径与各平台结果；写入失败不影响任务本身 */
async function recordTaskHistory(task: TaskRecord, ctx: TaskExecutionContext): Promise<void> {
  const results: PublishHistoryRecord["results"] = {};
  for (const [pid, progress] of Object.entries(task.results)) {
    results[pid as PlatformId] = {
      status: progress.status,
      ...(progress.message ? { message: progress.message } : {}),
      ...(progress.publicUrl ? { publicUrl: progress.publicUrl } : {}),
    };
  }
  const assets = ctx.assetRefs.map((ref) => ({
    role: ref.role,
    assetId: ref.assetId,
    name: ref.name,
    type: ref.type,
    size: ref.size,
    ...(ref.path ? { path: ref.path } : {}),
  }));

  try {
    await upsertPublishHistoryRecord({
      requestId: task.requestId,
      source: ctx.source,
      mode: task.mode,
      sequential: task.sequential,
      platforms: task.platforms,
      data: ctx.data,
      assets,
      status: task.status,
      results,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    });
  } catch {
    // 历史写入失败不影响任务结果
  }
}

async function executeResolvedTask(
  input: {
    requestId: string;
    mode: TaskMode;
    sequential: boolean;
    platforms: PlatformId[];
    data: TaskContentData;
  },
  assets: ResolvedAsset[],
  context: Pick<TaskExecutionContext, "source" | "assetRefs">,
): Promise<TaskRecord> {
  const { requestId, mode, sequential, platforms, data } = input;
  const now = Date.now();
  const results: Record<string, PlatformTaskProgress> = {};
  for (const pid of platforms) {
    results[pid] = {
      platformId: pid,
      status: "pending",
      message: "排队等待执行",
      updatedAt: now,
    };
  }

  const task: TaskRecord = {
    requestId,
    mode,
    sequential,
    status: "running",
    platforms,
    createdAt: now,
    updatedAt: now,
    results,
  };
  tasks.set(requestId, task);
  taskContexts.set(requestId, { mode, data, assets, ...context });
  emitTask(task);

  // 两种模式都只把首个平台的标签页置前，其余在后台打开（与并行执行时的既有行为一致）
  await runPlatformSchedule(
    platforms,
    (pid, idx) => runPlatformStep(task, pid, data, assets, idx === 0),
    {
      sequential,
      results: task.results,
      onAborted: (failedPlatformId, skippedPlatformIds) => {
        const failedName = getPlatformById(failedPlatformId)?.name || failedPlatformId;
        const abortedAt = Date.now();
        for (const pid of skippedPlatformIds) {
          task.results[pid] = {
            platformId: pid,
            status: "cancelled",
            message: `${failedName} 发布失败，已终止后续发布`,
            updatedAt: abortedAt,
          };
        }
        task.updatedAt = abortedAt;
      },
    },
  );

  task.status = finalizeTaskStatus(task);
  task.updatedAt = Date.now();
  emitTask(task);
  await recordTaskHistory(task, { mode, data, assets, ...context });
  return task;
}
