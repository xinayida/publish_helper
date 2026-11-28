import test from "node:test";
import assert from "node:assert/strict";
import { validateShortVideoTask } from "../src/shared/validate.js";

test("validateShortVideoTask accepts valid multi-platform payload", () => {
  const res = validateShortVideoTask({
    mode: "fill",
    platforms: ["douyin", "xiaohongshu", "shipinhao", "bilibili", "tiktok", "youtube"],
    data: {
      title: "春日vlog测试",
      description: "测试短视频发布",
      tags: ["#vlog", "日常"],
      extra: {
        xiaohongshu: { contentDeclaration: "内容来源声明 / 自主拍摄", shootLocation: "北京" },
        bilibili: { copyright: "自制", category: "生活" },
      },
    },
    assets: [{ role: "video", name: "demo.mp4" }],
  });
  assert.deepEqual(res.data.tags, ["vlog", "日常"]);
  assert.equal(res.platforms.length, 6);
});

test("validateShortVideoTask rejects shipinhao title punctuation or overflow", () => {
  assert.throws(
    () =>
      validateShortVideoTask(
        {
          platforms: ["shipinhao"],
          data: { title: "你好，世界！" },
        },
        { requireAssets: false },
      ),
    /不支持标点/,
  );

  assert.throws(
    () =>
      validateShortVideoTask(
        {
          platforms: ["shipinhao"],
          data: { title: "一二三四五六七八九十一二三四五六七" },
        },
        { requireAssets: false },
      ),
    /最多 16 字/,
  );
});

test("validateShortVideoTask rejects xiaohongshu reprint + personalDeclaration conflict", () => {
  assert.throws(
    () =>
      validateShortVideoTask(
        {
          platforms: ["xiaohongshu"],
          data: {
            title: "测试",
            extra: {
              xiaohongshu: {
                contentDeclaration: "内容来源声明 / 来源转载",
                personalDeclaration: true,
              },
            },
          },
        },
        { requireAssets: false },
      ),
    /不能同时开启/,
  );
});
