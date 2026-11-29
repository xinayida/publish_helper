export type PlatformId =
  | "douyin"
  | "xiaohongshu"
  | "shipinhao"
  | "kuaishou"
  | "bilibili"
  | "tiktok"
  | "youtube";

export type TaskMode = "fill" | "publish";
export type AssetRole = "video" | "cover" | "horizontalCover";
export type TaskStatus = "pending" | "running" | "completed" | "partial" | "failed" | "cancelled";
export type PlatformResultStatus =
  | "pending"
  | "opening"
  | "uploading"
  | "filling"
  | "filled"
  | "publishing"
  | "published"
  | "needs_check"
  | "failed"
  | "cancelled";

export interface TaskContentData {
  title: string;
  description: string;
  tags: string[];
  publishTime: string;
  extra: Record<string, Record<string, unknown>>;
}

export interface PublishHistoryPlatformResult {
  status: PlatformResultStatus;
  message?: string;
  publicUrl?: string;
}

/**
 * 发布历史记录：保存文字内容、素材路径与各平台执行结果。
 * 视频与封面只记录路径并引用扩展已有的素材缓存，不复制文件。
 */
export interface PublishHistoryRecord {
  requestId: string;
  /** 任务来源：工作台手动提交 / 本地 CLI */
  source: "dashboard" | "cli";
  mode: TaskMode;
  /** 是否顺序执行：逐个平台依次执行，任一平台失败即终止后续 */
  sequential: boolean;
  platforms: PlatformId[];
  data: TaskContentData;
  assets: Array<{
    role: AssetRole;
    /** 扩展素材缓存中的引用，用于重新打开时恢复媒体 */
    assetId: string;
    name: string;
    type: string;
    size: number;
    /** 本地文件绝对路径。仅 CLI 任务携带：工作台手动选择的文件，浏览器不暴露路径 */
    path?: string;
  }>;
  status: TaskStatus;
  results: Partial<Record<PlatformId, PublishHistoryPlatformResult>>;
  createdAt: number;
  updatedAt: number;
}

export interface PlatformExtraField {
  key: string;
  label: string;
  type: "text" | "textarea" | "boolean" | "select" | "date";
  placeholder?: string;
  options?: string[];
  defaultValue?: string | boolean;
}

export interface PlatformDefinition {
  id: PlatformId;
  name: string;
  shortName: string;
  region: "cn" | "global";
  brandColor: string;
  accentColor: string;
  homeUrl: string;
  loginUrl: string;
  uploadUrl: string;
  cookieDomains: string[];
  authCookies: string[];
  limits: {
    titleMax: number;
    descriptionMax: number;
    maxTags: number;
    supportsSchedule: boolean;
    supportsHorizontalCover: boolean;
    noPunctuationInTitle?: boolean;
  };
  extraFields: PlatformExtraField[];
}
