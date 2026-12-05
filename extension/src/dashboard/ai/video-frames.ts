/**
 * 在浏览器内从视频文件均匀抽取画面，转成 JPEG data URL 供多模态模型识别。
 * 不依赖第三方库：<video> 定位 + <canvas> 截帧。
 */

/** 每隔多少秒抽取 1 帧 */
export const FRAME_INTERVAL_SEC = 4;
export const MIN_FRAMES = 8;
export const MAX_FRAMES = 24;
/** 画面长边上限：兼顾字幕 / 屏幕文字的可读性与请求体积 */
export const FRAME_MAX_EDGE = 1024;
const JPEG_QUALITY = 0.8;
const METADATA_TIMEOUT_MS = 30_000;
const SEEK_TIMEOUT_MS = 20_000;

export interface ExtractFrameOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** 抽帧数量：按时长均匀采样，并限定在 [MIN_FRAMES, MAX_FRAMES] */
export function planFrameCount(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return MIN_FRAMES;
  return Math.min(MAX_FRAMES, Math.max(MIN_FRAMES, Math.ceil(durationSec / FRAME_INTERVAL_SEC)));
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason instanceof Error ? signal.reason : new DOMException("操作已取消", "AbortError");
}

interface WaitOptions {
  timeoutMs: number;
  timeoutMessage: string;
  describeDecodeError: () => string;
  signal?: AbortSignal;
}

function waitForEvent(target: EventTarget, okEvent: string, options: WaitOptions): Promise<void> {
  const { timeoutMs, timeoutMessage, describeDecodeError, signal } = options;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(okEvent, onOk);
      target.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    const fail = (err: unknown) => {
      cleanup();
      reject(err);
    };
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onError = () => fail(new Error(describeDecodeError()));
    const onAbort = () => fail(abortReason(signal!));
    if (signal?.aborted) {
      fail(abortReason(signal));
      return;
    }
    timer = setTimeout(() => fail(new Error(timeoutMessage)), timeoutMs);
    target.addEventListener(okEvent, onOk);
    target.addEventListener("error", onError);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function seekTo(
  video: HTMLVideoElement,
  time: number,
  describeDecodeError: () => string,
  signal?: AbortSignal,
  okEvent: "seeked" | "timeupdate" = "seeked",
): Promise<void> {
  // 先挂监听再定位，避免错过事件；seeked 触发时该时刻的画面已解码，可直接绘制
  const waiting = waitForEvent(video, okEvent, {
    timeoutMs: SEEK_TIMEOUT_MS,
    timeoutMessage: "读取视频画面超时，请重试",
    describeDecodeError,
    signal,
  });
  video.currentTime = time;
  await waiting;
}

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("视频画面读取失败，请重试"));
    reader.readAsDataURL(blob);
  });
}

/** 按时间顺序返回各帧的 JPEG data URL；signal 中止或读取失败时抛错 */
export async function extractVideoFrames(file: File, options: ExtractFrameOptions = {}): Promise<string[]> {
  const { signal, onProgress } = options;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const describeDecodeError = () =>
    `浏览器无法解码该视频画面${video.error?.message ? `（${video.error.message}）` : ""}，请尝试转换为 MP4（H.264）格式后重试`;

  try {
    signal?.throwIfAborted();
    const waitMetadata = (event: string) =>
      waitForEvent(video, event, {
        timeoutMs: METADATA_TIMEOUT_MS,
        timeoutMessage: "读取视频信息超时，请重试",
        describeDecodeError,
        signal,
      });

    video.src = url;
    await waitMetadata("loadedmetadata");

    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      // 部分录制生成的 WebM / MOV 头部不含时长：先定位到末尾，浏览器才会给出真实时长
      await seekTo(video, Number.MAX_SAFE_INTEGER, describeDecodeError, signal, "timeupdate");
      duration = video.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("无法读取视频时长，请尝试将视频转换为 MP4 后重试");
    }
    if (!video.videoWidth || !video.videoHeight) throw new Error(describeDecodeError());

    const count = planFrameCount(duration);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器不支持截取视频画面（canvas 2d 不可用）");
    const scale = Math.min(1, FRAME_MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const frames: string[] = [];
    for (let i = 0; i < count; i += 1) {
      signal?.throwIfAborted();
      // 取每等分的中点时刻，避开片头片尾的黑场与淡入淡出
      await seekTo(video, (duration * (i + 0.5)) / count, describeDecodeError, signal);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
      if (!blob) throw new Error("视频画面编码失败，请重试");
      frames.push(await blobToDataURL(blob));
      onProgress?.(i + 1, count);
    }
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
