import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { PLATFORMS } from "@shared/platforms";
import { validateShortVideoTask } from "@shared/validate";
import type { PlatformId, TaskMode } from "@shared/types";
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
import { AiAgentModal } from "./components/AiAgentModal";

function createInitialAuthMap(): Record<PlatformId, PlatformAuthStatus> {
  const now = Date.now();
  return Object.fromEntries(
    PLATFORMS.map((p) => [p.id, { platformId: p.id, state: "checking", checkedAt: now }]),
  ) as Record<PlatformId, PlatformAuthStatus>;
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
  const [assetIds, setAssetIds] = useState<{
    video?: string;
    cover?: string;
    horizontalCover?: string;
  }>({});

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [publishTime, setPublishTime] = useState("");
  const [extra, setExtra] = useState<Record<string, Record<string, unknown>>>({});
  const [mode, setMode] = useState<TaskMode>("fill");
  const [stateHydrated, setStateHydrated] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [currentTask, setCurrentTask] = useState<TaskRecord | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [retryingPlatform, setRetryingPlatform] = useState<PlatformId | null>(null);

  const applyPrefillToDashboard = useCallback(async (prefill: DashboardPrefillState) => {
    if (prefill.selectedPlatforms.length > 0) {
      setSelectedPlatforms(prefill.selectedPlatforms);
    }
    setMode(prefill.mode);
    const d = prefill.data || {};
    if (typeof d.title === "string") setTitle(d.title);
    if (typeof d.description === "string") setDescription(d.description);
    if (Array.isArray(d.tags)) setTags(d.tags);
    if (typeof d.publishTime === "string") setPublishTime(d.publishTime);
    if (d.extra && typeof d.extra === "object") setExtra(d.extra);

    if (Array.isArray(prefill.assets) && prefill.assets.length > 0) {
      const nextAssetIds: { video?: string; cover?: string; horizontalCover?: string } = {};
      for (const ref of prefill.assets) {
        nextAssetIds[ref.role] = ref.assetId;
        const stored = await loadAssetBlob(ref.assetId).catch(() => null);
        if (!stored) continue;
        const file = new File([stored.blob], stored.name || ref.name, {
          type: stored.type || ref.type || "application/octet-stream",
        });
        const previewUrl = URL.createObjectURL(file);
        setMedia((prev) => {
          if (ref.role === "video") {
            if (prev.videoPreviewUrl) URL.revokeObjectURL(prev.videoPreviewUrl);
            return { ...prev, videoFile: file, videoPreviewUrl: previewUrl };
          }
          if (ref.role === "cover") {
            if (prev.coverPreviewUrl) URL.revokeObjectURL(prev.coverPreviewUrl);
            return { ...prev, coverFile: file, coverPreviewUrl: previewUrl };
          }
          if (prev.horizontalCoverPreviewUrl) URL.revokeObjectURL(prev.horizontalCoverPreviewUrl);
          return { ...prev, horizontalCoverFile: file, horizontalCoverPreviewUrl: previewUrl };
        });
      }
      setAssetIds((prev) => ({ ...prev, ...nextAssetIds }));
    }
  }, []);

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
    void writeDashboardState({ selectedPlatforms, mode });
  }, [selectedPlatforms, mode, stateHydrated]);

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

  const handleVideoChange = async (file: File | null) => {
    if (media.videoPreviewUrl) URL.revokeObjectURL(media.videoPreviewUrl);
    if (assetIds.video) await deleteAssetFile(assetIds.video).catch(() => {});

    if (!file) {
      setMedia((prev) => ({ ...prev, videoFile: null, videoPreviewUrl: "" }));
      setAssetIds((prev) => ({ ...prev, video: undefined }));
      return;
    }

    const id = `video-${crypto.randomUUID()}`;
    await saveAssetFile(id, file);
    setAssetIds((prev) => ({ ...prev, video: id }));
    setMedia((prev) => ({
      ...prev,
      videoFile: file,
      videoPreviewUrl: URL.createObjectURL(file),
    }));
    setValidationError(null);
  };

  const handleCoverChange = async (role: "cover" | "horizontalCover", file: File | null) => {
    const urlKey = role === "cover" ? "coverPreviewUrl" : "horizontalCoverPreviewUrl";
    const fileKey = role === "cover" ? "coverFile" : "horizontalCoverFile";
    if (media[urlKey]) URL.revokeObjectURL(media[urlKey]);
    if (assetIds[role]) await deleteAssetFile(assetIds[role]!).catch(() => {});

    if (!file) {
      setMedia((prev) => ({ ...prev, [fileKey]: null, [urlKey]: "" }));
      setAssetIds((prev) => ({ ...prev, [role]: undefined }));
      return;
    }

    const id = `${role}-${crypto.randomUUID()}`;
    await saveAssetFile(id, file);
    setAssetIds((prev) => ({ ...prev, [role]: id }));
    setMedia((prev) => ({
      ...prev,
      [fileKey]: file,
      [urlKey]: URL.createObjectURL(file),
    }));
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

    const assets: DashboardAssetRef[] = [];
    if (media.videoFile && assetIds.video) {
      assets.push({
        role: "video",
        assetId: assetIds.video,
        name: media.videoFile.name,
        type: media.videoFile.type || "video/mp4",
        size: media.videoFile.size,
      });
    }
    if (media.coverFile && assetIds.cover) {
      assets.push({
        role: "cover",
        assetId: assetIds.cover,
        name: media.coverFile.name,
        type: media.coverFile.type || "image/jpeg",
        size: media.coverFile.size,
      });
    }
    if (media.horizontalCoverFile && assetIds.horizontalCover) {
      assets.push({
        role: "horizontalCover",
        assetId: assetIds.horizontalCover,
        name: media.horizontalCoverFile.name,
        type: media.horizontalCoverFile.type || "image/jpeg",
        size: media.horizontalCoverFile.size,
      });
    }

    const requestId = `ph-${crypto.randomUUID().slice(0, 12)}`;
    try {
      const normalized = validateShortVideoTask({
        requestId,
        mode,
        platforms: selectedPlatforms,
        data: { title, description, tags, publishTime, extra },
        assets,
      });

      setIsRunning(true);
      const payload: ExecuteFromDashboardPayload = {
        requestId,
        mode: normalized.mode,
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
    const fallbackAssets: DashboardAssetRef[] = [];
    if (media.videoFile && assetIds.video) {
      fallbackAssets.push({
        role: "video",
        assetId: assetIds.video,
        name: media.videoFile.name,
        type: media.videoFile.type || "video/mp4",
        size: media.videoFile.size,
      });
    }
    if (media.coverFile && assetIds.cover) {
      fallbackAssets.push({
        role: "cover",
        assetId: assetIds.cover,
        name: media.coverFile.name,
        type: media.coverFile.type || "image/jpeg",
        size: media.coverFile.size,
      });
    }
    if (media.horizontalCoverFile && assetIds.horizontalCover) {
      fallbackAssets.push({
        role: "horizontalCover",
        assetId: assetIds.horizontalCover,
        name: media.horizontalCoverFile.name,
        type: media.horizontalCoverFile.type || "image/jpeg",
        size: media.horizontalCoverFile.size,
      });
    }
    try {
      const res = await chrome.runtime.sendMessage({
        type: "RETRY_PLATFORM_TASK",
        requestId,
        platformId,
        fallback: {
          mode,
          data: { title, description, tags, publishTime, extra },
          assets: fallbackAssets,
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
        onOpenAiAgent={() => setShowAiModal(true)}
      />

      <AiAgentModal open={showAiModal} onClose={() => setShowAiModal(false)} />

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
            onVideoChange={(f) => void handleVideoChange(f)}
            onCoverChange={(role, f) => void handleCoverChange(role, f)}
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
            selectedCount={selectedPlatforms.length}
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
