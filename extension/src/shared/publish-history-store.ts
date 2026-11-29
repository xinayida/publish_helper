import { mergePublishHistoryRecord, normalizePublishHistory } from "@shared/publish-history";
import type { PublishHistoryRecord } from "@shared/types";

export const PUBLISH_HISTORY_STORAGE_KEY = "publish_helper_publish_history";
/** 历史记录条数上限：超出后淘汰最早的记录，避免写满 chrome.storage.local 配额 */
export const PUBLISH_HISTORY_MAX_RECORDS = 500;

async function loadPublishHistory(): Promise<PublishHistoryRecord[]> {
  const res = await chrome.storage.local.get(PUBLISH_HISTORY_STORAGE_KEY);
  return normalizePublishHistory(res?.[PUBLISH_HISTORY_STORAGE_KEY]);
}

/** 读取发布历史；存储不可用时返回空列表 */
export async function readPublishHistory(): Promise<PublishHistoryRecord[]> {
  try {
    return await loadPublishHistory();
  } catch {
    return [];
  }
}

/** 按 requestId 查找一条发布历史；不存在或存储不可用时返回 null */
export async function findPublishHistoryRecord(requestId: string): Promise<PublishHistoryRecord | null> {
  try {
    const records = await loadPublishHistory();
    return records.find((record) => record.requestId === requestId) ?? null;
  } catch {
    return null;
  }
}

// 写入串行化：任务完成与重新发布可能同时落库，避免读-改-写互相覆盖
let writeChain: Promise<unknown> = Promise.resolve();

/**
 * 把一次发布结果并入历史列表并返回最新列表。
 * 读取失败时会原样抛出而不是当作空列表，以免覆盖已有记录。
 */
export function upsertPublishHistoryRecord(record: PublishHistoryRecord): Promise<PublishHistoryRecord[]> {
  const run = writeChain.then(async () => {
    const next = mergePublishHistoryRecord(await loadPublishHistory(), record, {
      maxRecords: PUBLISH_HISTORY_MAX_RECORDS,
    });
    await chrome.storage.local.set({ [PUBLISH_HISTORY_STORAGE_KEY]: next });
    return next;
  });
  writeChain = run.catch(() => {});
  return run;
}
