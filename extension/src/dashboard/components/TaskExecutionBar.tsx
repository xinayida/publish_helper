import { useId } from "react";
import { Send, FileCheck2, Loader2, ExternalLink, StopCircle, RotateCcw } from "lucide-react";
import { getPlatformById } from "@shared/platforms";
import type { PlatformId, TaskMode } from "@shared/types";
import type { TaskRecord } from "@/types";
import { PLATFORM_STATUS_BADGE } from "../status-labels";

interface TaskExecutionBarProps {
  mode: TaskMode;
  onModeChange: (mode: TaskMode) => void;
  /** 顺序执行：逐个平台依次执行，任一平台失败即终止后续发布 */
  sequential: boolean;
  onSequentialChange: (sequential: boolean) => void;
  selectedCount: number;
  /** 当前勾选的平台：尚未开始（等待中）的平台被取消勾选后，不再出现在状态列表中 */
  selectedPlatforms: PlatformId[];
  validationError: string | null;
  isRunning: boolean;
  retryingPlatform?: PlatformId | null;
  currentTask: TaskRecord | null;
  onCancelTask: (requestId: string) => void;
  onFocusTab: (tabId: number) => void;
  onRetryPlatform: (requestId: string, platformId: PlatformId) => void;
}

export function TaskExecutionBar({
  mode,
  onModeChange,
  sequential,
  onSequentialChange,
  selectedCount,
  selectedPlatforms,
  validationError,
  isRunning,
  retryingPlatform,
  currentTask,
  onCancelTask,
  onFocusTab,
  onRetryPlatform,
}: TaskExecutionBarProps) {
  const sequentialId = useId();
  const sequentialHintId = useId();

  return (
    <section aria-labelledby="execution-heading" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend id="execution-heading" className="sr-only">
              发布执行模式
            </legend>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50/70">
              <input
                type="radio"
                name="task-mode"
                value="fill"
                checked={mode === "fill"}
                onChange={() => onModeChange("fill")}
                className="accent-indigo-600"
              />
              <span>仅上传并填入（推荐，停在发布页人工确认）</span>
            </label>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 has-[:checked]:border-rose-600 has-[:checked]:bg-rose-50/60">
              <input
                type="radio"
                name="task-mode"
                value="publish"
                checked={mode === "publish"}
                onChange={() => onModeChange("publish")}
                className="accent-rose-600"
              />
              <span>自动提交发布（填入后尝试触发发布）</span>
            </label>
            <label
              htmlFor={sequentialId}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50/70 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
            >
              <input
                id={sequentialId}
                type="checkbox"
                checked={sequential}
                onChange={(e) => onSequentialChange(e.target.checked)}
                disabled={isRunning}
                aria-describedby={sequentialHintId}
                className="accent-indigo-600"
              />
              <span>顺序执行</span>
            </label>
          </fieldset>
          <p id={sequentialHintId} className="text-xs text-slate-500">
            按勾选顺序逐个平台依次执行，任一平台发布失败即终止后续发布；取消勾选则所有平台同时执行。
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isRunning && currentTask && (
            <button
              type="button"
              onClick={() => onCancelTask(currentTask.requestId)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100"
            >
              <StopCircle className="h-4 w-4" aria-hidden="true" />
              <span>中止任务</span>
            </button>
          )}
          <button
            type="submit"
            disabled={isRunning}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              mode === "publish"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>正在分发到 {selectedCount} 个平台...</span>
              </>
            ) : mode === "publish" ? (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>一键发布到 {selectedCount} 个平台</span>
              </>
            ) : (
              <>
                <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                <span>一键填入 {selectedCount} 个平台</span>
              </>
            )}
          </button>
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          tabIndex={-1}
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"
        >
          {validationError}
        </div>
      )}

      {currentTask && (
        <div aria-live="polite" className="space-y-2 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>任务编号：{currentTask.requestId}</span>
            <span>整体状态：{currentTask.status}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {currentTask.platforms.map((pid) => {
              const prog = currentTask.results[pid];
              const platform = getPlatformById(pid);
              if (!prog || !platform) return null;
              const isRetryingThis = retryingPlatform === pid;
              // 尚未开始（等待中）的平台跟随勾选状态：取消勾选即从状态列表隐藏，重新勾选即恢复；
              // 已开始或已结束的平台不受勾选影响。重新发布中的平台视同已开始，避免点击「重新发布」后卡片先消失再出现。
              if (prog.status === "pending" && !isRetryingThis && !selectedPlatforms.includes(pid)) {
                return null;
              }
              const badge = PLATFORM_STATUS_BADGE[prog.status] || PLATFORM_STATUS_BADGE.pending;
              const canRetry = prog.status === "failed" || prog.status === "cancelled";
              return (
                <div
                  key={pid}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{platform.name}</p>
                    <p className="truncate text-slate-500" title={prog.message || ""}>
                      {prog.message || "处理中"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}>
                      {badge.text}
                    </span>
                    {canRetry && (
                      <button
                        type="button"
                        disabled={isRunning || isRetryingThis}
                        onClick={() => onRetryPlatform(currentTask.requestId, pid)}
                        title={`重新发布到 ${platform.name}`}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isRetryingThis ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>重新发布</span>
                      </button>
                    )}
                    {prog.tabId !== undefined && (
                      <button
                        type="button"
                        onClick={() => onFocusTab(prog.tabId!)}
                        title={`切换到 ${platform.name} 页面`}
                        aria-label={`切换到 ${platform.name} 页面`}
                        className="rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
