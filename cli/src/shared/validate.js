// 短视频发布任务校验与规范化（扩展前端与 CLI 共用）
import { ASSET_ROLES, TASK_MODES } from "./protocol.js";
import { PLATFORM_IDS, PLATFORM_MAP } from "./platforms.js";

const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const SHIPINHAO_TITLE_RE = /^[\p{L}\p{N} ]+$/u;
const SHIPINHAO_TITLE_MAX = 16;

export class ValidationError extends Error {
  constructor(message, details = undefined) {
    super(message);
    this.name = "ValidationError";
    this.details = details;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isValidScheduleTime(value, now = Date.now(), { minHours = 1, maxDays = 14 } = {}) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(value)) {
    return false;
  }
  const isoMinute = value.replace(" ", "T");
  const stamp = Date.parse(`${isoMinute}:00+08:00`);
  if (!Number.isFinite(stamp)) return false;
  const normalized = new Date(stamp + 8 * 3600_000).toISOString().slice(0, 16);
  return (
    normalized === isoMinute &&
    stamp >= now + minHours * 3600_000 &&
    stamp <= now + maxDays * 86400_000
  );
}

export function validateShipinhaoTitle(title) {
  if (!title) return null;
  if (typeof title !== "string") {
    return "视频号短标题必须是字符串";
  }
  if (title.length > SHIPINHAO_TITLE_MAX) {
    return `视频号短标题最多 ${SHIPINHAO_TITLE_MAX} 字（当前 ${title.length} 字）`;
  }
  if (!SHIPINHAO_TITLE_RE.test(title)) {
    return "视频号短标题仅允许文字、字母、数字和空格，不支持标点或 Emoji";
  }
  return null;
}

