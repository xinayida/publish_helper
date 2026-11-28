import {
  buildCaptionWithTags,
  injectFileToInput,
  setContentEditableText,
  sleep,
  waitForButtonByText,
  waitForElement,
  type PlatformAdapter,
} from "./base";

export const youtubeAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位 YouTube Studio 上传弹窗...");
  let fileInput = document.querySelector<HTMLInputElement>('input[type="file"][name="Filedata"], input[type="file"]');
  if (!fileInput) {
    const createBtn = await waitForElement<HTMLElement>(["#create-icon", "#upload-icon", "ytcp-button#upload-icon"], 10_000);
    createBtn?.click();
    await sleep(600);
    const uploadMenu = await waitForButtonByText(["Upload videos", "上传视频"], 5_000);
    uploadMenu?.click();
    fileInput = await waitForElement<HTMLInputElement>('input[type="file"][name="Filedata"], input[type="file"]', 15_000);
  }
  if (!fileInput) throw new Error("未找到 YouTube Studio 上传控件，请确认 Google 登录态");

  injectFileToInput(fileInput, video);
  report("uploading", "YouTube 视频已注入，等待详情表单...");

  const titleBox = await waitForElement<HTMLElement>(
    ['#title-textarea #textbox[contenteditable="true"]', 'ytcp-video-title #textbox'],
    35_000,
  );
  report("filling", "正在填写 YouTube Shorts 标题、描述与受众选项...");

  const extra = data.extra?.youtube || {};
  const effectiveTitle =
    extra.appendShortsHashtag !== false && data.title && !data.title.toLowerCase().includes("#shorts")
      ? `${data.title} #Shorts`
      : data.title;
  if (titleBox && effectiveTitle) {
    setContentEditableText(titleBox, effectiveTitle.slice(0, 100));
  }

  const descBox = document.querySelector<HTMLElement>(
    '#description-textarea #textbox[contenteditable="true"], ytcp-video-description #textbox',
  );
  const fullDesc = buildCaptionWithTags(data.description, data.tags, 15);
  if (descBox && fullDesc) {
    setContentEditableText(descBox, fullDesc);
  }

  const kidsRadioName = extra.madeForKids === true ? "VIDEO_MADE_FOR_KIDS_MFK" : "VIDEO_MADE_FOR_KIDS_NOT_MFK";
  const kidsRadio = document.querySelector<HTMLElement>(`tp-yt-paper-radio-button[name="${kidsRadioName}"]`);
  kidsRadio?.click();

  if (mode === "fill") {
    return { status: "filled", message: "YouTube Shorts 标题、描述与受众选项已填入，请点击 Next 完成发布" };
  }

  report("publishing", "正在推进 YouTube Studio 发布向导...");
  for (let step = 0; step < 3; step += 1) {
    const nextBtn = document.querySelector<HTMLButtonElement>("ytcp-button#next-button");
    if (nextBtn && !nextBtn.disabled) {
      nextBtn.click();
      await sleep(800);
    }
  }

  const visibility = typeof extra.visibility === "string" ? extra.visibility.toUpperCase() : "PUBLIC";
  const visRadio = document.querySelector<HTMLElement>(`tp-yt-paper-radio-button[name="${visibility}"]`);
  visRadio?.click();
  await sleep(500);

  const doneBtn = document.querySelector<HTMLButtonElement>("ytcp-button#done-button");
  if (!doneBtn || doneBtn.disabled) {
    return { status: "needs_check", message: "YouTube 发布按钮尚未就绪（可能正在检查版权），请在弹窗确认" };
  }
  doneBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已触发 YouTube Studio 发布，请在页面确认链接与状态" };
};
