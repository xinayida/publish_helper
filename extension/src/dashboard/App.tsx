import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { PLATFORMS } from "@shared/platforms";
import { validateShortVideoTask } from "@shared/validate";
import type { AssetRole, PlatformId, TaskMode } from "@shared/types";
import type { PublishHistoryRecord } from "@shared/types";
import { deleteAssetFile, loadAssetBlob, saveAssetFile } from "@/shared/asset-db";
import {
  readDashboardPrefill,
  readDashboardState,
  writeDashboardState,
  type DashboardPrefillState,
} from "@/shared/dashboard-state";
import type {
  BridgeConnectionState,
  DashboardAssetRef,
  ExecuteFromDashboardPayload,
  PlatformAuthStatus,
  TaskRecord,
} from "@/types";
import { HeaderBar } from "./components/HeaderBar";
import { PlatformGrid } from "./components/PlatformGrid";
import { VideoForm, type SelectedMediaState } from "./components/VideoForm";
import { PlatformExtrasPanel } from "./components/PlatformExtrasPanel";
import { TaskExecutionBar } from "./components/TaskExecutionBar";
import { AiAnalyzeModal } from "./components/AiAnalyzeModal";
import type { AiGeneratedContent } from "./ai/ai-content";
import { PublishHistoryModal } from "./components/PublishHistoryModal";
import { usePublishHistory } from "./usePublishHistory";

/** 表单素材槽位对应的缓存 ID 与本地路径（路径仅 CLI 任务可获取） */
interface SelectedAssetMeta {
  assetId: string;
  path?: string;
}
type SelectedAssetMap = Partial<Record<AssetRole, SelectedAssetMeta>>;

type MediaFileKey = "videoFile" | "coverFile" | "horizontalCoverFile";
type MediaPreviewUrlKey = "videoPreviewUrl" | "coverPreviewUrl" | "horizontalCoverPreviewUrl";

const ASSET_ROLES: readonly AssetRole[] = ["video", "cover", "horizontalCover"];
const MEDIA_SLOT: Record<AssetRole, { file: MediaFileKey; previewUrl: MediaPreviewUrlKey }> = {
  video: { file: "videoFile", previewUrl: "videoPreviewUrl" },
  cover: { file: "coverFile", previewUrl: "coverPreviewUrl" },
  horizontalCover: { file: "horizontalCoverFile", previewUrl: "horizontalCoverPreviewUrl" },
};
const DEFAULT_ASSET_TYPE: Record<AssetRole, string> = {
  video: "video/mp4",
  cover: "image/jpeg",
  horizontalCover: "image/jpeg",
};

function createInitialAuthMap(): Record<PlatformId, PlatformAuthStatus> {
  const now = Date.now();
  return Object.fromEntries(
    PLATFORMS.map((p) => [p.id, { platformId: p.id, state: "checking", checkedAt: now }]),
  ) as Record<PlatformId, PlatformAuthStatus>;
}

/** 把素材缓存还原成可预览、可提交的 File（不复制文件，仅引用缓存） */
function fileFromStoredAsset(
  stored: { blob: Blob; name: string; type: string },
  ref: { name: string; type: string },
): File {
  return new File([stored.blob], stored.name || ref.name, {
    type: stored.type || ref.type || "application/octet-stream",
  });
}

/** 收集表单当前素材的引用；提交任务与重新发布共用同一结构 */
function collectAssetRefs(media: SelectedMediaState, selected: SelectedAssetMap): DashboardAssetRef[] {
  return ASSET_ROLES.flatMap((role) => {
    const meta = selected[role];
    const file = media[MEDIA_SLOT[role].file];
    if (!meta || !file) return [];
    return [
      {
        role,
        assetId: meta.assetId,
        name: file.name,
        type: file.type || DEFAULT_ASSET_TYPE[role],
        size: file.size,
        ...(meta.path ? { path: meta.path } : {}),
      },
    ];
  });
}

function omitAsset(map: SelectedAssetMap, role: AssetRole): SelectedAssetMap {
  const next = { ...map };
  delete next[role];
  return next;
}

