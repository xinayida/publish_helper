import { RefreshCw, LogIn, User, AlertTriangle } from "lucide-react";
import type { PlatformDefinition } from "@shared/types";
import type { PlatformAuthStatus } from "@/types";

interface PlatformCardProps {
  platform: PlatformDefinition;
  status: PlatformAuthStatus;
  selected: boolean;
  onToggleSelect: (platformId: PlatformDefinition["id"]) => void;
  onRefreshSingle: (platformId: PlatformDefinition["id"]) => void;
  onLoginClick: (platformId: PlatformDefinition["id"]) => void;
}

export function PlatformCard({
  platform,
  status,
  selected,
  onToggleSelect,
  onRefreshSingle,
  onLoginClick,
}: PlatformCardProps) {
  const isLoggedIn = status.state === "logged_in";
  const isChecking = status.state === "checking";
  const isError = status.state === "error";
  const checkboxId = `platform-check-${platform.id}`;

  return (
    <article
      className={`relative flex min-h-[168px] flex-col justify-between rounded-2xl border-2 p-4 transition-colors ${
        isLoggedIn
          ? selected
            ? "border-indigo-600 bg-indigo-50/40 shadow-sm"
            : "border-slate-200 bg-white hover:border-slate-300 shadow-xs"
          : "border-slate-200 bg-slate-100/90 text-slate-400"
      }`}
    >
      {/* 顶部栏：勾选框 + 平台标识 + 单个刷新按钮 */}
      <div className="flex items-start justify-between gap-2">
        <label
          htmlFor={checkboxId}
          className={`inline-flex min-h-[44px] items-center gap-2.5 select-none ${
            isLoggedIn ? "cursor-pointer" : "cursor-not-allowed"
          }`}
        >
          <input
            id={checkboxId}
            type="checkbox"
            checked={isLoggedIn && selected}
            disabled={!isLoggedIn}
            onChange={() => onToggleSelect(platform.id)}
            className="h-4.5 w-4.5 rounded border-slate-300 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          />
          <span
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${
              isLoggedIn ? "" : "grayscale opacity-50"
            }`}
            style={{ backgroundColor: platform.brandColor }}
            aria-hidden="true"
          >
            {platform.shortName.slice(0, 1)}
          </span>
          <span className="flex flex-col">
            <span
              className={`text-sm font-semibold ${
                isLoggedIn ? "text-slate-900" : "text-slate-500"
              }`}
            >
              {platform.name}
            </span>
            <span className="text-[11px] text-slate-400">
              {platform.region === "cn" ? "国内平台" : "海外平台"}
            </span>
          </span>
        </label>

        <button
          type="button"
          onClick={() => onRefreshSingle(platform.id)}
          disabled={isChecking}
          aria-label={`刷新 ${platform.name} 登录状态`}
          title={`刷新 ${platform.name} 登录状态`}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${isChecking ? "animate-spin text-indigo-600" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* 中间区域：已登录显示账号信息；未登录置灰并在中间显示登录按钮 */}
      <div className="my-2 flex flex-1 items-center justify-center">
        {isChecking ? (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" aria-hidden="true" />
            <span>正在检测登录状态...</span>
          </div>
        ) : isLoggedIn ? (
          <div className="flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5">
            {status.avatarUrl ? (
              <img
                src={status.avatarUrl}
                alt={status.accountName || platform.name}
                className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
                <User className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">
                {status.accountName || "已登录账号"}
              </p>
              <p className="truncate text-xs text-emerald-600">
                {status.accountId ? `ID: ${status.accountId}` : "登录状态有效，可勾选发布"}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            {isError && (
              <p className="inline-flex items-center gap-1 text-[11px] text-amber-600">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                <span>检测异常，可点击右上角重试</span>
              </p>
            )}
            <button
              type="button"
              onClick={() => onLoginClick(platform.id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-600"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>登录 {platform.shortName}</span>
            </button>
          </div>
        )}
      </div>

      {/* 底部状态标签 */}
      <div className="flex items-center justify-between text-[11px]">
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            isLoggedIn
              ? "text-emerald-700"
              : isChecking
                ? "text-indigo-600"
                : isError
                  ? "text-amber-700"
                  : "text-slate-500"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isLoggedIn
                ? "bg-emerald-500"
                : isChecking
                  ? "bg-indigo-500"
                  : isError
                    ? "bg-amber-500"
                    : "bg-slate-400"
            }`}
            aria-hidden="true"
          />
          {isLoggedIn ? "已登录 · 可勾选" : isChecking ? "检测中" : isError ? "检测异常" : "未登录 · 不可勾选"}
        </span>
        <span className="text-slate-400">标题 ≤{platform.limits.titleMax}字</span>
      </div>
    </article>
  );
}
