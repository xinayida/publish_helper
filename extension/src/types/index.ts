import type { PlatformId, PlatformResultStatus, TaskMode, TaskStatus } from "@shared/types";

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
  platforms: PlatformId[];
  data: {
    title: string;
    description: string;
    tags: string[];
    publishTime: string;
    extra: Record<string, Record<string, unknown>>;
  };
  assets: DashboardAssetRef[];
}
