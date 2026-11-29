import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { startAssetServer } from "../src/asset-server.js";

test("asset server serves full file and byte ranges with token", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ph-asset-"));
  const filePath = path.join(dir, "sample.mp4");
  const content = Buffer.from("0123456789abcdef");
  await fs.promises ? null : null;
  await fs.writeFile(filePath, content);
  const sha256 = createHash("sha256").update(content).digest("hex");

  const server = await startAssetServer([
    { role: "video", name: "sample.mp4", type: "video/mp4", size: content.length, sha256, path: filePath },
  ]);

  try {
    // 本地路径随素材透传给扩展，供发布历史仅记录路径
    assert.equal(server.transportAssets[0].path, filePath);
    const url = server.transportAssets[0].blobUrl;
    const fullRes = await fetch(url);
    assert.equal(fullRes.status, 200);
    assert.equal(await fullRes.text(), "0123456789abcdef");

    const rangeRes = await fetch(url, { headers: { Range: "bytes=4-7" } });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get("content-range"), "bytes 4-7/16");
    assert.equal(await rangeRes.text(), "4567");

    const missRes = await fetch(`${url.replace("sample.mp4", "other.mp4")}`);
    assert.equal(missRes.status, 404);
  } finally {
    await server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
