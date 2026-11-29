import type {
  PlatformId,
  PlatformResultStatus,
  TaskContentData,
  TaskMode,
  TaskStatus,
} from "@shared/types";

export type { PublishHistoryRecord } from "@shared/types";

export type AuthCheckState = "checking" | "logged_in" | "logged_out" | "error";

export interface PlatformAuthStatus {
  platformId: PlatformId;
  state: AuthCheckState;
  accountName?: string;
  accountId?: string;
  avatarUrl?: string;
  checkedAt: number;
  source?: "api" | "cookie" | "probe";
  error?: string;
}

export interface BridgeConnectionState {
  connected: boolean;
  lastConnectedAt?: number;
  error?: string;
}

export interface DashboardAssetRef {
  role: "video" | "cover" | "horizontalCover";
  assetId: string;
  name: string;
  type: string;
  size: number;
  /** 本地文件绝对路径（仅 CLI 任务携带；工作台手动选择的文件，浏览器不暴露路径） */
  path?: string;
}

export interface PlatformTaskProgress {
  platformId: PlatformId;
  status: PlatformResultStatus;
  message?: string;
  tabId?: number;
  publicUrl?: string;
  updatedAt: number;
}

export interface TaskRecord {
  requestId: string;
  mode: TaskMode;
  /** 是否顺序执行：逐个平台依次执行，任一平台失败即终止后续 */
  sequential: boolean;
  status: TaskStatus;
  platforms: PlatformId[];
  createdAt: number;
  updatedAt: number;
  results: Record<string, PlatformTaskProgress>;
  error?: string;
}

export interface ExecuteFromDashboardPayload {
  requestId: string;
  mode: TaskMode;
  sequential: boolean;
  platforms: PlatformId[];
  data: TaskContentData;
  assets: DashboardAssetRef[];
}
