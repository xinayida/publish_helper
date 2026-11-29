// 发布历史记录的纯逻辑：读取时规范化、写入时合并与限量
// chrome.storage 的读写见扩展侧 publish-history-store

import { PLATFORM_MAP } from "./platforms.js";
import { ASSET_ROLES, PLATFORM_RESULT_STATUSES, TASK_MODES, TASK_STATUSES } from "./protocol.js";

const ASSET_ROLE_SET = new Set(ASSET_ROLES);
const TASK_MODE_SET = new Set(TASK_MODES);
const TASK_STATUS_SET = new Set(TASK_STATUSES);
const PLATFORM_RESULT_STATUS_SET = new Set(PLATFORM_RESULT_STATUSES);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPlatformId(value) {
  return typeof value === "string" && Object.hasOwn(PLATFORM_MAP, value);
}

function asString(value) {
  return typeof value === "string" ? value : "";
}

function asTimestamp(value) {
  return Number.isFinite(value) ? value : 0;
}

function normalizeAssets(value) {
  if (!Array.isArray(value)) return [];
  const assets = [];
  for (const item of value) {
    if (!isPlainObject(item) || !ASSET_ROLE_SET.has(item.role)) continue;
    if (typeof item.assetId !== "string" || !item.assetId) continue;
    assets.push({
      role: item.role,
      assetId: item.assetId,
      name: asString(item.name) || item.role,
      type: asString(item.type) || "application/octet-stream",
      size: Number.isFinite(item.size) ? item.size : 0,
      ...(asString(item.path) ? { path: item.path } : {}),
    });
  }
  return assets;
}

function normalizeRecord(item) {
  if (!isPlainObject(item) || typeof item.requestId !== "string" || !item.requestId) return null;
  const data = isPlainObject(item.data) ? item.data : {};
  const results = {};
  if (isPlainObject(item.results)) {
    for (const [platformId, result] of Object.entries(item.results)) {
      if (!isPlatformId(platformId) || !isPlainObject(result)) continue;
      if (!PLATFORM_RESULT_STATUS_SET.has(result.status)) continue;
      results[platformId] = {
        status: result.status,
        ...(typeof result.message === "string" ? { message: result.message } : {}),
        ...(typeof result.publicUrl === "string" ? { publicUrl: result.publicUrl } : {}),
      };
    }
  }

  return {
    requestId: item.requestId,
    source: item.source === "cli" ? "cli" : "dashboard",
    mode: TASK_MODE_SET.has(item.mode) ? item.mode : "fill",
    sequential: item.sequential !== false,
    platforms: Array.isArray(item.platforms) ? Array.from(new Set(item.platforms.filter(isPlatformId))) : [],
    data: {
      title: asString(data.title),
      description: asString(data.description),
      tags: Array.isArray(data.tags) ? data.tags.filter((tag) => typeof tag === "string") : [],
      publishTime: asString(data.publishTime),
      extra: isPlainObject(data.extra) ? data.extra : {},
    },
    assets: normalizeAssets(item.assets),
    status: TASK_STATUS_SET.has(item.status) ? item.status : "failed",
    results,
    createdAt: asTimestamp(item.createdAt),
    updatedAt: asTimestamp(item.updatedAt),
  };
}

/** 规范化存储中的历史记录：丢弃结构不合法的条目，并按 requestId 去重（保留首次出现的） */
export function normalizePublishHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const records = [];
  const seen = new Set();
  for (const item of raw) {
    const record = normalizeRecord(item);
    if (!record || seen.has(record.requestId)) continue;
    seen.add(record.requestId);
    records.push(record);
  }
  return records;
}

/**
 * 把一次发布结果并入历史列表（records 按新到旧排列）。
 * 同 requestId 视为同一条记录（例如失败后重新发布）：原地更新并保留首次创建时间，以维持列表顺序。
 * 新记录插入到最前，超过 maxRecords 时淘汰最早的记录。
 */
export function mergePublishHistoryRecord(records, record, { maxRecords = Number.POSITIVE_INFINITY } = {}) {
  const index = records.findIndex((item) => item.requestId === record.requestId);
  if (index >= 0) {
    return records.map((item, i) => (i === index ? { ...record, createdAt: item.createdAt } : item));
  }
  const merged = [record, ...records];
  return merged.length > maxRecords ? merged.slice(0, maxRecords) : merged;
}

/**
 * 把历史记录还原成任务状态（不含标签页等运行期字段）。
 * MV3 Service Worker 空闲后会被回收，内存中的任务随之丢失；此时重新发布据此恢复完整的平台列表与各平台结果，
 * 使重试只更新对应平台，而不是用单平台任务覆盖整条记录。
 */
export function taskFromPublishHistory(record) {
  const results = {};
  for (const platformId of record.platforms) {
    const result = record.results[platformId];
    results[platformId] = {
      platformId,
      status: result?.status ?? "pending",
      ...(typeof result?.message === "string" ? { message: result.message } : {}),
      ...(typeof result?.publicUrl === "string" ? { publicUrl: result.publicUrl } : {}),
      updatedAt: record.updatedAt,
    };
  }
  return {
    requestId: record.requestId,
    mode: record.mode,
    sequential: record.sequential,
    status: record.status,
    platforms: record.platforms,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    results,
  };
}
