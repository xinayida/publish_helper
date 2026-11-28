import {
  buildCaptionWithTags,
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

export const douyinAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位抖音视频上传控件...");
  const fileInput = await waitForElement<HTMLInputElement>('input[type="file"][accept*="video"], input[type="file"]', 45_000);
  if (!fileInput) throw new Error("未找到抖音视频上传框，请确认当前账号已登录创作者后台");

  injectFileToInput(fileInput, video);
  report("uploading", "已提交视频上传，等待编辑面板加载...");

  const titleInput = await waitForElement<HTMLInputElement>(
    ['input[placeholder*="标题"]', 'input[maxlength="30"]'],
    45_000,
  );
  report("filling", "正在填写抖音标题、描述与专属设置...");

  if (titleInput && data.title) {
    setNativeInputValue(titleInput, data.title.slice(0, 30));
  }

  const descEditor = await waitForElement<HTMLElement>(
    ['.zone-container[contenteditable="true"]', '[contenteditable="true"][data-placeholder*="描述"]', '[contenteditable="true"]'],
    8_000,
  );
  const fullDesc = buildCaptionWithTags(data.description, data.tags, 5);
  if (descEditor && fullDesc) {
    setContentEditableText(descEditor, fullDesc);
  }

  const extra = data.extra?.douyin || {};
  if (typeof extra.collection === "string" && extra.collection) {
    await selectDropdownOption(["合集", "添加到合集"], extra.collection);
  }
  if (typeof extra.location === "string" && extra.location) {
    await selectDropdownOption(["添加位置", "位置"], extra.location);
  }
  if (typeof extra.personalDeclaration === "boolean") {
    await toggleLabelledControl(["声明", "自主拍摄", "原创"], extra.personalDeclaration);
  }
  if (typeof extra.allowDownload === "boolean") {
    await toggleLabelledControl(["允许他人保存", "允许下载"], extra.allowDownload);
  }

  const cover = assets.get("cover");
  if (cover) {
    const coverInput = document.querySelector<HTMLInputElement>('input[type="file"][accept*="image"]');
    if (coverInput) injectFileToInput(coverInput, cover);
  }

  if (mode === "fill") {
    return { status: "filled", message: "抖音视频与参数已填入，等待视频上传完成后人工确认发布" };
  }

  report("publishing", "正在触发抖音发布...");
  await sleep(1000);
  const publishBtn = await waitForButtonByText(["发布", "立即发布"], 20_000);
  if (!publishBtn) {
    return { status: "needs_check", message: "未检测到可点击的抖音发布按钮（可能仍在上传转码），请到页面确认" };
  }
  publishBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已点击抖音发布按钮，请在页面确认最终发布结果" };
};
