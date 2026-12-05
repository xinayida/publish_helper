import { PLATFORMS, getPlatformById } from "@shared/platforms";
import type { PlatformId } from "@shared/types";
import type { AiSettings } from "@/shared/ai-settings";

/**
 * 调用 OpenAI 兼容的 Chat Completions 接口，根据视频画面生成发布文案。
 * 请求体只使用 OpenAI 标准字段，默认的 DeepSeek 与自定义服务走同一条代码路径。
 */

/** AI 生成并填入工作台的发布内容（不含封面与分平台专属参数） */
export interface AiGeneratedContent {
  title: string;
  description: string;
  tags: string[];
}

export type AiErrorKind = "config" | "permission" | "network" | "timeout" | "http" | "response";

export class AiContentError extends Error {
  constructor(
    message: string,
    readonly kind: AiErrorKind,
  ) {
    super(message);
    this.name = "AiContentError";
  }
}

/** 请求总超时：模型可能开启推理模式，需留足时间 */
const REQUEST_TIMEOUT_MS = 5 * 60_000;
const ERROR_DETAIL_MAX = 300;

/** Chat Completions 响应中本功能用到的字段 */
interface ChatCompletionResponse {
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: unknown; refusal?: unknown };
  }>;
}

const HTTP_STATUS_HINTS: Record<number, string> = {
  400: "请求格式不被接口接受",
  401: "API Key 无效或未授权",
  402: "账户余额不足",
  403: "无权访问该模型或接口",
  404: "接口地址不存在，请检查 Base URL",
  413: "请求体过大",
  422: "请求参数无效",
  429: "请求过于频繁，请稍后重试",
};

function httpErrorHint(status: number): string {
  return HTTP_STATUS_HINTS[status] ?? (status >= 500 ? "AI 服务暂时不可用，请稍后重试" : "请求失败");
}

/** 生成文案需满足的目标平台限制 */
export interface ContentConstraints {
  platformNames: string[];
  titleMax: number;
  /** 标题仅允许文字、字母、数字和空格（微信视频号不允许标点） */
  titlePlain: boolean;
  descriptionMax: number;
  maxTags: number;
}

/** 未勾选平台时按全部平台取最严格限制，保证之后勾选任何平台都能通过校验 */
export function buildContentConstraints(platformIds: readonly PlatformId[]): ContentConstraints {
  const ids = platformIds.length > 0 ? platformIds : PLATFORMS.map((p) => p.id);
  const platforms = ids.map(getPlatformById).filter((p) => p !== null);
  return {
    platformNames: platforms.map((p) => p.name),
    titleMax: Math.min(...platforms.map((p) => p.limits.titleMax)),
    titlePlain: platforms.some((p) => p.limits.noPunctuationInTitle),
    descriptionMax: Math.min(...platforms.map((p) => p.limits.descriptionMax)),
    maxTags: Math.min(...platforms.map((p) => p.limits.maxTags)),
  };
}

/** 组装提示词：JSON Output 要求提示词中出现 json 字样并给出格式示例 */
export function buildContentPrompt(
  constraints: ContentConstraints,
  context: { fileName: string; frameCount: number },
): { system: string; user: string } {
  const { titleMax, titlePlain, descriptionMax, maxTags } = constraints;
  const titleRule = titlePlain
    ? `不超过 ${titleMax} 个字，只能包含文字、字母、数字和空格，不能出现任何标点符号或 Emoji`
    : `不超过 ${titleMax} 个字，不加书名号、井号，不换行`;

  return {
    system:
      "你是一名资深短视频内容编辑，负责根据视频画面为多平台短视频撰写标题、简介和话题标签。\n" +
      "只输出一个 json 对象，不要输出解释、前后缀或代码块标记。格式示例：\n" +
      '{"title": "标题", "description": "简介", "tags": ["标签1", "标签2", "标签3"]}',
    user:
      `以下 ${context.frameCount} 张图片是从同一条视频（文件名：${context.fileName}）中按时间先后均匀抽取的画面。\n` +
      "请先理解画面呈现的主题与关键信息（人物、场景、动作、字幕和屏幕上的文字等），再为这条视频生成发布文案。\n\n" +
      `目标平台：${constraints.platformNames.join("、")}\n` +
      "要求：\n" +
      `1. title：${titleRule}。\n` +
      `2. description：概括视频的看点与价值，80 到 200 个字，不超过 ${descriptionMax} 个字；不含话题标签，可换行分段。\n` +
      `3. tags：${Math.min(3, maxTags)} 到 ${maxTags} 个，每一项不带 # 号，单个标签不超过 10 个字，优先选择与内容强相关、适合目标平台的话题词。\n` +
      "4. 文案语言与视频画面的语言保持一致，无法判断时使用简体中文。\n" +
      "5. 只依据画面中可见的信息，不要编造画面里没有的内容。\n\n" +
      "只输出 json 对象。",
  };
}

