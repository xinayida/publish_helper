import test from "node:test";
import assert from "node:assert/strict";
import { runPlatformSchedule } from "../src/shared/task-schedule.js";

function createHarness(statuses = {}) {
  const events = [];
  const results = {};
  let active = 0;
  let maxActive = 0;
  const runStep = async (platformId) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push(`start:${platformId}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    results[platformId] = { status: statuses[platformId] ?? "filled" };
    events.push(`end:${platformId}`);
    active -= 1;
  };
  return { events, results, runStep, maxActive: () => maxActive };
}

test("runPlatformSchedule runs platforms one by one in order when sequential", async () => {
  const harness = createHarness();
  const outcome = await runPlatformSchedule(["douyin", "bilibili", "kuaishou"], harness.runStep, {
    sequential: true,
    results: harness.results,
  });
  assert.equal(outcome, "completed");
  assert.deepEqual(harness.events, [
    "start:douyin",
    "end:douyin",
    "start:bilibili",
    "end:bilibili",
    "start:kuaishou",
    "end:kuaishou",
  ]);
  assert.equal(harness.maxActive(), 1);
});

test("runPlatformSchedule aborts the remaining platforms after a failure when sequential", async () => {
  const harness = createHarness({ bilibili: "failed" });
  const aborted = [];
  const outcome = await runPlatformSchedule(["douyin", "bilibili", "kuaishou", "tiktok"], harness.runStep, {
    sequential: true,
    results: harness.results,
    onAborted: (failedPlatformId, skippedPlatformIds) => aborted.push([failedPlatformId, ...skippedPlatformIds]),
  });
  assert.equal(outcome, "aborted");
  assert.deepEqual(harness.events, ["start:douyin", "end:douyin", "start:bilibili", "end:bilibili"]);
  assert.deepEqual(aborted, [["bilibili", "kuaishou", "tiktok"]]);
});

test("runPlatformSchedule only treats failed as a reason to abort", async () => {
  const harness = createHarness({ douyin: "needs_check", bilibili: "cancelled", kuaishou: "published" });
  const outcome = await runPlatformSchedule(["douyin", "bilibili", "kuaishou"], harness.runStep, {
    sequential: true,
    results: harness.results,
    onAborted: () => assert.fail("onAborted should not be called"),
  });
  assert.equal(outcome, "completed");
  assert.equal(harness.events.length, 6);
});

test("runPlatformSchedule does not report skipped platforms when the last one fails", async () => {
  const harness = createHarness({ bilibili: "failed" });
  let aborted = false;
  const outcome = await runPlatformSchedule(["douyin", "bilibili"], harness.runStep, {
    sequential: true,
    results: harness.results,
    onAborted: () => {
      aborted = true;
    },
  });
  assert.equal(outcome, "aborted");
  assert.equal(aborted, false);
});

test("runPlatformSchedule runs all platforms concurrently and ignores failures when not sequential", async () => {
  const harness = createHarness({ douyin: "failed" });
  const outcome = await runPlatformSchedule(["douyin", "bilibili", "kuaishou"], harness.runStep, {
    sequential: false,
    results: harness.results,
    onAborted: () => assert.fail("onAborted should not be called"),
  });
  assert.equal(outcome, "completed");
  assert.equal(harness.maxActive(), 3);
  assert.deepEqual(
    harness.events.filter((event) => event.startsWith("start:")),
    ["start:douyin", "start:bilibili", "start:kuaishou"],
  );
});
