import test from "node:test";
import assert from "node:assert/strict";
import { mergePublishHistoryRecord, normalizePublishHistory, taskFromPublishHistory } from "../src/shared/publish-history.js";

function createRecord(overrides = {}) {
  return {
    requestId: "ph-1",
    source: "cli",
    mode: "publish",
    sequential: true,
    platforms: ["douyin", "bilibili"],
    data: {
      title: "标题",
      description: "简介",
      tags: ["测试"],
      publishTime: "",
      extra: { bilibili: { copyright: "自制" } },
    },
    assets: [
      { role: "video", assetId: "ph-1:video:0", name: "demo.mp4", type: "video/mp4", size: 14, path: "/tmp/demo.mp4" },
      {
        role: "cover",
        assetId: "ph-1:cover:1",
        name: "auto-cover.jpg",
        type: "image/jpeg",
        size: 10,
        path: "/tmp/auto-cover.jpg",
      },
    ],
    status: "completed",
    results: {
      douyin: { status: "published" },
      bilibili: { status: "filled", message: "已填入待确认" },
    },
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

test("normalizePublishHistory keeps valid records intact and drops malformed entries", () => {
  const record = createRecord();
  const malformed = {
    requestId: "ph-bad",
    platforms: ["douyin", "constructor", 1],
    status: "unknown",
    createdAt: NaN,
    data: { tags: ["a", 2] },
    results: {
      douyin: { status: "filled" },
      constructor: { status: "published" },
      bilibili: { status: "nope" },
    },
    assets: [{ role: "audio", assetId: "x" }, { role: "video" }, { role: "video", assetId: "v", path: "" }],
  };

  const records = normalizePublishHistory([record, null, "junk", { requestId: "" }, malformed, record]);

  assert.equal(records.length, 2);
  assert.deepEqual(records[0], record);
  assert.deepEqual(records[1], {
    requestId: "ph-bad",
    source: "dashboard",
    mode: "fill",
    sequential: true,
    platforms: ["douyin"],
    data: { title: "", description: "", tags: ["a"], publishTime: "", extra: {} },
    assets: [{ role: "video", assetId: "v", name: "video", type: "application/octet-stream", size: 0 }],
    status: "failed",
    results: { douyin: { status: "filled" } },
    createdAt: 0,
    updatedAt: 0,
  });
  assert.deepEqual(normalizePublishHistory(undefined), []);
  assert.deepEqual(normalizePublishHistory({}), []);
});

test("mergePublishHistoryRecord prepends new records and drops the oldest beyond maxRecords", () => {
  const records = [
    createRecord({ requestId: "ph-3" }),
    createRecord({ requestId: "ph-2" }),
    createRecord({ requestId: "ph-1" }),
  ];
  const merged = mergePublishHistoryRecord(records, createRecord({ requestId: "ph-4" }), { maxRecords: 3 });
  assert.deepEqual(merged.map((item) => item.requestId), ["ph-4", "ph-3", "ph-2"]);
  assert.equal(records.length, 3);
});

test("mergePublishHistoryRecord updates a republished record in place and keeps its createdAt", () => {
  const records = [
    createRecord({ requestId: "ph-3" }),
    createRecord({ requestId: "ph-2", status: "failed" }),
    createRecord({ requestId: "ph-1" }),
  ];
  const merged = mergePublishHistoryRecord(
    records,
    createRecord({ requestId: "ph-2", status: "completed", createdAt: 9000, updatedAt: 9500 }),
    { maxRecords: 2 },
  );
  assert.deepEqual(merged.map((item) => item.requestId), ["ph-3", "ph-2", "ph-1"]);
  assert.equal(merged[1].status, "completed");
  assert.equal(merged[1].createdAt, 1000);
  assert.equal(merged[1].updatedAt, 9500);
});

test("taskFromPublishHistory restores every platform result for retrying after the worker is recycled", () => {
  const record = createRecord({
    platforms: ["douyin", "bilibili", "kuaishou"],
    status: "partial",
    results: {
      douyin: { status: "filled" },
      bilibili: { status: "failed", message: "B站 未登录，请先登录后再试" },
    },
    createdAt: 1000,
    updatedAt: 2500,
  });
  assert.deepEqual(taskFromPublishHistory(record), {
    requestId: "ph-1",
    mode: "publish",
    sequential: true,
    status: "partial",
    platforms: ["douyin", "bilibili", "kuaishou"],
    createdAt: 1000,
    updatedAt: 2500,
    results: {
      douyin: { platformId: "douyin", status: "filled", updatedAt: 2500 },
      bilibili: {
        platformId: "bilibili",
        status: "failed",
        message: "B站 未登录，请先登录后再试",
        updatedAt: 2500,
      },
      // 历史记录里没有该平台的结果时视为待执行
      kuaishou: { platformId: "kuaishou", status: "pending", updatedAt: 2500 },
    },
  });
});
