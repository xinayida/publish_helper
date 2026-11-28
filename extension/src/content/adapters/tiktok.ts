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

export const tiktokAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位 TikTok Studio 上传框...");
  const fileInput = await waitForElement<HTMLInputElement>(
    ['input[type="file"][accept*="video"]', 'input[type="file"]'],
    45_000,
  );
  if (!fileInput) throw new Error("未找到 TikTok 上传控件，请确认登录态");

  injectFileToInput(fileInput, video);
  report("uploading", "TikTok 视频已上传，等待编辑区域...");

  const captionEditor = await waitForElement<HTMLElement>(
    ['[contenteditable="true"][role="textbox"]', '.public-DraftEditor-content[contenteditable="true"]', '[contenteditable="true"]'],
    35_000,
  );
  report("filling", "正在填写 TikTok Caption 与权限参数...");

  const captionBase = data.title ? `${data.title} - ${data.description}`.trim() : data.description;
  const fullCaption = buildCaptionWithTags(captionBase, data.tags, 10);
  if (captionEditor && fullCaption) {
    setContentEditableText(captionEditor, fullCaption);
  }

  const extra = data.extra?.tiktok || {};
  if (typeof extra.privacy === "string" && extra.privacy) {
    await selectDropdownOption(["Who can watch", "可见", "Privacy"], extra.privacy);
  }
  if (typeof extra.allowComment === "boolean") {
    await toggleLabelledControl(["Comment", "评论"], extra.allowComment);
  }
  if (typeof extra.allowDuet === "boolean") {
    await toggleLabelledControl(["Duet", "合拍"], extra.allowDuet);
  }
  if (typeof extra.allowStitch === "boolean") {
    await toggleLabelledControl(["Stitch", "拼接"], extra.allowStitch);
  }
  if (typeof extra.aiGenerated === "boolean") {
    await toggleLabelledControl(["AI-generated", "AI 生成"], extra.aiGenerated);
  }

  if (mode === "fill") {
    return { status: "filled", message: "TikTok 视频及信息已填入，请确认后点击 Post" };
  }

  report("publishing", "正在触发 TikTok Post...");
  await sleep(1000);
  const postBtn = await waitForButtonByText(["Post", "发布"], 20_000);
  if (!postBtn) {
    return { status: "needs_check", message: "TikTok Post 按钮暂不可用，请到页面确认" };
  }
  postBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已触发 TikTok Post，请在页面确认最终状态" };
};
