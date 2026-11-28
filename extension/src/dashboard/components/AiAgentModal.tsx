import { useState } from "react";
import { Bot, Check, Copy, Sparkles, Terminal, X } from "lucide-react";

interface AiAgentModalProps {
  open: boolean;
  onClose: () => void;
}

const INSTALL_CMD =
  "publish-helper install-host && publish-helper doctor --wait 10";

const AI_PROMPT_SAMPLE =
  "请使用 publish-helper CLI 分析我提供的视频内容，自动生成适配各平台的标题、简介和标签并填入发布面板；发布平台和发布模式以当前插件工作台中的状态为准。";

export function AiAgentModal({ open, onClose }: AiAgentModalProps) {
  const [copiedKey, setCopiedKey] = useState<"cmd" | "prompt" | null>(null);

  if (!open) return null;

  const copyText = async (key: "cmd" | "prompt", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="让 AI 操作 Publish Helper"
    >
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <Terminal className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-sky-400 uppercase">
                LOCAL AGENT
              </p>
              <h2 className="text-base font-semibold text-white">
                让 AI 操作 Publish Helper
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white">
                1
              </span>
              <span className="text-sm font-medium text-slate-200">
                确认本地 CLI 与扩展桥接已就绪
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 font-mono text-xs text-slate-300">
              <code>{INSTALL_CMD}</code>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">
                插件勾选的平台与发布模式已自动同步，AI 可通过 CLI 实时读取
              </span>
              <button
                type="button"
                onClick={() => void copyText("cmd", INSTALL_CMD)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-orange-400/50 bg-orange-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-orange-400"
              >
                {copiedKey === "cmd" ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>已复制指令</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>复制连接指令</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white">
                2
              </span>
              <span className="text-sm font-medium text-slate-200">
                让 AI 自动生成文案并填写到各平台发布面板
              </span>
            </div>
            <div className="rounded-xl border border-orange-500/30 bg-gradient-to-br from-slate-900 to-slate-900/60 p-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-orange-400">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                  <p className="text-sm leading-relaxed text-slate-200">
                    “{AI_PROMPT_SAMPLE}”
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                      <Sparkles className="h-3 w-3 text-amber-400" aria-hidden="true" />
                      自动提取视频内容生成标题 / 描述 / 标签
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                      自动遵循当前勾选平台与发布模式
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void copyText("prompt", AI_PROMPT_SAMPLE)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
              >
                {copiedKey === "prompt" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>已复制 AI 提示词</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>复制 AI 提示词</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
