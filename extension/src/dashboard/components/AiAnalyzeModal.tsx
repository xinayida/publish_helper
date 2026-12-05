import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { AlertCircle, Bot, Eye, EyeOff, X } from "lucide-react";
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  normalizeAiSettings,
  readAiSettings,
  writeAiSettings,
  type AiSettings,
} from "@/shared/ai-settings";
import type { PlatformId } from "@shared/types";
import {
  buildContentConstraints,
  buildContentPrompt,
  ensureAiHostPermission,
  requestAiContent,
  resolveAiEndpoint,
  type AiGeneratedContent,
} from "../ai/ai-content";
import { MAX_FRAMES, extractVideoFrames } from "../ai/video-frames";

interface AiAnalyzeModalProps {
  /** <dialog> 的 id，供顶栏按钮的 commandfor 引用 */
  id: string;
  /** 工作台当前选择的视频；未选择时无法分析 */
  videoFile: File | null;
  /** 当前勾选的平台：用于约束生成内容的字数与标签数量 */
  selectedPlatforms: PlatformId[];
  /** 分析成功后把内容填入工作台表单 */
  onApply: (content: AiGeneratedContent) => void;
}

type Stage = "idle" | "preparing" | "extracting" | "requesting";

const INPUT_CLASS =
  "min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 user-invalid:border-rose-400";

interface SettingFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  /** 留空时显示的错误提示 */
  requiredMessage: string;
  hint: ReactNode;
  /** 输入框右侧的附加控件（如显示 / 隐藏 Key） */
  trailing?: ReactNode;
}

/**
 * 设置项字段。必填的错误态交给浏览器：未交互或未提交前不报错（:user-invalid），
 * 这里只把该状态同步给辅助技术（aria-invalid 与错误文案关联）。
 */
