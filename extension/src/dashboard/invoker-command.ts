/**
 * Invoker Commands（Chrome 135+）：按钮通过 command / commandfor 直接打开 <dialog>，
 * 无需用 JavaScript 状态驱动 showModal()，也就不存在「关闭事件晚于再次打开」的竞态。
 * React 类型定义尚未收录这两个属性，这里按原生属性名透传。
 */
export function invokerCommand(
  command: "show-modal" | "close",
  dialogId: string,
): Record<string, string> {
  return { command, commandfor: dialogId };
}

/**
 * Invoker Commands 的渐进增强回退（Chrome 135 之前不支持）：特性检测到缺失时，用脚本打开同一个弹窗。
 * 支持的浏览器里浏览器已自行处理，这里的调用不会重复触发。
 */
export function openDialogFallback(dialogId: string): void {
  if ("commandForElement" in HTMLButtonElement.prototype) return;
  const dialog = document.getElementById(dialogId);
  if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
}
