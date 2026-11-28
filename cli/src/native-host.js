import fs from "node:fs";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PROTOCOL_VERSION, VERSION } from "./constants.js";
import { NativeMessageParser, writeNativeMessage } from "./framing.js";
import { NdjsonParser, encodeNdjson } from "./ndjson.js";
import { BRIDGE_ACTIONS, createBridgeResponse } from "./shared/protocol.js";
import { defaultSocketPath, ensureSecureRuntimeDir, registryFilePath, runtimeDirectory } from "./socket-path.js";

const BRIDGE_ACTION_SET = new Set(BRIDGE_ACTIONS);

async function isSocketAlive(socketPath) {
  return await new Promise((resolve) => {
    const sock = net.createConnection({ path: socketPath });
    const timer = setTimeout(() => {
      sock.destroy();
      resolve(false);
    }, 150);
    sock.once("connect", () => {
      clearTimeout(timer);
      sock.destroy();
      resolve(true);
    });
    sock.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

async function registerBridgeEntry(entry, options) {
  const regPath = registryFilePath(options);
  let list = [];
  try {
    const parsed = JSON.parse(await fs.promises.readFile(regPath, "utf8"));
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    // ignore
  }
  const filtered = list.filter((item) => item?.socketPath !== entry.socketPath);
  filtered.push(entry);
  await fs.promises.writeFile(regPath, `${JSON.stringify(filtered, null, 2)}\n`, { mode: 0o600 });
}

async function unregisterBridgeEntry(socketPath, options) {
  const regPath = registryFilePath(options);
  try {
    const parsed = JSON.parse(await fs.promises.readFile(regPath, "utf8"));
    if (!Array.isArray(parsed)) return;
    const filtered = parsed.filter((item) => item?.socketPath !== socketPath);
    await fs.promises.writeFile(regPath, `${JSON.stringify(filtered, null, 2)}\n`, { mode: 0o600 });
  } catch {
    // ignore
  }
}

export async function startNativeHost({
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  callerOrigin = null,
  platform = process.platform,
  env = process.env,
} = {}) {
  const instanceId = randomUUID().slice(0, 12);
  const runtimeDir = runtimeDirectory({ env, platform });
  await ensureSecureRuntimeDir(runtimeDir, { platform });

  const socketPath = defaultSocketPath({ env, platform, instanceId: "default" });
  if (platform !== "win32") {
    try {
      const stat = await fs.promises.lstat(socketPath);
      if (stat.isSocket()) {
        if (await isSocketAlive(socketPath)) {
          throw new Error(`Another bridge host is active at ${socketPath}`);
        }
        await fs.promises.unlink(socketPath);
      }
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }

  let extensionInfo = {
    extensionId: callerOrigin || null,
    extensionVersion: null,
    connectedAt: new Date().toISOString(),
  };

  const pending = new Map();
  const clients = new Set();
  let writeChain = Promise.resolve();

  const sendToExtension = (message, client) => {
    writeChain = writeChain
      .then(() => writeNativeMessage(stdout, message))
      .catch((err) => {
        pending.delete(message.id);
        client.write(
          encodeNdjson(
            createBridgeResponse({
              id: message.id,
              ok: false,
              error: { code: "NATIVE_WRITE_FAILED", message: err.message },
            }),
          ),
        );
      });
  };

  const server = net.createServer((client) => {
    clients.add(client);
    const parser = new NdjsonParser();
    client.on("data", (chunk) => {
      try {
        for (const req of parser.push(chunk)) {
          if (!req || req.protocolVersion !== PROTOCOL_VERSION || req.kind !== "request" || !req.id) {
            client.write(
              encodeNdjson(
                createBridgeResponse({
                  id: req?.id ?? null,
                  ok: false,
                  error: { code: "INVALID_REQUEST", message: "请求格式无效" },
                }),
              ),
            );
            continue;
          }
          if (req.action === "describe") {
            client.write(
              encodeNdjson(
                createBridgeResponse({
                  id: req.id,
                  ok: true,
                  result: {
                    instanceId,
                    hostVersion: VERSION,
                    protocolVersion: PROTOCOL_VERSION,
                    socketPath,
                    ...extensionInfo,
                  },
                }),
              ),
            );
            continue;
          }
          if (!BRIDGE_ACTION_SET.has(req.action)) {
            client.write(
              encodeNdjson(
                createBridgeResponse({
                  id: req.id,
                  ok: false,
                  error: { code: "UNSUPPORTED_ACTION", message: `不支持的 action: ${req.action}` },
                }),
              ),
            );
            continue;
          }
          pending.set(req.id, { client });
          sendToExtension(req, client);
        }
      } catch (err) {
        stderr.write(`[publish-helper-host] client parse error: ${err.message}\n`);
        client.destroy();
      }
    });
    client.on("close", () => {
      clients.delete(client);
      for (const [id, entry] of pending) {
        if (entry.client === client) pending.delete(id);
      }
    });
  });

  server.listen(socketPath);
  await once(server, "listening");
  if (platform !== "win32") {
    await fs.promises.chmod(socketPath, 0o600).catch(() => {});
  }
  await registerBridgeEntry({ instanceId, socketPath, pid: process.pid }, { env, platform });

  const nativeParser = new NativeMessageParser();
  const close = async () => {
    for (const client of clients) client.destroy();
    await new Promise((resolve) => server.close(resolve));
    if (platform !== "win32") {
      await fs.promises.rm(socketPath, { force: true }).catch(() => {});
    }
    await unregisterBridgeEntry(socketPath, { env, platform });
  };

  stdin.on("data", (chunk) => {
    try {
      for (const msg of nativeParser.push(chunk)) {
        if (msg?.kind === "bridge_registration") {
          extensionInfo = {
            ...extensionInfo,
            extensionId: msg.extensionId || extensionInfo.extensionId,
            extensionVersion: msg.extensionVersion || extensionInfo.extensionVersion,
          };
          continue;
        }
        if (msg?.kind === "response" && msg.id) {
          const entry = pending.get(msg.id);
          if (!entry) continue;
          pending.delete(msg.id);
          entry.client.write(encodeNdjson(msg));
        }
      }
    } catch (err) {
      stderr.write(`[publish-helper-host] native input error: ${err.message}\n`);
      void close().then(() => process.exit(1));
    }
  });

  stdin.once("end", () => {
    void close().then(() => process.exit(0));
  });

  return { socketPath, instanceId, close };
}
