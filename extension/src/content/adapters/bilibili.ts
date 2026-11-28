import {
  injectFileToInput,
  selectDropdownOption,
  setContentEditableText,
  setNativeInputValue,
  sleep,
  waitForButtonByText,
  waitForElement,
  type PlatformAdapter,
} from "./base";

export const bilibiliAdapter: PlatformAdapter = async ({ mode, data, assets, report }) => {
  const video = assets.get("video");
  if (!video) throw new Error("缺少视频文件");

  report("uploading", "正在定位 B站 视频上传控件...");
  const fileInput = await waitForElement<HTMLInputElement>(
    ['input[type="file"][accept*="video"]', '.bcc-upload input[type="file"]', 'input[type="file"]'],
    45_000,
  );
  if (!fileInput) throw new Error("未找到 B站 视频上传框");

  injectFileToInput(fileInput, video);
  report("uploading", "已开始上传 B站 视频，等待投稿信息表单...");

  const titleInput = await waitForElement<HTMLInputElement>(
    ['input[placeholder*="请输入稿件标题"]', 'input[maxlength="80"]'],
    35_000,
  );
  report("filling", "正在填入 B站 标题、简介、标签及稿件类型...");

  if (titleInput && data.title) {
    setNativeInputValue(titleInput, data.title.slice(0, 80));
  }

  const descEditor = document.querySelector<HTMLElement>(
    '.ql-editor[contenteditable="true"], textarea[placeholder*="简介"]',
  );
  if (descEditor && data.description) {
    if (descEditor instanceof HTMLTextAreaElement) {
      setNativeInputValue(descEditor, data.description);
    } else {
      setContentEditableText(descEditor, data.description);
    }
  }

  const tagInput = document.querySelector<HTMLInputElement>('input[placeholder*="按回车键Enter创建标签"]');
  if (tagInput && data.tags.length > 0) {
    for (const tag of data.tags.slice(0, 10)) {
      setNativeInputValue(tagInput, tag);
      tagInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
      await sleep(200);
    }
  }

  const extra = data.extra?.bilibili || {};
  if (extra.copyright === "转载") {
    const reprintBtn = Array.from(document.querySelectorAll<HTMLElement>("span, label")).find((el) =>
      el.textContent?.trim() === "转载",
    );
    reprintBtn?.click();
    await sleep(300);
    const sourceInput = document.querySelector<HTMLInputElement>('input[placeholder*="转载视频请注明来源"]');
    if (sourceInput && typeof extra.sourceUrl === "string") {
      setNativeInputValue(sourceInput, extra.sourceUrl);
    }
  }
  if (typeof extra.category === "string" && extra.category) {
    await selectDropdownOption(["分区", "选择分区"], extra.category);
  }

  if (mode === "fill") {
    return { status: "filled", message: "B站 投稿信息已填入，请确认分区与封面后提交" };
  }

  report("publishing", "正在触发 B站 立即投稿...");
  await sleep(1000);
  const submitBtn = await waitForButtonByText(["立即投稿"], 20_000);
  if (!submitBtn) {
    return { status: "needs_check", message: "B站 投稿按钮暂未就绪，请到页面手动确认" };
  }
  submitBtn.click();
  await sleep(2500);
  return { status: "needs_check", message: "已触发 B站 立即投稿，请在页面核对结果" };
};
