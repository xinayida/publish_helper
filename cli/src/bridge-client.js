import fs from "node:fs";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { DEFAULT_TIMEOUT_MS, EXIT_CODES, PROTOCOL_VERSION } from "./constants.js";
import { CliError } from "./errors.js";
import { NdjsonParser, encodeNdjson } from "./ndjson.js";
import { createBridgeRequest } from "./shared/protocol.js";
import { defaultSocketPath, registryFilePath } from "./socket-path.js";

async function probeSocket(socketPath, timeoutMs = 1500) {
  return await new Promise((resolve) => {
    const socket = net.createConnection({ path: socketPath });
    const parser = new NdjsonParser();
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    socket.on("connect", () => {
      socket.write(encodeNdjson(createBridgeRequest({ id: randomUUID(), action: "describe" })));
    });
    socket.on("data", (chunk) => {
      try {
        for (const msg of parser.push(chunk)) {
          if (msg?.kind === "response" && msg.ok) {
            done({ ...msg.result, socketPath });
            return;
          }
          done(null);
          return;
        }
      } catch {
        done(null);
      }
    });
    socket.on("error", () => done(null));
  });
}

export async function discoverBridges(options = {}) {
  const candidates = new Set([defaultSocketPath(options)]);
  try {
    const raw = await fs.promises.readFile(registryFilePath(options), "utf8");
    const entries = JSON.parse(raw);
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry?.socketPath) candidates.add(entry.socketPath);
      }
    }
  } catch {
    // No registry file yet
  }

  const results = await Promise.all([...candidates].map((sock) => probeSocket(sock)));
  return results.filter(Boolean);
}

export async function requestBridge(
  action,
  payload = {},
  { socketPath, timeoutMs = DEFAULT_TIMEOUT_MS, bridgeTarget, env = process.env } = {},
) {
  const targetSocket = socketPath || defaultSocketPath({ env });
  const id = randomUUID();
  const req = createBridgeRequest({ id, action, payload, bridgeTarget });

  return await new Promise((resolve, reject) => {
    const socket = net.createConnection({ path: targetSocket });
    const parser = new NdjsonParser();
    let settled = false;

    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      socket.destroy();
      fn(val);
    };

    const timer =
      timeoutMs === null
        ? null
        : setTimeout(() => {
            finish(
              reject,
              new CliError("BRIDGE_TIMEOUT", `请求扩展超时 (${action})`, {
                exitCode: EXIT_CODES.BRIDGE,
                hint: "请确认 Chrome 已打开且 Publish Helper 扩展已启用",
              }),
            );
          }, timeoutMs);

    socket.on("connect", () => {
      socket.write(encodeNdjson(req));
    });

    socket.on("data", (chunk) => {
      try {
        for (const msg of parser.push(chunk)) {
          if (msg?.protocolVersion !== PROTOCOL_VERSION || msg?.id !== id) continue;
          if (!msg.ok) {
            finish(
              reject,
              new CliError(msg.error?.code || "EXTENSION_ERROR", msg.error?.message || "扩展执行失败", {
                exitCode:
                  msg.error?.code === "NOT_LOGGED_IN" ? EXIT_CODES.AUTH : EXIT_CODES.EXECUTION,
                details: msg.error?.details,
              }),
            );
            return;
          }
          finish(resolve, msg.result);
          return;
        }
      } catch (err) {
        finish(reject, new CliError("INVALID_BRIDGE_RESPONSE", err.message, { exitCode: EXIT_CODES.BRIDGE }));
      }
    });

    socket.on("error", (err) => {
      finish(
        reject,
        new CliError("BRIDGE_DISCONNECTED", `无法连接到本机扩展桥 (${targetSocket}): ${err.message}`, {
          exitCode: EXIT_CODES.BRIDGE,
          hint: "请先运行 publish-helper install-host，并确保 Chrome 中已安装并唤醒扩展",
        }),
      );
    });

    socket.on("end", () => {
      if (!settled) {
        finish(
          reject,
          new CliError("BRIDGE_CLOSED", "扩展桥连接意外断开", { exitCode: EXIT_CODES.BRIDGE }),
        );
      }
    });
  });
}
