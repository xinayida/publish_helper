import type { AssetRole, PlatformId, TaskMode } from "./types.js";

export class ValidationError extends Error {
  details?: unknown;
  constructor(message: string, details?: unknown);
}

export function isValidScheduleTime(
  value: string,
  now?: number,
  options?: { minHours?: number; maxDays?: number },
): boolean;

export function validateShipinhaoTitle(title: string): string | null;

export interface NormalizedShortVideoTask {
  requestId?: string;
  mode: TaskMode;
  /** 是否顺序执行；未显式传入时由扩展沿用工作台「顺序执行」开关 */
  sequential?: boolean;
  platforms: PlatformId[];
  data: {
    title: string;
    description: string;
    tags: string[];
    publishTime: string;
    extra: Record<string, Record<string, unknown>>;
  };
  assets: Array<{
    role?: AssetRole;
    name?: string;
    type?: string;
    size?: number;
    sha256?: string;
    blobUrl?: string;
    path?: string;
  }>;
}

export function validateShortVideoTask(
  input: unknown,
  options?: { now?: number; requireAssets?: boolean },
): NormalizedShortVideoTask;
