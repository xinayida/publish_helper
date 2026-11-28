import {
  buildCaptionWithTags,
  injectFileToInput,
  selectDropdownOption,
  setContentEditableText,
  sleep,
  toggleLabelledControl,
  waitForButtonByText,
  waitForElement,
  type PlatformAdapter,
} from "./base";

export const kuaishouAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位快手视频上传控件...");
  const fileInput = await waitForElement<HTMLInputElement>(
    ['input[type="file"][accept*="video"]', 'input[type="file"]'],
    45_000,
  );
  if (!fileInput) throw new Error("未找到快手视频上传控件");

  injectFileToInput(fileInput, video);
  report("uploading", "快手视频已提交上传，等待编辑表单...");

  const descEditor = await waitForElement<HTMLElement>(
    ['#work-description-edit', '[placeholder*="作品描述"]', '[contenteditable="true"]'],
    35_000,
  );
  report("filling", "正在填入快手作品描述与专属设置...");

  const captionBase = data.title ? `${data.title}\n${data.description}`.trim() : data.description;
  const fullDesc = buildCaptionWithTags(captionBase, data.tags, 5);
  if (descEditor && fullDesc) {
    setContentEditableText(descEditor, fullDesc);
  }

  const extra = data.extra?.kuaishou || {};
  if (typeof extra.location === "string" && extra.location) {
    await selectDropdownOption(["添加位置", "定位"], extra.location);
  }
  if (typeof extra.personalDeclaration === "boolean") {
    await toggleLabelledControl(["声明", "自主拍摄", "原创"], extra.personalDeclaration);
  }
  if (typeof extra.allowDownload === "boolean") {
    await toggleLabelledControl(["允许下载"], extra.allowDownload);
  }

  if (mode === "fill") {
    return { status: "filled", message: "快手视频及参数已填入，请确认后发布" };
  }

  report("publishing", "正在触发快手发布...");
  await sleep(1000);
  const publishBtn = await waitForButtonByText(["发布"], 20_000);
  if (!publishBtn) {
    return { status: "needs_check", message: "快手发布按钮暂未就绪，请在页面手动核对" };
  }
  publishBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已点击快手发布按钮，请在页面核对状态" };
};
