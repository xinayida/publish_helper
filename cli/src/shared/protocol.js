// 轻量本地 CLI 与 Chrome 扩展通信协议定义（v1）
// 控制面走 Native Messaging <-> 本机 Socket/Named Pipe NDJSON
// 视频与封面大文件走 127.0.0.1 临时一次性 Token HTTP 服务

export const PROTOCOL_VERSION = 1;
export const NATIVE_HOST_NAME = "com.publish_helper.cli";
export const MAX_NATIVE_MESSAGE_BYTES = 1024 * 1024 - 1;

export const BRIDGE_ACTIONS = Object.freeze([
  "ping",
  "platforms",
  "fill",
  "publish",
  "status",
  "cancel",
]);

export const TASK_MODES = Object.freeze(["fill", "publish"]);

export const ASSET_ROLES = Object.freeze([
  "video",
  "cover",
  "horizontalCover",
]);

export const TASK_STATUSES = Object.freeze([
  "pending",
  "running",
  "completed",
  "partial",
  "failed",
  "cancelled",
]);

export const PLATFORM_RESULT_STATUSES = Object.freeze([
  "pending",
  "opening",
  "uploading",
  "filling",
  "filled",
  "publishing",
  "published",
  "needs_check",
  "failed",
  "cancelled",
]);

export const EXIT_CODES = Object.freeze({
  OK: 0,
  INPUT: 2,
  CONFIRMATION_REQUIRED: 10,
  AUTH: 20,
  BRIDGE: 30,
  EXECUTION: 40,
});

export function createBridgeRequest({ id, action, payload = {}, bridgeTarget }) {
  const req = {
    protocolVersion: PROTOCOL_VERSION,
    kind: "request",
    id,
    action,
    payload,
  };
  if (bridgeTarget) req.bridgeTarget = bridgeTarget;
  return req;
}

export function createBridgeResponse({ id, ok, result, error }) {
  const res = {
    protocolVersion: PROTOCOL_VERSION,
    kind: "response",
    id: id ?? null,
    ok: Boolean(ok),
  };
  if (ok) res.result = result ?? {};
  else res.error = error ?? { code: "UNKNOWN_ERROR", message: "未知错误" };
  return res;
}
