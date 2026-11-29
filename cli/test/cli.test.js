import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runCli } from "../src/cli.js";

test("CLI prepare and fill --dry-run inspect video asset and validate rules", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ph-cli-"));
  const videoPath = path.join(dir, "demo.mp4");
  const taskPath = path.join(dir, "task.json");
  await fs.writeFile(videoPath, Buffer.from("fake-mp4-bytes"));
  await fs.writeFile(
    taskPath,
    JSON.stringify({
      platforms: ["douyin", "shipinhao"],
      sequential: false,
      data: {
        title: "测试短视频标题",
        description: "视频简介",
        tags: ["测试"],
      },
      assets: [{ role: "video", path: videoPath }],
    }),
  );

  try {
    const prep = await runCli(["prepare", "--input", taskPath]);
    assert.equal(prep.command, "prepare");
    assert.equal(prep.result.status, "prepared_local");
    assert.equal(prep.result.assets[0].size, 14);
    assert.equal(prep.result.assets[0].type, "video/mp4");

    const dryFill = await runCli(["fill", "--dry-run", "--input", taskPath]);
    assert.equal(dryFill.result.dryRun, true);
    assert.equal(dryFill.result.mode, "fill");
    assert.equal(dryFill.result.sequential, false);

    await assert.rejects(() => runCli(["publish", "--input", taskPath]), /publish 必须显式传 --yes/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
