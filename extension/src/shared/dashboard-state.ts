import { PLATFORMS } from "@shared/platforms";
import type { AssetRole, PlatformId, TaskContentData, TaskMode } from "@shared/types";

export const DASHBOARD_STATE_STORAGE_KEY = "publish_helper_dashboard_state";
export const DASHBOARD_PREFILL_STORAGE_KEY = "publish_helper_dashboard_prefill";

export interface DashboardPersistedState {
  selectedPlatforms: PlatformId[];
  mode: TaskMode;
  /** 顺序执行：逐个平台依次执行，任一平台失败即终止后续发布 */
  sequential: boolean;
  updatedAt: number;
}

export interface DashboardPrefillAssetRef {
  role: AssetRole;
  assetId: string;
  name: string;
  type: string;
  size: number;
  path?: string;
}

export interface DashboardPrefillState {
  selectedPlatforms: PlatformId[];
  mode: TaskMode;
  /** 仅较新的 CLI 预填数据携带；缺省时沿用工作台已保存的开关 */
  sequential?: boolean;
  data: {
    title?: string;
    description?: string;
    tags?: string[];
    publishTime?: string;
    extra?: Record<string, Record<string, unknown>>;
  };
  assets?: DashboardPrefillAssetRef[];
  updatedAt: number;
}

const VALID_PLATFORM_IDS = new Set<string>(PLATFORMS.map((p) => p.id));

export function normalizeDashboardState(raw: unknown): DashboardPersistedState {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<DashboardPersistedState>;
  const selectedPlatforms = Array.isArray(obj.selectedPlatforms)
    ? Array.from(
        new Set(
          obj.selectedPlatforms.filter(
            (id): id is PlatformId => typeof id === "string" && VALID_PLATFORM_IDS.has(id),
          ),
        ),
      )
    : [];
  const mode: TaskMode = obj.mode === "publish" ? "publish" : "fill";
  // 未保存过该开关（旧版本数据）时默认顺序执行
  const sequential = obj.sequential !== false;
  const updatedAt = typeof obj.updatedAt === "number" ? obj.updatedAt : 0;
  return { selectedPlatforms, mode, sequential, updatedAt };
}

export async function readDashboardState(): Promise<DashboardPersistedState> {
  try {
    const res = await chrome.storage.local.get(DASHBOARD_STATE_STORAGE_KEY);
    return normalizeDashboardState(res?.[DASHBOARD_STATE_STORAGE_KEY]);
  } catch {
    return { selectedPlatforms: [], mode: "fill", sequential: true, updatedAt: 0 };
  }
}

export async function writeDashboardState(
  state: Pick<DashboardPersistedState, "selectedPlatforms" | "mode" | "sequential">,
): Promise<void> {
  try {
    await chrome.storage.local.set({
      [DASHBOARD_STATE_STORAGE_KEY]: {
        selectedPlatforms: state.selectedPlatforms,
        mode: state.mode,
        sequential: state.sequential,
        updatedAt: Date.now(),
      },
    });
  } catch {
    // ignore storage quota / context errors
  }
}

export async function readDashboardPrefill(): Promise<DashboardPrefillState | null> {
  try {
    const res = await chrome.storage.local.get(DASHBOARD_PREFILL_STORAGE_KEY);
    const raw = res?.[DASHBOARD_PREFILL_STORAGE_KEY];
    if (!raw || typeof raw !== "object") return null;
    const base = normalizeDashboardState(raw);
    const obj = raw as Partial<DashboardPrefillState>;
    return {
      selectedPlatforms: base.selectedPlatforms,
      mode: base.mode,
      ...(typeof obj.sequential === "boolean" ? { sequential: obj.sequential } : {}),
      data: obj.data && typeof obj.data === "object" ? obj.data : {},
      assets: Array.isArray(obj.assets) ? obj.assets : undefined,
      updatedAt: base.updatedAt,
    };
  } catch {
    return null;
  }
}

export async function writeDashboardPrefill(
  prefill: Omit<DashboardPrefillState, "updatedAt">,
): Promise<DashboardPrefillState> {
  const next: DashboardPrefillState = {
    ...prefill,
    updatedAt: Date.now(),
  };
  try {
    await chrome.storage.local.set({
      [DASHBOARD_PREFILL_STORAGE_KEY]: next,
    });
  } catch {
    // ignore storage errors
  }
  return next;
}
