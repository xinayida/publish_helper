import type { AssetRole, PlatformResultStatus, TaskMode, TaskStatus } from "./types.js";

export const PROTOCOL_VERSION: 1;
export const NATIVE_HOST_NAME: string;
export const MAX_NATIVE_MESSAGE_BYTES: number;
export const BRIDGE_ACTIONS: readonly string[];
export const TASK_MODES: readonly TaskMode[];
export const ASSET_ROLES: readonly AssetRole[];
export const TASK_STATUSES: readonly TaskStatus[];
export const PLATFORM_RESULT_STATUSES: readonly PlatformResultStatus[];
export const EXIT_CODES: {
  readonly OK: 0;
  readonly INPUT: 2;
  readonly CONFIRMATION_REQUIRED: 10;
  readonly AUTH: 20;
  readonly BRIDGE: 30;
  readonly EXECUTION: 40;
};

export function createBridgeRequest(input: {
  id: string;
  action: string;
  payload?: Record<string, unknown>;
  bridgeTarget?: Record<string, unknown>;
}): Record<string, unknown>;

export function createBridgeResponse(input: {
  id: string | null;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; message: string; details?: unknown };
}): Record<string, unknown>;
