import {
  buildCaptionWithTags,
  deepQuerySelector,
  injectFileToInput,
  selectDropdownOption,
  setContentEditableText,
  setNativeInputValue,
  sleep,
  toggleLabelledControl,
  waitForButtonByText,
  waitForElement,
  type PlatformAdapter,
} from "./base";

export const shipinhaoAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位微信视频号上传框...");
  if (location.pathname.toLowerCase().includes("login")) {
    throw new Error("微信视频号当前处于登录页，请先完成扫码登录");
  }

  let uploaded = false;
  const fileInput = await waitForElement<HTMLInputElement>(
    ['input[type="file"][accept*="video"]', 'input[type="file"]'],
    25_000,
  );
  if (fileInput) {
    injectFileToInput(fileInput, video);
    uploaded = true;
  } else {
    // 兜底：部分版本视频号使用拖拽区域或动态创建 input，尝试向上传热区派发 drop 事件
    const dropZone = await waitForElement<HTMLElement>(
      [
        '.upload-content',
        '[class*="upload-content"]',
        '[class*="upload-wrap"]',
        '[class*="post-upload"]',
        '.ant-upload-drag',
      ],
      10_000,
    );
    if (dropZone) {
      const dt = new DataTransfer();
      dt.items.add(video);
      dropZone.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
      dropZone.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      dropZone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      uploaded = true;
    }
  }

  if (!uploaded) {
    const wujie = document.querySelector("wujie-app");
    const hasShadow = Boolean(wujie?.shadowRoot);
    throw new Error(
      `未找到视频号上传控件（path=${location.pathname}, wujie=${Boolean(wujie)}, shadow=${hasShadow}），请确认登录态及发布页加载状态`,
    );
  }
  report("uploading", "视频号已开始上传，等待表单展开...");

  const descEditor = await waitForElement<HTMLElement>(
    ['[data-placeholder*="添加描述"]', '.input-editor', '[contenteditable="true"]'],
    45_000,
  );
  report("filling", "正在填入视频号短标题、描述及原创设置...");

  const fullDesc = buildCaptionWithTags(data.description, data.tags, 10);
  if (descEditor && fullDesc) {
    setContentEditableText(descEditor, fullDesc);
  }

  const extra = data.extra?.shipinhao || {};
  const effectiveTitle = (typeof extra.shortTitle === "string" && extra.shortTitle) || data.title;
  const shortTitleInput = deepQuerySelector<HTMLInputElement>(
    ['input[placeholder*="短标题"]', 'input[placeholder*="概括视频主要内容"]'],
  );
  if (shortTitleInput && effectiveTitle) {
    setNativeInputValue(shortTitleInput, effectiveTitle.slice(0, 16));
  }

  if (typeof extra.collection === "string" && extra.collection) {
    await selectDropdownOption(["合集", "添加到合集"], extra.collection);
  }
  if (typeof extra.location === "string" && extra.location) {
    await selectDropdownOption(["位置", "所在位置"], extra.location);
  }
  if (typeof extra.personalDeclaration === "boolean") {
    await toggleLabelledControl(["声明原创"], extra.personalDeclaration);
  }

  const cover = assets.get("horizontalCover") || assets.get("cover");
  if (cover) {
    const coverInput = deepQuerySelector<HTMLInputElement>('input[type="file"][accept*="image"]');
    if (coverInput) injectFileToInput(coverInput, cover);
  }

  if (mode === "fill") {
    return { status: "filled", message: "视频号内容已填入，请核对封面及状态后发表" };
  }

  report("publishing", "正在触发视频号发表...");
  await sleep(1000);
  const publishBtn = await waitForButtonByText(["发表", "发布"], 20_000);
  if (!publishBtn) {
    return { status: "needs_check", message: "视频号发表按钮暂不可用，请到页面核对转码状态" };
  }
  publishBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已触发视频号发表，请在页面确认最终状态" };
};
