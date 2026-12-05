import { RefreshCw, Terminal, CheckCircle2, AlertCircle, Bot, History } from "lucide-react";
import { invokerCommand, openDialogFallback } from "../invoker-command";
import type { BridgeConnectionState } from "@/types";

interface HeaderBarProps {
  bridgeState: BridgeConnectionState;
  isRefreshingAll: boolean;
  loggedInCount: number;
  selectedCount: number;
  totalPlatforms: number;
  onRefreshAll: () => void;
  onReconnectBridge: () => void;
  /** AI 分析弹窗的 id：按钮通过 commandfor 原生打开它 */
  aiDialogId: string;
  /** 发布历史弹窗的 id：按钮通过 commandfor 原生打开它 */
  historyDialogId: string;
}

export function HeaderBar({
  bridgeState,
  isRefreshingAll,
  loggedInCount,
  selectedCount,
  totalPlatforms,
  onRefreshAll,
  onReconnectBridge,
  aiDialogId,
  historyDialogId,
}: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Publish Helper · 短视频多平台工作台
            </h1>
            <p className="text-xs text-slate-500">
              免插件登录 · 无发布组合 · 已登录 {loggedInCount}/{totalPlatforms} 个平台 · 已勾选 {selectedCount} 个
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onReconnectBridge}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              bridgeState.connected
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
            title={bridgeState.error || "点击重连本地 CLI Native Host"}
          >
            <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
            {bridgeState.connected ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>CLI 桥接已连接</span>
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>CLI 桥接未连接（点击重试）</span>
              </>
            )}
          </button>

          <button
            type="button"
            {...invokerCommand("show-modal", aiDialogId)}
            onClick={() => openDialogFallback(aiDialogId)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3.5 py-2 text-sm font-medium text-orange-700 transition-colors hover:bg-orange-100"
          >
            <Bot className="h-4 w-4" aria-hidden="true" />
            <span>让 AI 操作</span>
          </button>

          <button
            type="button"
            {...invokerCommand("show-modal", historyDialogId)}
            onClick={() => openDialogFallback(historyDialogId)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>历史记录</span>
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={isRefreshingAll}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshingAll ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{isRefreshingAll ? "正在检测登录态..." : "全部刷新"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