/** 校验接口地址并解析出 Chat Completions 地址与对应的来源（用于申请网络权限） */
export function resolveAiEndpoint(baseUrl: string): { origin: string; completionsUrl: string } {
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    throw new AiContentError("接口地址格式不正确，请填写完整的 http / https 地址", "config");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AiContentError("接口地址仅支持 http / https", "config");
  }
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return {
    origin: url.origin,
    // 容错：直接粘贴完整接口地址时不重复拼接路径
    completionsUrl: /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`,
  };
}

/**
 * 扩展页跨域请求需要目标地址的 host 权限：默认的 DeepSeek 已在 manifest 中声明，
 * 自定义地址首次使用时向用户申请。必须在用户手势（点击）中调用，否则浏览器不会弹出授权。
 */
export async function ensureAiHostPermission(origin: string): Promise<void> {
  const origins = [`${origin}/*`];
  if (await chrome.permissions.contains({ origins })) return;
  const granted = await chrome.permissions.request({ origins });
  if (!granted) {
    throw new AiContentError("未获得访问该接口地址的网络权限，请允许授权后重试", "permission");
  }
}

function tryParseJsonObject(text: string): Record<string, unknown> | null {
  const unfenced = text.replace(/^\s*```[a-zA-Z]*\s*/, "").replace(/\s*```\s*$/, "");
  const candidates = [text];
  if (unfenced !== text) candidates.push(unfenced);
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // 尝试下一种写法
    }
  }
  return null;
}

/** 规范化模型输出：标题必填，标签去 #、去重、去空，并按平台上限截断数量 */
export function parseAiContent(raw: string, constraints: ContentConstraints): AiGeneratedContent {
  const parsed = tryParseJsonObject(raw);
  if (!parsed) throw new AiContentError("AI 返回的内容不是有效的 JSON，请重试", "response");

  const title = typeof parsed.title === "string" ? parsed.title.replace(/\s+/g, " ").trim() : "";
  if (!title) throw new AiContentError("AI 返回的结果缺少标题，请重试", "response");
  const description = typeof parsed.description === "string" ? parsed.description.trim() : "";

  const tags: string[] = [];
  if (Array.isArray(parsed.tags)) {
    for (const tag of parsed.tags) {
      if (typeof tag !== "string") continue;
      const cleaned = tag.replace(/^#+/, "").trim();
      if (!cleaned || tags.includes(cleaned)) continue;
      tags.push(cleaned);
      if (tags.length >= constraints.maxTags) break;
    }
  }
  return { title, description, tags };
}

/** 把请求阶段（含读取响应体）的异常归为：用户取消 / 超时 / 网络错误 */
function toRequestError(err: unknown, signal: AbortSignal | undefined, timeout: AbortSignal): unknown {
  if (signal?.aborted) return signal.reason instanceof Error ? signal.reason : err;
  if (timeout.aborted) return new AiContentError("AI 接口响应超时，请稍后重试", "timeout");
  return new AiContentError("无法连接到 AI 接口，请检查网络或接口地址", "network");
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return "";
    try {
      const err: unknown = JSON.parse(text)?.error;
      const message = typeof err === "string" ? err : (err as { message?: unknown } | null)?.message;
      if (typeof message === "string" && message.trim()) return message.trim();
    } catch {
      // 非 JSON 响应，直接展示原文
    }
    return text.length > ERROR_DETAIL_MAX ? `${text.slice(0, ERROR_DETAIL_MAX)}…` : text;
  } catch {
    return "";
  }
}

export async function requestAiContent(params: {
  settings: AiSettings;
  endpoint: { origin: string; completionsUrl: string };
  prompt: { system: string; user: string };
  /** 按时间顺序排列的 JPEG data URL */
  frames: string[];
  constraints: ContentConstraints;
  signal?: AbortSignal;
}): Promise<AiGeneratedContent> {
  const { settings, endpoint, prompt, frames, constraints, signal } = params;
  if (!settings.apiKey) throw new AiContentError("请先填写 API Key", "config");
  if (frames.length === 0) throw new AiContentError("未能从视频中抽取到画面", "response");

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetch(endpoint.completionsUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        messages: [
          { role: "system", content: prompt.system },
          {
            role: "user",
            content: [
              { type: "text", text: prompt.user },
              ...frames.map((url) => ({ type: "image_url", image_url: { url } })),
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
      signal: requestSignal,
    });
  } catch (err) {
    throw toRequestError(err, signal, timeout);
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new AiContentError(
      `AI 接口请求失败（HTTP ${response.status}）：${httpErrorHint(response.status)}${
        detail ? `。接口返回：${detail}` : ""
      }`,
      "http",
    );
  }

  let raw: string;
  try {
    raw = await response.text();
  } catch (err) {
    throw toRequestError(err, signal, timeout);
  }
  let data: ChatCompletionResponse;
  try {
    data = JSON.parse(raw) as ChatCompletionResponse;
  } catch {
    throw new AiContentError(
      "AI 接口返回了无法解析的响应，请确认该服务兼容 OpenAI Chat Completions",
      "response",
    );
  }
  const choice = data.choices?.[0];
  const finishReason = choice?.finish_reason;
  if (finishReason === "length") {
    throw new AiContentError("AI 输出被截断（超出接口的最大输出长度），请重试或更换模型", "response");
  }
  if (finishReason === "content_filter") {
    throw new AiContentError("AI 接口因内容安全策略拒绝了本次请求", "response");
  }
  if (typeof choice?.message?.refusal === "string" && choice.message.refusal.trim()) {
    throw new AiContentError(`AI 接口拒绝了本次请求：${choice.message.refusal.trim()}`, "response");
  }
  // JSON Output 下无法识别为 JSON 的内容会被接口替换为空格，表现为空白正文
  if (typeof choice?.message?.content !== "string" || !choice.message.content.trim()) {
    throw new AiContentError("AI 未返回有效内容，请重试", "response");
  }
  return parseAiContent(choice.message.content, constraints);
}
