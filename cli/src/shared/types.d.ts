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
