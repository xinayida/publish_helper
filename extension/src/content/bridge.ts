import type { AssetRole, PlatformId, TaskMode } from "@shared/types";
import type { PlatformAdapter } from "./adapters/base";
import { douyinAdapter } from "./adapters/douyin";
import { xiaohongshuAdapter } from "./adapters/xiaohongshu";
import { shipinhaoAdapter } from "./adapters/shipinhao";
import { kuaishouAdapter } from "./adapters/kuaishou";
import { bilibiliAdapter } from "./adapters/bilibili";
import { tiktokAdapter } from "./adapters/tiktok";
import { youtubeAdapter } from "./adapters/youtube";

const ADAPTERS: Record<PlatformId, PlatformAdapter> = {
  douyin: douyinAdapter,
  xiaohongshu: xiaohongshuAdapter,
  shipinhao: shipinhaoAdapter,
  kuaishou: kuaishouAdapter,
  bilibili: bilibiliAdapter,
  tiktok: tiktokAdapter,
  youtube: youtubeAdapter,
};

interface PendingAssetBuffer {
  role: AssetRole;
  name: string;
  mimeType: string;
  chunks: Uint8Array[];
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const globalFlag = "__publishHelperBridgeRegistered";
if (!(globalThis as Record<string, unknown>)[globalFlag]) {
  (globalThis as Record<string, unknown>)[globalFlag] = true;

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "publish-helper-channel") return;

    const buffers = new Map<string, PendingAssetBuffer>();
    const resolvedAssets = new Map<AssetRole, File>();

    port.onMessage.addListener((msg) => {
      if (msg?.type === "ASSET_START") {
        buffers.set(msg.assetKey, {
          role: msg.role,
          name: msg.name,
          mimeType: msg.mimeType || "application/octet-stream",
          chunks: [],
        });
        return;
      }

      if (msg?.type === "ASSET_CHUNK") {
        const buf = buffers.get(msg.assetKey);
        if (buf && typeof msg.base64 === "string") {
          buf.chunks.push(base64ToUint8Array(msg.base64));
        }
        return;
      }

      if (msg?.type === "ASSET_END") {
        const buf = buffers.get(msg.assetKey);
        if (buf) {
          const blobParts = buf.chunks.map((c) => c.buffer as ArrayBuffer);
          const file = new File(blobParts, buf.name, { type: buf.mimeType });
          resolvedAssets.set(buf.role, file);
          buffers.delete(msg.assetKey);
        }
        return;
      }

      if (msg?.type === "EXECUTE") {
        const { requestId, platformId, mode, data } = msg.payload as {
          requestId: string;
          platformId: PlatformId;
          mode: TaskMode;
          data: {
            title: string;
            description: string;
            tags: string[];
            publishTime: string;
            extra: Record<string, Record<string, unknown>>;
          };
        };

        const adapter = ADAPTERS[platformId];
        if (!adapter) {
          port.postMessage({ type: "ERROR", message: `未实现的平台适配器: ${platformId}` });
          return;
        }

        void adapter({
          requestId,
          platformId,
          mode,
          data,
          assets: resolvedAssets,
          report: (status, message) => {
            try {
              port.postMessage({ type: "PROGRESS", status, message });
            } catch {
              // ignore closed port
            }
          },
        })
          .then((result) => {
            port.postMessage({ type: "RESULT", ...result });
          })
          .catch((err) => {
            port.postMessage({
              type: "ERROR",
              message: err instanceof Error ? err.message : String(err),
            });
          });
      }
    });
  });
}
