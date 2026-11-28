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

export const xiaohongshuAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位小红书视频上传入口...");
  const fileInput = await waitForElement<HTMLInputElement>(
    ['input[type="file"][accept*="video"]', 'input.upload-input', 'input[type="file"]'],
    45_000,
  );
  if (!fileInput) throw new Error("未找到小红书视频上传框，请确认登录态");

  injectFileToInput(fileInput, video);
  report("uploading", "已注入小红书视频，等待表单加载...");

  const titleInput = await waitForElement<HTMLInputElement>(
    ['input[placeholder*="填写标题"]', 'input[placeholder*="标题"]'],
    35_000,
  );
  report("filling", "正在填写小红书标题、正文及声明参数...");

  if (titleInput && data.title) {
    setNativeInputValue(titleInput, data.title.slice(0, 20));
  }

  const descEditor = await waitForElement<HTMLElement>(
    ['#post-textarea', '[contenteditable="true"].ql-editor', '[contenteditable="true"]'],
    8_000,
  );
  const fullDesc = buildCaptionWithTags(data.description, data.tags, 10);
  if (descEditor && fullDesc) {
    setContentEditableText(descEditor, fullDesc);
  }

  const extra = data.extra?.xiaohongshu || {};
  if (typeof extra.contentDeclaration === "string" && extra.contentDeclaration) {
    await selectDropdownOption(["内容来源声明", "内容类型声明"], extra.contentDeclaration);
  }
  if (typeof extra.collection === "string" && extra.collection) {
    await selectDropdownOption(["合集", "加入合集"], extra.collection);
  }
  if (typeof extra.group === "string" && extra.group) {
    await selectDropdownOption(["群聊", "关联群聊"], extra.group);
  }
  if (typeof extra.location === "string" && extra.location) {
    await selectDropdownOption(["添加地点", "地点"], extra.location);
  }
  if (typeof extra.personalDeclaration === "boolean") {
    await toggleLabelledControl(["原创声明"], extra.personalDeclaration);
  }

  const cover = assets.get("cover");
  if (cover) {
    const coverInput = document.querySelector<HTMLInputElement>('input[type="file"][accept*="image"]');
    if (coverInput) injectFileToInput(coverInput, cover);
  }

  if (mode === "fill") {
    return { status: "filled", message: "小红书视频与内容已填入，请核对后发布" };
  }

  report("publishing", "正在触发小红书发布...");
  await sleep(1000);
  const publishBtn = await waitForButtonByText(["发布"], 20_000);
  if (!publishBtn) {
    return { status: "needs_check", message: "小红书发布按钮暂不可用（视频可能仍在上传），请手动确认" };
  }
  publishBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已点击小红书发布按钮，请在页面核对最终结果" };
};
