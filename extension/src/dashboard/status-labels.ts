import type { PlatformResultStatus, TaskStatus } from "@shared/types";

export const PLATFORM_STATUS_BADGE: Record<PlatformResultStatus, { text: string; cls: string }> = {
  pending: { text: "等待中", cls: "bg-slate-100 text-slate-600" },
  opening: { text: "打开页面", cls: "bg-sky-100 text-sky-700" },
  uploading: { text: "上传视频", cls: "bg-indigo-100 text-indigo-700" },
  filling: { text: "填写信息", cls: "bg-indigo-100 text-indigo-700" },
  filled: { text: "已填入待确认", cls: "bg-emerald-100 text-emerald-700" },
  publishing: { text: "提交发布中", cls: "bg-amber-100 text-amber-700" },
  published: { text: "已发布", cls: "bg-emerald-100 text-emerald-700" },
  needs_check: { text: "请手动核对", cls: "bg-amber-100 text-amber-800" },
  failed: { text: "失败", cls: "bg-rose-100 text-rose-700" },
  cancelled: { text: "已取消", cls: "bg-slate-100 text-slate-500" },
};

export const TASK_STATUS_BADGE: Record<TaskStatus, { text: string; cls: string }> = {
  pending: { text: "等待中", cls: "bg-slate-100 text-slate-600" },
  running: { text: "进行中", cls: "bg-sky-100 text-sky-700" },
  completed: { text: "全部成功", cls: "bg-emerald-100 text-emerald-700" },
  partial: { text: "部分成功", cls: "bg-amber-100 text-amber-800" },
  failed: { text: "失败", cls: "bg-rose-100 text-rose-700" },
  cancelled: { text: "已取消", cls: "bg-slate-100 text-slate-500" },
};