export function validateShortVideoTask(input, { now = Date.now(), requireAssets = true } = {}) {
  if (!isPlainObject(input)) {
    throw new ValidationError("任务输入必须是对象");
  }

  if (input.requestId !== undefined) {
    if (typeof input.requestId !== "string" || !REQUEST_ID_RE.test(input.requestId)) {
      throw new ValidationError("requestId 必须是 8 到 128 位安全标识符", { field: "requestId" });
    }
  }

  const mode = input.mode ?? "fill";
  if (!TASK_MODES.includes(mode)) {
    throw new ValidationError("mode 必须是 fill 或 publish", { field: "mode", allowed: TASK_MODES });
  }

  let sequential;
  if (input.sequential !== undefined) {
    if (typeof input.sequential !== "boolean") {
      throw new ValidationError("sequential 必须是布尔值", { field: "sequential" });
    }
    sequential = input.sequential;
  }

  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new ValidationError("请至少选择一个目标发布平台", { field: "platforms" });
  }

  const platforms = [];
  const seenPlatforms = new Set();
  for (const rawId of input.platforms) {
    if (typeof rawId !== "string" || !PLATFORM_MAP[rawId]) {
      throw new ValidationError(`不支持的平台标识: ${String(rawId)}`, {
        field: "platforms",
        allowed: PLATFORM_IDS,
      });
    }
    if (seenPlatforms.has(rawId)) {
      throw new ValidationError(`平台列表存在重复项: ${rawId}`, { field: "platforms" });
    }
    seenPlatforms.add(rawId);
    platforms.push(rawId);
  }

  const data = input.data ?? {};
  if (!isPlainObject(data)) {
    throw new ValidationError("data 必须是对象", { field: "data" });
  }

  const title = data.title ?? "";
  const description = data.description ?? data.content ?? "";
  if (typeof title !== "string") {
    throw new ValidationError("data.title 必须是字符串", { field: "data.title" });
  }
  if (typeof description !== "string") {
    throw new ValidationError("data.description 必须是字符串", { field: "data.description" });
  }

  const tags = data.tags ?? [];
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== "string")) {
    throw new ValidationError("data.tags 必须是字符串数组", { field: "data.tags" });
  }
  const normalizedTags = tags.map((t) => t.trim().replace(/^#/, "")).filter(Boolean);

  if (data.publishTime !== undefined && data.publishTime !== "") {
    if (!isValidScheduleTime(data.publishTime, now)) {
      throw new ValidationError(
        "定时发布时间请按北京时间填写 YYYY-MM-DD HH:mm，至少提前 1 小时且不超过 14 天",
        { field: "data.publishTime" },
      );
    }
  }

  const extra = data.extra ?? {};
  if (!isPlainObject(extra)) {
    throw new ValidationError("data.extra 必须是对象", { field: "data.extra" });
  }

  // 视频号专属短标题校验
  if (platforms.includes("shipinhao")) {
    const effectiveTitle = extra.shipinhao?.shortTitle || title;
    const shipinhaoErr = validateShipinhaoTitle(effectiveTitle);
    if (shipinhaoErr) {
      throw new ValidationError(shipinhaoErr, { platform: "shipinhao", field: "title" });
    }
  }

  // 小红书内容来源声明与拍摄日期校验
  if (platforms.includes("xiaohongshu") && extra.xiaohongshu) {
    const xhs = extra.xiaohongshu;
    if (!isPlainObject(xhs)) {
      throw new ValidationError("data.extra.xiaohongshu 必须是对象", { platform: "xiaohongshu" });
    }
    if (xhs.contentDeclaration === "内容来源声明 / 来源转载" && xhs.personalDeclaration === true) {
      throw new ValidationError("小红书「来源转载」与「原创声明」不能同时开启", {
        platform: "xiaohongshu",
      });
    }
    if (xhs.shootDate !== undefined && xhs.shootDate !== "") {
      const today = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(xhs.shootDate) || xhs.shootDate > today) {
        throw new ValidationError("小红书拍摄日期格式须为 YYYY-MM-DD 且不能晚于今天", {
          platform: "xiaohongshu",
          field: "shootDate",
        });
      }
    }
  }

  // B站转载来源与简介参数校验
  if (platforms.includes("bilibili") && extra.bilibili) {
    const bili = extra.bilibili;
    if (!isPlainObject(bili)) {
      throw new ValidationError("data.extra.bilibili 必须是对象", { platform: "bilibili" });
    }
    if (bili.copyright === "转载") {
      if (!bili.sourceUrl || typeof bili.sourceUrl !== "string" || !bili.sourceUrl.trim()) {
        throw new ValidationError("B站选择「转载」稿件类型时请填写转载来源链接", {
          platform: "bilibili",
          field: "sourceUrl",
        });
      }
    }
    if (bili.description !== undefined && typeof bili.description !== "string") {
      throw new ValidationError("data.extra.bilibili.description 必须是字符串", {
        platform: "bilibili",
        field: "description",
      });
    }
    if (bili.autoGenerateDesc !== undefined && typeof bili.autoGenerateDesc !== "boolean") {
      throw new ValidationError("data.extra.bilibili.autoGenerateDesc 必须是布尔值", {
        platform: "bilibili",
        field: "autoGenerateDesc",
      });
    }
  }

  // 素材校验
  const rawAssets = input.assets ?? [];
  if (!Array.isArray(rawAssets)) {
    throw new ValidationError("assets 必须是数组", { field: "assets" });
  }
  if (requireAssets) {
    const hasVideo = rawAssets.some((a) => (a?.role || "video") === "video");
    if (!hasVideo) {
      throw new ValidationError("短视频任务必须包含至少一个视频素材（role: video）", {
        field: "assets",
      });
    }
  }
  for (let i = 0; i < rawAssets.length; i += 1) {
    const asset = rawAssets[i];
    if (!isPlainObject(asset)) {
      throw new ValidationError(`assets[${i}] 必须是对象`);
    }
    const role = asset.role ?? "video";
    if (!ASSET_ROLES.includes(role)) {
      throw new ValidationError(`assets[${i}].role 不受支持: ${role}`, { allowed: ASSET_ROLES });
    }
  }

  return {
    requestId: input.requestId,
    mode,
    ...(sequential !== undefined && { sequential }),
    platforms,
    data: {
      title: title.trim(),
      description: description.trim(),
      tags: normalizedTags,
      publishTime: data.publishTime || "",
      extra,
    },
    assets: rawAssets,
  };
}
