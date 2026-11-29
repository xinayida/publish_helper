import type { PlatformId, PlatformResultStatus } from "./types.js";

export type PlatformScheduleOutcome = "completed" | "aborted";

export function runPlatformSchedule(
  platforms: readonly PlatformId[],
  runStep: (platformId: PlatformId, index: number) => Promise<unknown>,
  options: {
    /** true：逐个平台依次执行，任一平台失败即终止；false：所有平台同时执行 */
    sequential: boolean;
    /** 各平台的最新结果；runStep 须在返回前写入 */
    results: Readonly<Record<string, { status?: PlatformResultStatus }>>;
    /** 顺序执行中某平台失败、其后的平台因此被跳过时触发 */
    onAborted?: (failedPlatformId: PlatformId, skippedPlatformIds: PlatformId[]) => void;
  },
): Promise<PlatformScheduleOutcome>;
