import { CheckSquare, Square } from "lucide-react";
import type { PlatformDefinition, PlatformId } from "@shared/types";
import type { PlatformAuthStatus } from "@/types";
import { PlatformCard } from "./PlatformCard";

interface PlatformGridProps {
  platforms: readonly PlatformDefinition[];
  authMap: Record<PlatformId, PlatformAuthStatus>;
  selectedPlatforms: PlatformId[];
  onToggleSelect: (platformId: PlatformId) => void;
  onSelectAllLoggedIn: () => void;
  onClearSelection: () => void;
  onRefreshSingle: (platformId: PlatformId) => void;
  onLoginClick: (platformId: PlatformId) => void;
}

export function PlatformGrid({
  platforms,
  authMap,
  selectedPlatforms,
  onToggleSelect,
  onSelectAllLoggedIn,
  onClearSelection,
  onRefreshSingle,
  onLoginClick,
}: PlatformGridProps) {
  const loggedInPlatforms = platforms.filter((p) => authMap[p.id]?.state === "logged_in");

  return (
    <section aria-labelledby="platforms-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="platforms-heading" className="text-base font-semibold text-slate-900">
            发布平台（平铺状态检测）
          </h2>
          <p className="text-xs text-slate-500">
            插件启动自动检测各平台当前浏览器会话；已登录平台可直接勾选发布，未登录平台置灰并可直接点击中间按钮登录。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectAllLoggedIn}
            disabled={loggedInPlatforms.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckSquare className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            <span>全选已登录 ({loggedInPlatforms.length})</span>
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            disabled={selectedPlatforms.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>清空勾选</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {platforms.map((platform) => (
          <PlatformCard
            key={platform.id}
            platform={platform}
            status={
              authMap[platform.id] ?? {
                platformId: platform.id,
                state: "checking",
                checkedAt: Date.now(),
              }
            }
            selected={selectedPlatforms.includes(platform.id)}
            onToggleSelect={onToggleSelect}
            onRefreshSingle={onRefreshSingle}
            onLoginClick={onLoginClick}
          />
        ))}
      </div>
    </section>
  );
}