export function App() {
  const [authMap, setAuthMap] = useState<Record<PlatformId, PlatformAuthStatus>>(createInitialAuthMap);
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([]);
  const [isRefreshingAll, setIsRefreshingAll] = useState(true);
  const [bridgeState, setBridgeState] = useState<BridgeConnectionState>({ connected: false });

  const [media, setMedia] = useState<SelectedMediaState>({
    videoFile: null,
    videoPreviewUrl: "",
    coverFile: null,
    coverPreviewUrl: "",
    horizontalCoverFile: null,
    horizontalCoverPreviewUrl: "",
  });
  const [assetMeta, setAssetMeta] = useState<SelectedAssetMap>({});
  /** 已被任务（进而被发布历史）引用的素材缓存 ID：表单移除或替换素材时不删除 */
  const [pinnedAssetIds, setPinnedAssetIds] = useState<ReadonlySet<string>>(() => new Set());

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [publishTime, setPublishTime] = useState("");
  const [extra, setExtra] = useState<Record<string, Record<string, unknown>>>({});
  const [mode, setMode] = useState<TaskMode>("fill");
  const [sequential, setSequential] = useState(true);
  const [stateHydrated, setStateHydrated] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [currentTask, setCurrentTask] = useState<TaskRecord | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [retryingPlatform, setRetryingPlatform] = useState<PlatformId | null>(null);
  const historyRecords = usePublishHistory();
  const historyDialogId = useId();
  const aiDialogId = useId();

  /** 替换或清空某个素材槽位的文件与预览地址 */
  const updateMedia = useCallback((role: AssetRole, file: File | null, previewUrl = "") => {
    const slot = MEDIA_SLOT[role];
    setMedia((prev) => {
      if (prev[slot.previewUrl]) URL.revokeObjectURL(prev[slot.previewUrl]);
      return { ...prev, [slot.file]: file, [slot.previewUrl]: previewUrl };
    });
  }, []);

  const applyPrefillToDashboard = useCallback(
    async (prefill: DashboardPrefillState) => {
      if (prefill.selectedPlatforms.length > 0) {
        setSelectedPlatforms(prefill.selectedPlatforms);
      }
      setMode(prefill.mode);
      if (typeof prefill.sequential === "boolean") setSequential(prefill.sequential);
      const d = prefill.data || {};
      if (typeof d.title === "string") setTitle(d.title);
      if (typeof d.description === "string") setDescription(d.description);
      if (Array.isArray(d.tags)) setTags(d.tags);
      if (typeof d.publishTime === "string") setPublishTime(d.publishTime);
      if (d.extra && typeof d.extra === "object") setExtra(d.extra);

      if (Array.isArray(prefill.assets) && prefill.assets.length > 0) {
        const nextAssets: SelectedAssetMap = {};
        for (const ref of prefill.assets) {
          nextAssets[ref.role] = { assetId: ref.assetId, ...(ref.path ? { path: ref.path } : {}) };
          const stored = await loadAssetBlob(ref.assetId).catch(() => null);
          if (!stored) continue;
          const file = fileFromStoredAsset(stored, ref);
          updateMedia(ref.role, file, URL.createObjectURL(file));
        }
        setAssetMeta((prev) => ({ ...prev, ...nextAssets }));
        // CLI 任务的素材缓存会被其发布历史引用，表单替换素材时不能删除
        const assetIds = Object.values(nextAssets).map((meta) => meta.assetId);
        setPinnedAssetIds((prev) => new Set([...prev, ...assetIds]));
      }
    },
    [updateMedia],
  );

  const refreshAllPlatforms = useCallback(async () => {
    setIsRefreshingAll(true);
    setAuthMap((prev) => {
      const next = { ...prev };
      for (const p of PLATFORMS) {
        next[p.id] = { ...next[p.id], state: "checking" };
      }
      return next;
    });

    try {
      const res = await chrome.runtime.sendMessage({ type: "DETECT_ALL_AUTH" });
      if (res?.ok && res.statuses) {
        const statuses = res.statuses as Record<PlatformId, PlatformAuthStatus>;
        setAuthMap(statuses);
        setSelectedPlatforms((prev) => prev.filter((pid) => statuses[pid]?.state === "logged_in"));
      }
    } finally {
      setIsRefreshingAll(false);
    }
  }, []);

  const refreshSinglePlatform = useCallback(async (platformId: PlatformId) => {
    setAuthMap((prev) => ({
      ...prev,
      [platformId]: { ...prev[platformId], state: "checking" },
    }));
    const res = await chrome.runtime.sendMessage({ type: "DETECT_PLATFORM_AUTH", platformId });
    if (res?.ok && res.status) {
      const status = res.status as PlatformAuthStatus;
      setAuthMap((prev) => ({ ...prev, [platformId]: status }));
      if (status.state !== "logged_in") {
        setSelectedPlatforms((prev) => prev.filter((id) => id !== platformId));
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([readDashboardState(), readDashboardPrefill()]).then(
      async ([saved, prefill]) => {
        if (!active) return;
        if (prefill && prefill.updatedAt >= saved.updatedAt) {
          await applyPrefillToDashboard(prefill);
        } else {
          if (saved.selectedPlatforms.length > 0) {
            setSelectedPlatforms(saved.selectedPlatforms);
          }
          setMode(saved.mode);
          setSequential(saved.sequential);
        }
        if (active) setStateHydrated(true);
      },
    );

    void chrome.runtime.sendMessage({ type: "GET_TASKS" }).then((res) => {
      if (!active) return;
      const list = Array.isArray(res?.tasks) ? (res.tasks as TaskRecord[]) : [];
      if (list.length > 0) {
        setCurrentTask(list[0]);
        setIsRunning(list[0].status === "running" || list[0].status === "pending");
      }
    });

    void refreshAllPlatforms();
    void chrome.runtime.sendMessage({ type: "GET_BRIDGE_STATE" }).then((res) => {
      if (res?.ok && res.state) setBridgeState(res.state);
    });

    const onMessage = (msg: { type?: string; payload?: unknown }) => {
      if (msg?.type === "AUTH_STATUS_UPDATED" && msg.payload) {
        const status = msg.payload as PlatformAuthStatus;
        setAuthMap((prev) => ({ ...prev, [status.platformId]: status }));
        if (status.state !== "logged_in") {
          setSelectedPlatforms((prev) => prev.filter((id) => id !== status.platformId));
        }
      } else if (msg?.type === "DASHBOARD_PREFILL_UPDATED" && msg.payload) {
        void applyPrefillToDashboard(msg.payload as DashboardPrefillState);
      } else if (msg?.type === "TASK_UPDATED" && msg.payload) {
        const task = msg.payload as TaskRecord;
        setCurrentTask(task);
        setIsRunning(task.status === "running" || task.status === "pending");
      } else if (msg?.type === "BRIDGE_STATE_UPDATED" && msg.payload) {
        setBridgeState(msg.payload as BridgeConnectionState);
      }
    };

    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      active = false;
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, [refreshAllPlatforms, applyPrefillToDashboard]);

  useEffect(() => {
    if (!stateHydrated) return;
    void writeDashboardState({ selectedPlatforms, mode, sequential });
  }, [selectedPlatforms, mode, sequential, stateHydrated]);

  const loggedInCount = useMemo(
    () => PLATFORMS.filter((p) => authMap[p.id]?.state === "logged_in").length,
    [authMap],
  );

  const handleToggleSelect = (platformId: PlatformId) => {
    if (authMap[platformId]?.state !== "logged_in") return;
    setSelectedPlatforms((prev) =>
      prev.includes(platformId) ? prev.filter((id) => id !== platformId) : [...prev, platformId],
    );
    setValidationError(null);
  };

  const handleSelectAllLoggedIn = () => {
    setSelectedPlatforms(
      PLATFORMS.filter((p) => authMap[p.id]?.state === "logged_in").map((p) => p.id),
    );
    setValidationError(null);
  };

  const handleLoginClick = (platformId: PlatformId) => {
    void chrome.runtime.sendMessage({ type: "OPEN_LOGIN_TAB", platformId });
  };

  const handleAssetChange = async (role: AssetRole, file: File | null) => {
    const previous = assetMeta[role];
    if (previous && !pinnedAssetIds.has(previous.assetId)) {
      await deleteAssetFile(previous.assetId).catch(() => {});
    }

    if (!file) {
      updateMedia(role, null);
      setAssetMeta((prev) => omitAsset(prev, role));
      return;
    }

    const id = `${role}-${crypto.randomUUID()}`;
    await saveAssetFile(id, file);
    setAssetMeta((prev) => ({ ...prev, [role]: { assetId: id } }));
    updateMedia(role, file, URL.createObjectURL(file));
    if (role === "video") setValidationError(null);
  };

  const handleExtraChange = (platformId: PlatformId, key: string, value: unknown) => {
    setExtra((prev) => ({
      ...prev,
      [platformId]: {
        ...(prev[platformId] || {}),
        [key]: value,
      },
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const assets = collectAssetRefs(media, assetMeta);

    const requestId = `ph-${crypto.randomUUID().slice(0, 12)}`;
    try {
      const normalized = validateShortVideoTask({
        requestId,
        mode,
        platforms: selectedPlatforms,
        data: { title, description, tags, publishTime, extra },
        assets,
      });

      // 校验通过后才标记：本次提交的素材会被发布历史引用，之后在表单中替换它们时不再删除缓存
      const assetIds = assets.map((ref) => ref.assetId);
      if (assetIds.length > 0) {
        setPinnedAssetIds((prev) => new Set([...prev, ...assetIds]));
      }

      setIsRunning(true);
      const payload: ExecuteFromDashboardPayload = {
        requestId,
        mode: normalized.mode,
        sequential,
        platforms: normalized.platforms,
        data: normalized.data,
        assets,
      };
      const res = await chrome.runtime.sendMessage({ type: "EXECUTE_DASHBOARD_TASK", payload });
      if (res?.ok && res.task) {
        setCurrentTask(res.task as TaskRecord);
      } else if (res?.error) {
        setValidationError(String(res.error));
      }
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
    }
  };

  /** 从发布历史重新打开：恢复文字内容、平台、模式与素材，编辑后可再次发布 */
  const handleReopenHistory = async (record: PublishHistoryRecord) => {
    setValidationError(null);

    // 只恢复当前已登录（或仍在检测）的平台，保持「已勾选 ⊆ 已登录」
    setSelectedPlatforms(
      record.platforms.filter(
        (pid) => authMap[pid]?.state === "logged_in" || authMap[pid]?.state === "checking",
      ),
    );
    setMode(record.mode);
    setSequential(record.sequential);
    setTitle(record.data.title);
    setDescription(record.data.description);
    setTags(record.data.tags);
    setPublishTime(record.data.publishTime);
    setExtra(record.data.extra);

    // 清空当前素材：被发布历史引用的缓存保留，其余（从未提交过的手动选择）照常清理
    for (const role of ASSET_ROLES) {
      const current = assetMeta[role];
      if (current && !pinnedAssetIds.has(current.assetId)) {
        await deleteAssetFile(current.assetId).catch(() => {});
      }
      updateMedia(role, null);
    }

    const nextAssets: SelectedAssetMap = {};
    const missing: string[] = [];
    for (const ref of record.assets) {
      nextAssets[ref.role] = { assetId: ref.assetId, ...(ref.path ? { path: ref.path } : {}) };
      const stored = await loadAssetBlob(ref.assetId).catch(() => null);
      if (!stored) {
        missing.push(ref.path || ref.name);
        continue;
      }
      const file = fileFromStoredAsset(stored, ref);
      updateMedia(ref.role, file, URL.createObjectURL(file));
    }
    setAssetMeta(nextAssets);
    // 重新打开的素材仍被该条历史记录引用：之后在表单中移除或替换时不删除缓存
    const reopenedIds = record.assets.map((ref) => ref.assetId);
    if (reopenedIds.length > 0) {
      setPinnedAssetIds((prev) => new Set([...prev, ...reopenedIds]));
    }

    if (missing.length > 0) {
      setValidationError(`历史记录的素材缓存已失效，请重新选择文件：${missing.join("、")}`);
    }
  };

  /** AI 分析成功后，用生成的文案覆盖表单中的标题、简介与标签（封面与分平台参数不变） */
  const handleApplyAiContent = (content: AiGeneratedContent) => {
    setTitle(content.title);
    setDescription(content.description);
    setTags(content.tags);
    setValidationError(null);
  };

  const handleReconnectBridge = async () => {
    const res = await chrome.runtime.sendMessage({ type: "RECONNECT_BRIDGE" });
    if (res?.ok && res.state) setBridgeState(res.state);
  };

  const handleCancelTask = async (requestId: string) => {
    await chrome.runtime.sendMessage({ type: "CANCEL_TASK", requestId });
  };

  const handleFocusTab = (tabId: number) => {
    void chrome.tabs.update(tabId, { active: true });
  };

  const handleRetryPlatform = async (requestId: string, platformId: PlatformId) => {
    setValidationError(null);
    setRetryingPlatform(platformId);
    setIsRunning(true);
    try {
      const res = await chrome.runtime.sendMessage({
        type: "RETRY_PLATFORM_TASK",
        requestId,
        platformId,
        fallback: {
          mode,
          data: { title, description, tags, publishTime, extra },
          assets: collectAssetRefs(media, assetMeta),
        },
      });
      if (res?.ok && res.task) {
        setCurrentTask(res.task as TaskRecord);
      } else if (res?.error) {
        setValidationError(String(res.error));
      }
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryingPlatform(null);
      setIsRunning(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <HeaderBar
        bridgeState={bridgeState}
        isRefreshingAll={isRefreshingAll}
        loggedInCount={loggedInCount}
        selectedCount={selectedPlatforms.length}
        totalPlatforms={PLATFORMS.length}
        onRefreshAll={() => void refreshAllPlatforms()}
        onReconnectBridge={() => void handleReconnectBridge()}
        aiDialogId={aiDialogId}
        historyDialogId={historyDialogId}
      />

      <AiAnalyzeModal
        id={aiDialogId}
        videoFile={media.videoFile}
        selectedPlatforms={selectedPlatforms}
        onApply={handleApplyAiContent}
      />

      <PublishHistoryModal
        id={historyDialogId}
        records={historyRecords}
        onReopen={(record) => void handleReopenHistory(record)}
      />

      <main className="mx-auto max-w-7xl px-6 pt-6">
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
          <PlatformGrid
            platforms={PLATFORMS}
            authMap={authMap}
            selectedPlatforms={selectedPlatforms}
            onToggleSelect={handleToggleSelect}
            onSelectAllLoggedIn={handleSelectAllLoggedIn}
            onClearSelection={() => setSelectedPlatforms([])}
            onRefreshSingle={(pid) => void refreshSinglePlatform(pid)}
            onLoginClick={handleLoginClick}
          />

          <VideoForm
            media={media}
            title={title}
            description={description}
            tags={tags}
            publishTime={publishTime}
            selectedPlatforms={selectedPlatforms}
            onVideoChange={(f) => void handleAssetChange("video", f)}
            onCoverChange={(role, f) => void handleAssetChange(role, f)}
            onTitleChange={setTitle}
            onDescriptionChange={setDescription}
            onTagsChange={setTags}
            onPublishTimeChange={setPublishTime}
          />

          <PlatformExtrasPanel
            selectedPlatforms={selectedPlatforms}
            extra={extra}
            onChangeExtra={handleExtraChange}
          />

          <TaskExecutionBar
            mode={mode}
            onModeChange={setMode}
            sequential={sequential}
            onSequentialChange={setSequential}
            selectedCount={selectedPlatforms.length}
            selectedPlatforms={selectedPlatforms}
            validationError={validationError}
            isRunning={isRunning}
            retryingPlatform={retryingPlatform}
            currentTask={currentTask}
            onCancelTask={(id) => void handleCancelTask(id)}
            onFocusTab={handleFocusTab}
            onRetryPlatform={(reqId, pid) => void handleRetryPlatform(reqId, pid)}
          />
        </form>
      </main>
    </div>
  );
}
export default App;
