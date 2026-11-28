import type { AssetRole, PlatformId, PlatformResultStatus, TaskMode } from "@shared/types";

export interface AdapterContext {
  requestId: string;
  platformId: PlatformId;
  mode: TaskMode;
  data: {
    title: string;
    description: string;
    tags: string[];
    publishTime: string;
    extra: Record<string, Record<string, unknown>>;
  };
  assets: Map<AssetRole, File>;
  report: (status: PlatformResultStatus, message: string) => void;
}

export interface AdapterResult {
  status: PlatformResultStatus;
  message: string;
  publicUrl?: string;
}

export type PlatformAdapter = (ctx: AdapterContext) => Promise<AdapterResult>;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAnyShadowRoot(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  try {
    const chromeDom = (
      globalThis as unknown as {
        chrome?: { dom?: { openOrClosedShadowRoot?: (node: Element) => ShadowRoot | null } };
      }
    ).chrome?.dom;
    if (typeof chromeDom?.openOrClosedShadowRoot === "function") {
      return chromeDom.openOrClosedShadowRoot(el);
    }
  } catch {
    // ignore non-shadow elements
  }
  return null;
}

export function deepQuerySelectorAll<T extends Element = HTMLElement>(
  selectors: string | string[],
  root: Document | ShadowRoot | Element = document,
): T[] {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  const seen = new Set<T>();
  const out: T[] = [];

  const visit = (node: Document | ShadowRoot | Element) => {
    for (const sel of list) {
      for (const match of node.querySelectorAll<T>(sel)) {
        if (!seen.has(match)) {
          seen.add(match);
          out.push(match);
        }
      }
    }
    for (const el of node.querySelectorAll("*")) {
      const sr = getAnyShadowRoot(el);
      if (sr) visit(sr);
      if (el.tagName === "IFRAME") {
        try {
          const doc = (el as HTMLIFrameElement).contentDocument;
          if (doc) visit(doc);
        } catch {
          // ignore cross-origin iframe
        }
      }
    }
  };

  visit(root);
  return out;
}

export function deepQuerySelector<T extends Element = HTMLElement>(
  selectors: string | string[],
  root: Document | ShadowRoot | Element = document,
): T | null {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  for (const sel of list) {
    const direct = root.querySelector<T>(sel);
    if (direct) return direct;
  }

  for (const el of root.querySelectorAll("*")) {
    const sr = getAnyShadowRoot(el);
    if (sr) {
      const found = deepQuerySelector<T>(list, sr);
      if (found) return found;
    }
    if (el.tagName === "IFRAME") {
      try {
        const doc = (el as HTMLIFrameElement).contentDocument;
        if (doc) {
          const found = deepQuerySelector<T>(list, doc);
          if (found) return found;
        }
      } catch {
        // ignore cross-origin iframe
      }
    }
  }
  return null;
}

export async function waitForElement<T extends Element = HTMLElement>(
  selectors: string | string[],
  timeoutMs = 45_000,
  root: ParentNode = document,
): Promise<T | null> {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const el = deepQuerySelector<T>(list, root as Document | ShadowRoot | Element);
    if (el) return el;
    await sleep(350);
  }
  return null;
}

export async function waitForButtonByText(
  keywords: string[],
  timeoutMs = 25_000,
): Promise<HTMLButtonElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const buttons = deepQuerySelectorAll<HTMLButtonElement>("button, [role='button']");
    for (const btn of buttons) {
      if (btn.disabled) continue;
      const text = (btn.innerText || btn.textContent || "").trim();
      if (keywords.some((kw) => text === kw || text.includes(kw))) {
        return btn;
      }
    }
    await sleep(350);
  }
  return null;
}

export function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  el.focus();
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

export function setContentEditableText(el: HTMLElement, text: string): void {
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  el.focus();
  const sel = win.getSelection();
  if (sel) {
    const range = doc.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  let inserted = false;
  try {
    inserted = doc.execCommand("insertText", false, text);
  } catch {
    inserted = false;
  }
  if (!inserted || (text && !el.textContent?.trim())) {
    el.innerText = text;
  }
  el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function injectFileToInput(input: HTMLInputElement, file: File): void {
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export async function toggleLabelledControl(
  keywords: string[],
  desired: boolean,
): Promise<boolean> {
  const candidates = deepQuerySelectorAll<HTMLElement>("label, [role='switch'], [role='checkbox']");
  for (const el of candidates) {
    const text = (el.innerText || el.textContent || "").trim();
    if (!keywords.some((kw) => text.includes(kw))) continue;
    const input =
      el.querySelector<HTMLInputElement>("input[type='checkbox'], input[type='radio']") ||
      (el instanceof HTMLInputElement ? el : null);
    if (input) {
      if (input.checked !== desired) {
        input.click();
        await sleep(200);
      }
      return true;
    }
    const ariaChecked = el.getAttribute("aria-checked");
    if (ariaChecked === "true" || ariaChecked === "false") {
      if ((ariaChecked === "true") !== desired) {
        el.click();
        await sleep(200);
      }
      return true;
    }
  }
  return false;
}

export async function selectDropdownOption(
  triggerKeywords: string[],
  optionText: string,
): Promise<boolean> {
  if (!optionText) return false;
  const triggers = deepQuerySelectorAll<HTMLElement>(
    "[role='combobox'], .semi-select, .ant-select, .el-select, input, button",
  );
  for (const trigger of triggers) {
    const labelText =
      (trigger.closest("div, section, label")?.textContent || trigger.getAttribute("placeholder") || "").trim();
    if (!triggerKeywords.some((kw) => labelText.includes(kw))) continue;
    trigger.click();
    await sleep(400);
    const options = deepQuerySelectorAll<HTMLElement>(
      "[role='option'], li, [class*='option'], [class*='item']",
    );
    const match = options.find((opt) => (opt.innerText || opt.textContent || "").trim().includes(optionText));
    if (match) {
      match.click();
      await sleep(250);
      return true;
    }
  }
  return false;
}

export function buildCaptionWithTags(
  description: string,
  tags: string[],
  maxTags = 10,
): string {
  const tagText = tags
    .slice(0, maxTags)
    .map((t) => `#${t.replace(/^#/, "")}`)
    .join(" ");
  if (!description && !tagText) return "";
  if (!description) return tagText;
  if (!tagText) return description;
  return `${description}\n${tagText}`;
}