function SettingField({ id, label, requiredMessage, hint, trailing, onChange, onBlur, ...inputProps }: SettingFieldProps) {
  const [invalid, setInvalid] = useState(false);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div className="group">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label} <span className="text-rose-500" aria-hidden="true">*</span>
      </label>
      <div className="relative">
        <input
          {...inputProps}
          id={id}
          required
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${errorId} ${hintId}` : hintId}
          className={`${INPUT_CLASS}${trailing ? " pr-11" : ""}`}
          // onChange 只在用户输入时触发，此时字段已被交互过：输入即清除或更新错误态
          onChange={(e) => {
            onChange?.(e);
            setInvalid(!e.currentTarget.validity.valid);
          }}
          onBlur={(e) => {
            onBlur?.(e);
            setInvalid(e.currentTarget.matches(":user-invalid"));
          }}
          onInvalid={() => setInvalid(true)}
        />
        {trailing}
      </div>
      <p
        id={errorId}
        className="mt-1.5 hidden items-start gap-1.5 text-xs font-medium text-rose-700 group-has-[input:user-invalid]:flex"
      >
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{requiredMessage}</span>
      </p>
      <p id={hintId} className="mt-1.5 text-xs leading-relaxed text-slate-500">
        {hint}
      </p>
    </div>
  );
}

/**
 * AI 分析弹窗。打开与关闭交给浏览器原生处理（与发布历史弹窗一致）：
 * 顶栏按钮用 command="show-modal" 打开；Esc 与点击遮罩由浏览器关闭（closedby="any"），关闭按钮调用 dialog.close()。
 */
export function AiAnalyzeModal({ id, videoFile, selectedPlatforms, onApply }: AiAnalyzeModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [settings, setSettings] = useState<AiSettings>({
    baseUrl: DEFAULT_AI_BASE_URL,
    model: DEFAULT_AI_MODEL,
    apiKey: "",
  });
  const [showKey, setShowKey] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const titleId = useId();
  const settingsHeadingId = useId();
  const runHeadingId = useId();
  const baseUrlId = `${id}-base-url`;
  const modelId = `${id}-model`;
  const apiKeyId = `${id}-api-key`;

  useEffect(() => {
    let active = true;
    void readAiSettings().then((saved) => {
      if (active) setSettings(saved);
    });
    return () => {
      active = false;
    };
  }, []);

  /** 关闭弹窗即取消进行中的分析，并清掉本次的状态 */
  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage("idle");
    setProgress(null);
    setError(null);
  }, []);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (stage !== "idle" || !videoFile) return;

    const next = normalizeAiSettings(settings);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(null);
    setStage("preparing");
    try {
      const endpoint = resolveAiEndpoint(next.baseUrl);
      await writeAiSettings(next);
      controller.signal.throwIfAborted();
      // 申请网络权限必须发生在用户手势内，所以放在抽帧等耗时操作之前
      await ensureAiHostPermission(endpoint.origin);
      controller.signal.throwIfAborted();

      setStage("extracting");
      const frames = await extractVideoFrames(videoFile, {
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });

      setStage("requesting");
      const constraints = buildContentConstraints(selectedPlatforms);
      const content = await requestAiContent({
        settings: next,
        endpoint,
        constraints,
        frames,
        prompt: buildContentPrompt(constraints, { fileName: videoFile.name, frameCount: frames.length }),
        signal: controller.signal,
      });
      onApply(content);
      dialogRef.current?.close();
    } catch (err) {
      // 用户关闭弹窗导致的中止不算错误
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setStage("idle");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const running = stage !== "idle";
  const statusText =
    stage === "preparing"
      ? "正在准备分析…"
      : stage === "extracting"
        ? `正在抽取视频画面${progress ? `（${progress.done}/${progress.total}）` : ""}…`
        : stage === "requesting"
          ? "AI 正在分析画面并生成文案，请稍候…"
          : "";
  // 打开弹窗时聚焦第一处需要操作的位置：尚未填写 Key 时是 Key 输入框，否则是执行按钮
  const autofocusProps = (on: "key" | "submit") =>
    (settings.apiKey ? "submit" : "key") === on
      ? ({ autofocus: "" } as Record<string, string>)
      : undefined;

  // m-auto 不可省略：Tailwind preflight 会把 <dialog> 默认的 margin:auto 重置掉，弹窗会贴到视口左上角
  return (
    <dialog
      ref={dialogRef}
      id={id}
      closedby="any"
      aria-labelledby={titleId}
      onClose={handleClose}
      className="m-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="flex max-h-[calc(100dvh-3rem)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-400 text-white shadow-sm">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base font-semibold text-slate-900">
                让 AI 分析视频并填写发布内容
              </h1>
              <p className="text-xs text-slate-500">
                直接调用 AI 接口分析当前视频画面，自动填写标题、简介与话题标签（不含封面）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭 AI 分析"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form
          method="post"
          onSubmit={(e) => void handleSubmit(e)}
          aria-labelledby={titleId}
          className="min-h-0 space-y-6 overflow-y-auto px-6 py-5"
        >
          <section aria-labelledby={settingsHeadingId} className="space-y-4">
            <div>
              <h2 id={settingsHeadingId} className="text-sm font-semibold text-slate-900">
                AI 接口设置
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                默认使用 DeepSeek（在 platform.deepseek.com 申请 API Key）。修改接口地址与模型即可切换到其他兼容
                OpenAI Chat Completions 的服务，需支持图片输入与 JSON Output。
              </p>
            </div>

            <SettingField
              id={baseUrlId}
              name="ai-base-url"
              type="url"
              label="接口地址（Base URL）"
              requiredMessage="请填写接口地址"
              placeholder={DEFAULT_AI_BASE_URL}
              value={settings.baseUrl}
              onChange={(e) => setSettings((prev) => ({ ...prev, baseUrl: e.target.value }))}
              hint="填接口根地址，程序会自动拼接 /chat/completions。使用自定义地址时，浏览器会请求访问该地址的网络权限，请选择允许。"
            />

            <SettingField
              id={modelId}
              name="ai-model"
              type="text"
              label="模型"
              requiredMessage="请填写模型名称"
              placeholder={DEFAULT_AI_MODEL}
              value={settings.model}
              onChange={(e) => setSettings((prev) => ({ ...prev, model: e.target.value }))}
              hint="DeepSeek 默认使用 deepseek-flash（支持图片输入；deepseek-v4-pro 不支持图片输入）。"
            />

            <SettingField
              id={apiKeyId}
              name="ai-api-key"
              type={showKey ? "text" : "password"}
              label="API Key"
              requiredMessage="请填写 API Key"
              placeholder="sk-…"
              value={settings.apiKey}
              onChange={(e) => setSettings((prev) => ({ ...prev, apiKey: e.target.value }))}
              hint="需手动填写。仅保存在本机浏览器的扩展本地存储中（不会同步到账号），请求时只发送给上面配置的接口。"
              {...autofocusProps("key")}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-pressed={showKey}
                  aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-slate-400 transition-colors hover:text-slate-700"
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              }
            />
          </section>

          <section aria-labelledby={runHeadingId} className="space-y-4 border-t border-slate-100 pt-5">
            <div>
              <h2 id={runHeadingId} className="text-sm font-semibold text-slate-900">
                分析并填写
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                从当前视频按时间顺序均匀抽取最多 {MAX_FRAMES}{" "}
                帧画面发送给 AI；生成的标题、简介和话题标签会填入工作台表单，可继续编辑后再发布。关闭弹窗即取消分析。
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-xs text-slate-600">
                {videoFile ? (
                  <>
                    当前视频：<span className="font-medium text-slate-800">{videoFile.name}</span>
                  </>
                ) : (
                  <span className="text-amber-700">请先在工作台选择视频文件</span>
                )}
              </p>
              <button
                type="submit"
                disabled={running || !videoFile}
                {...autofocusProps("submit")}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {running ? (
                  <progress className="loading-spinner" aria-hidden="true" />
                ) : (
                  <Bot className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{running ? "分析中…" : "分析视频并填写"}</span>
              </button>
            </div>

            {running && (
              <p role="status" className="text-xs text-slate-500">
                {statusText}
              </p>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{error}</span>
              </div>
            )}
          </section>
        </form>
      </div>
    </dialog>
  );
}
