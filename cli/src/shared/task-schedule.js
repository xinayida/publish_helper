// 多平台发布步骤调度（纯逻辑，由扩展后台调用）
// 顺序执行：按 platforms 顺序逐个执行；某一步结果为 failed 时立即终止，其后的平台不再执行
// 并行执行：所有平台同时执行，互不影响

/**
 * @param {string[]} platforms 待执行的平台，数组顺序即顺序执行时的执行顺序
 * @param {(platformId: string, index: number) => Promise<unknown>} runStep 执行单个平台，返回前须把结果写入 results
 * @param {{ sequential: boolean, results: Record<string, { status?: string }>, onAborted?: (failedPlatformId: string, skippedPlatformIds: string[]) => void }} options
 * @returns {Promise<"completed" | "aborted">}
 */
export async function runPlatformSchedule(platforms, runStep, { sequential, results, onAborted }) {
  if (!sequential) {
    await Promise.all(platforms.map((platformId, index) => runStep(platformId, index)));
    return "completed";
  }

  for (let index = 0; index < platforms.length; index += 1) {
    const platformId = platforms[index];
    await runStep(platformId, index);
    if (results[platformId]?.status !== "failed") continue;

    const skipped = platforms.slice(index + 1);
    if (skipped.length > 0) onAborted?.(platformId, skipped);
    return "aborted";
  }
  return "completed";
}
