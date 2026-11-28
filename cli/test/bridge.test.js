import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { startNativeHost } from "../src/native-host.js";
import { discoverBridges, requestBridge } from "../src/bridge-client.js";
import { NativeMessageParser, writeNativeMessage } from "../src/framing.js";

test("native-host relays describe, ping and platforms requests", async () => {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), "ph-runtime-"));
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();

  const host = await startNativeHost({
    stdin,
    stdout,
    stderr,
    callerOrigin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/",
    env: { ...process.env, PUBLISH_HELPER_RUNTIME_DIR: runtimeDir },
  });

  const parser = new NativeMessageParser();
  stdout.on("data", async (chunk) => {
    for (const req of parser.push(chunk)) {
      if (req.action === "ping") {
        await writeNativeMessage(stdin, {
          protocolVersion: 1,
          kind: "response",
          id: req.id,
          ok: true,
          result: { alive: true, extensionVersion: "0.1.0" },
        });
      } else if (req.action === "platforms") {
        await writeNativeMessage(stdin, {
          protocolVersion: 1,
          kind: "response",
          id: req.id,
          ok: true,
          result: { platforms: [{ id: "bilibili", status: "logged_in", accountName: "Tester" }] },
        });
      }
    }
  });

  try {
    await writeNativeMessage(stdin, {
      kind: "bridge_registration",
      extensionId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      extensionVersion: "0.1.0",
    });

    const bridges = await discoverBridges({ env: { ...process.env, PUBLISH_HELPER_RUNTIME_DIR: runtimeDir } });
    assert.equal(bridges.length, 1);
    assert.equal(bridges[0].instanceId, host.instanceId);

    const pingRes = await requestBridge("ping", {}, { socketPath: host.socketPath });
    assert.equal(pingRes.alive, true);

    const platRes = await requestBridge("platforms", {}, { socketPath: host.socketPath });
    assert.equal(platRes.platforms[0].accountName, "Tester");
  } finally {
    await host.close();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});
