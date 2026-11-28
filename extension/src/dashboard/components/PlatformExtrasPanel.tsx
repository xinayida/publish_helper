import { getPlatformById } from "@shared/platforms";
import type { PlatformId } from "@shared/types";

interface PlatformExtrasPanelProps {
  selectedPlatforms: PlatformId[];
  extra: Record<string, Record<string, unknown>>;
  onChangeExtra: (platformId: PlatformId, key: string, value: unknown) => void;
}

export function PlatformExtrasPanel({
  selectedPlatforms,
  extra,
  onChangeExtra,
}: PlatformExtrasPanelProps) {
  if (selectedPlatforms.length === 0) {
    return (
      <section aria-labelledby="extras-heading" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 id="extras-heading" className="text-base font-semibold text-slate-900">
          分平台专属参数
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          在上方勾选至少一个已登录平台后，这里会自动展开对应平台的专属配置项（合集、地点、原创声明、下载权限、分区、可见范围等）。
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="extras-heading" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="mb-4">
        <h2 id="extras-heading" className="text-base font-semibold text-slate-900">
          分平台专属参数（已选 {selectedPlatforms.length} 个平台）
        </h2>
        <p className="text-xs text-slate-500">
          自动针对当前勾选的平台展开精细控制项；留空字段将沿用平台发布页默认设置。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {selectedPlatforms.map((pid) => {
          const platform = getPlatformById(pid);
          if (!platform) return null;
          const values = extra[pid] || {};

          return (
            <fieldset
              key={pid}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <legend className="flex items-center gap-2 px-1.5 text-sm font-semibold text-slate-800">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: platform.brandColor }}
                  aria-hidden="true"
                />
                <span>{platform.name} 专属参数</span>
              </legend>

              {platform.extraFields.map((field) => {
                const inputId = `extra-${pid}-${field.key}`;
                const rawVal = values[field.key] ?? field.defaultValue;

                if (field.type === "boolean") {
                  return (
                    <label
                      key={field.key}
                      htmlFor={inputId}
                      className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs font-medium text-slate-700 ring-1 ring-slate-200/80"
                    >
                      <span>{field.label}</span>
                      <input
                        id={inputId}
                        type="checkbox"
                        checked={Boolean(rawVal)}
                        onChange={(e) => onChangeExtra(pid, field.key, e.target.checked)}
                        className="h-4 w-4 rounded accent-indigo-600"
                      />
                    </label>
                  );
                }

                if (field.type === "select") {
                  return (
                    <div key={field.key} className="space-y-1">
                      <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
                        {field.label}
                      </label>
                      <select
                        id={inputId}
                        value={typeof rawVal === "string" ? rawVal : ""}
                        onChange={(e) => onChangeExtra(pid, field.key, e.target.value)}
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800"
                      >
                        {(field.options || []).map((opt) => (
                          <option key={opt || "__empty"} value={opt}>
                            {opt || "（保持平台默认）"}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                if (field.type === "textarea") {
                  return (
                    <div key={field.key} className="space-y-1">
                      <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
                        {field.label}
                      </label>
                      <textarea
                        id={inputId}
                        rows={3}
                        value={typeof rawVal === "string" ? rawVal : ""}
                        placeholder={field.placeholder}
                        onChange={(e) => onChangeExtra(pid, field.key, e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400"
                      />
                    </div>
                  );
                }

                return (
                  <div key={field.key} className="space-y-1">
                    <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
                      {field.label}
                    </label>
                    <input
                      id={inputId}
                      type={field.type === "date" ? "date" : "text"}
                      value={typeof rawVal === "string" ? rawVal : ""}
                      placeholder={field.placeholder}
                      onChange={(e) => onChangeExtra(pid, field.key, e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400"
                    />
                  </div>
                );
              })}
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}
