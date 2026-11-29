import { useId, useRef } from "react";
import { History as HistoryIcon, SquarePen, X } from "lucide-react";
import { getPlatformById } from "@shared/platforms";
import type { AssetRole, TaskMode } from "@shared/types";
import type { PublishHistoryRecord } from "@shared/types";
import { PLATFORM_STATUS_BADGE, TASK_STATUS_BADGE } from "../status-labels";

const ASSET_ROLE_LABEL: Record<AssetRole, string> = {
  video: "视频",
  cover: "封面",
  horizontalCover: "横版封面",
};

const MODE_LABEL: Record<TaskMode, string> = {
  fill: "仅填入",
  publish: "自动发布",
};

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

interface PublishHistoryModalProps {
  /** <dialog> 的 id，供触发按钮的 commandfor 引用 */
  id: string;
  /** 发布历史，按新到旧排列 */
  records: PublishHistoryRecord[];
  onReopen: (record: PublishHistoryRecord) => void;
}

/**
 * 发布历史弹窗。打开与关闭交给浏览器原生处理，不经过 React 状态：
 * 触发按钮用 command="show-modal" 打开；Esc 与点击遮罩由浏览器关闭（closedby="any"），关闭按钮调用 dialog.close()。
 * 关闭后焦点都会原生还给触发按钮。
 */
export function PublishHistoryModal({ id, records, onReopen }: PublishHistoryModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // m-auto 不可省略：Tailwind preflight 会把 <dialog> 默认的 margin:auto 重置掉，弹窗会贴到视口左上角
  return (
    <dialog
      ref={dialogRef}
      id={id}
      closedby="any"
      aria-labelledby={titleId}
      className="m-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="flex max-h-[calc(100dvh-3rem)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
              <HistoryIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base font-semibold text-slate-900">
                发布历史记录
              </h1>
              <p className="text-xs text-slate-500">
                任务结束后自动保存文字内容与素材路径（不复制视频和封面），可重新打开编辑后再次发布
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭历史记录"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-6 py-4">
          {records.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 px-6 py-14 text-center">
              <HistoryIcon className="h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-700">暂无发布历史记录</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                发布任务结束后（无论全部成功、部分成功、失败还是已取消）会自动保存到这里，可随时重新打开编辑并再次发布。
              </p>
            </div>
          ) : (
            <ol className="space-y-3">
              {records.map((record) => (
                <HistoryRecordItem
                  key={record.requestId}
                  record={record}
                  onReopen={(item) => {
                    dialogRef.current?.close();
                    onReopen(item);
                  }}
                />
              ))}
            </ol>
          )}
        </div>
      </div>
    </dialog>
  );
}

function HistoryRecordItem({
  record,
  onReopen,
}: {
  record: PublishHistoryRecord;
  onReopen: (record: PublishHistoryRecord) => void;
}) {
  const title = record.data.title || "（无标题）";

  return (
    <li className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="break-words text-sm font-semibold text-slate-900">{title}</h2>
          {record.data.description ? (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
              {record.data.description}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => onReopen(record)}
          aria-label={`重新打开 ${title}`}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700"
        >
          <SquarePen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重新打开</span>
        </button>
      </div>

      <dl className="mt-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <dt className="sr-only">发布时间与结果</dt>
          <dd className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <time dateTime={new Date(record.createdAt).toISOString()} className="text-slate-500">
              {dateTimeFormatter.format(record.createdAt)}
            </time>
            <span className={`rounded-full px-2 py-0.5 font-medium ${TASK_STATUS_BADGE[record.status].cls}`}>
              {TASK_STATUS_BADGE[record.status].text}
            </span>
            <span className="text-slate-500">
              {MODE_LABEL[record.mode]} · {record.sequential ? "顺序执行" : "并行执行"} · 来源：
              {record.source === "cli" ? "本地 CLI" : "工作台"}
            </span>
          </dd>
        </div>

        <div className="flex flex-wrap items-start gap-2">
          <dt className="py-0.5 text-slate-500">平台结果</dt>
          <dd className="flex flex-wrap gap-1.5">
            {record.platforms.map((platformId) => {
              const platform = getPlatformById(platformId);
              const badge = PLATFORM_STATUS_BADGE[record.results[platformId]?.status ?? "pending"];
              return (
                <span
                  key={platformId}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${badge.cls}`}
                >
                  {platform?.name ?? platformId} · {badge.text}
                </span>
              );
            })}
          </dd>
        </div>

        {record.data.tags.length > 0 ? (
          <div className="flex flex-wrap items-start gap-2">
            <dt className="py-0.5 text-slate-500">标签</dt>
            <dd className="flex flex-wrap gap-1.5">
              {record.data.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700"
                >
                  #{tag}
                </span>
              ))}
            </dd>
          </div>
        ) : null}

        {record.assets.length > 0 ? (
          <div className="flex flex-wrap items-start gap-2">
            <dt className="py-0.5 text-slate-500">素材路径</dt>
            <dd className="min-w-0 flex-1 basis-64 space-y-0.5">
              {record.assets.map((asset, index) => (
                <p key={`${asset.role}-${index}`} className="break-all font-mono text-slate-600">
                  <span className="font-sans text-slate-500">{ASSET_ROLE_LABEL[asset.role]}：</span>
                  {asset.path || asset.name}
                </p>
              ))}
            </dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}
