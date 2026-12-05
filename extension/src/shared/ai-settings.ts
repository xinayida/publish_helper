/** AI 接口设置：默认 DeepSeek，可改为其他兼容 OpenAI Chat Completions 的服务 */
export const AI_SETTINGS_STORAGE_KEY = "publish_helper_ai_settings";

export const DEFAULT_AI_BASE_URL = "https://api.deepseek.com";
/** DeepSeek 当前唯一支持图片输入的模型 */
export const DEFAULT_AI_MODEL = "deepseek-flash";

export interface AiSettings {
  /** 接口根地址（不带 /chat/completions） */
  baseUrl: string;
  model: string;
  /** 用户手动填写的 API Key，请求时以 Bearer 形式发送给 baseUrl 对应的接口 */
  apiKey: string;
}

export function normalizeAiSettings(raw: unknown): AiSettings {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof AiSettings, unknown>>;
  const baseUrl = typeof obj.baseUrl === "string" ? obj.baseUrl.trim() : "";
  const model = typeof obj.model === "string" ? obj.model.trim() : "";
  return {
    baseUrl: baseUrl || DEFAULT_AI_BASE_URL,
    model: model || DEFAULT_AI_MODEL,
    apiKey: typeof obj.apiKey === "string" ? obj.apiKey.trim() : "",
  };
}

export async function readAiSettings(): Promise<AiSettings> {
  try {
    const res = await chrome.storage.local.get(AI_SETTINGS_STORAGE_KEY);
    return normalizeAiSettings(res?.[AI_SETTINGS_STORAGE_KEY]);
  } catch {
    return normalizeAiSettings(null);
  }
}

/** 只写入本地扩展存储（chrome.storage.local），不走会同步到账号的 storage.sync */
export async function writeAiSettings(settings: AiSettings): Promise<void> {
  try {
    await chrome.storage.local.set({ [AI_SETTINGS_STORAGE_KEY]: normalizeAiSettings(settings) });
  } catch {
    // ignore storage quota / context errors
  }
}
