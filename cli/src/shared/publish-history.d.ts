import type {
  PlatformId,
  PlatformResultStatus,
  PublishHistoryRecord,
  TaskMode,
  TaskStatus,
} from "./types.js";

export function normalizePublishHistory(raw: unknown): PublishHistoryRecord[];

export function mergePublishHistoryRecord(
  records: readonly PublishHistoryRecord[],
  record: PublishHistoryRecord,
  options?: { maxRecords?: number },
): PublishHistoryRecord[];

export interface HistoryTaskState {
  requestId: string;
  mode: TaskMode;
  sequential: boolean;
  status: TaskStatus;
  platforms: PlatformId[];
  createdAt: number;
  updatedAt: number;
  results: Record<
    PlatformId,
    {
      platformId: PlatformId;
      status: PlatformResultStatus;
      message?: string;
      publicUrl?: string;
      updatedAt: number;
    }
  >;
}

/** 把历史记录还原成任务状态（不含标签页等运行期字段），用于 Service Worker 回收后的重新发布 */
export function taskFromPublishHistory(record: PublishHistoryRecord): HistoryTaskState;
