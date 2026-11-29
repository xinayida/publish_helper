# I2I 评审记录 — publish-history-sequential

## 第 1 轮 — 2026-11-29 14:41

VERDICT: ACCEPT

REASON: 经核实完整 diff、相关调用方（`cli/src/cli.js`、`cli/src/prepare.js`、`cli/src/asset-server.js`、`extension/src/background/index.ts`、`extension/src/background/native-bridge.ts`、`extension/src/background/task-runner.ts`、`extension/src/dashboard/App.tsx` 等）及 `npm test`（18 项 CLI 单测、`tsc --noEmit` 与扩展构建全部通过），提案声称的行为变化、数据结构、持久化与回退逻辑均与代码实现一致。`runPlatformSchedule` 准确实现了顺序执行与仅对 `failed` 终止后续平台并标记 `cancelled` 的语义；`publish-history-store.ts` 通过串行化写链避免并发覆盖，并在读取失败时抛出错误防止误覆历史；`App.tsx` 通过 `pinnedAssetIds` 保护了历史引用素材不被表单替换误删。唯一需注意的边界是 MV3 Service Worker 休眠重启后内存 `tasks` 丢失，此时触发单平台重试会按既有逻辑构造仅含该平台的 `TaskRecord`，进而覆盖同 `requestId` 历史记录中的其余平台结果，但这属于既有内存态任务管理的固有限制，不影响本次提案的整体质量与可合入性。

---

## 第 2 轮 — 2026-11-29 14:46

VERDICT: ACCEPT

REASON: 已核实第 2 轮修订涉及的代码（`cli/src/shared/publish-history.js`、`cli/src/shared/publish-history.d.ts`、`extension/src/shared/publish-history-store.ts`、`extension/src/background/task-runner.ts`、`cli/test/publish-history.test.js`）及调用链，并执行 `npm test`（19 项 CLI 单测、`tsc --noEmit` 与扩展构建均通过）。第 1 轮指出的 MV3 Service Worker 休眠回收后重试覆盖多平台历史记录的边界已得到正确修复：`retryPlatformInTask` 在内存 `tasks` 缺失时通过 `findPublishHistoryRecord` 查询历史并由 `taskFromPublishHistory` 还原完整的 `platforms`、`sequential`、`source`、`assetRefs` 与各平台 `results`，使 `finalizeTaskStatus` 按全部平台重新汇总整体状态、并保留其余平台结果与原有素材引用；同时素材解析按「本次运行已解析 → 表单当前素材 → 历史素材引用」优先级回退，避免了重启后无表单素材时直接报错。未发现新的阻断性问题，同意合入。

---
