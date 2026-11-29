import type { PublishHistoryRecord } from "./types.js";

export function normalizePublishHistory(raw: unknown): PublishHistoryRecord[];

export function mergePublishHistoryRecord(
  records: readonly PublishHistoryRecord[],
  record: PublishHistoryRecord,
  options?: { maxRecords?: number },
): PublishHistoryRecord[];
