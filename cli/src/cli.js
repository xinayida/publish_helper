import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { COMMANDS, DEFAULT_TIMEOUT_MS, DEFAULT_WAIT_MS, EXIT_CODES, NATIVE_HOST_NAME, PACKAGE_NAME, VERSION } from "./constants.js";
import { CliError, normalizeError } from "./errors.js";
import { discoverBridges, requestBridge } from "./bridge-client.js";
import { startAssetServer } from "./asset-server.js";
import { prepareTaskInput } from "./prepare.js";
import { installNativeHost, nativeManifestDirectory, nativeWrapperPath, uninstallNativeHost, validateExtensionId } from "./host-install.js";
import { PLATFORMS } from "./shared/platforms.js";

function helpSpec() {
  return {
    name: PACKAGE_NAME,
    version: VERSION,
    commands: COMMANDS,
    platforms: PLATFORMS.map((p) => ({ id: p.id, name: p.name, region: p.region })),
    usage: {
      ping: "publish-helper ping",
      doctor: "publish-helper doctor [--wait 30]",
      platforms: "publish-helper platforms [--refresh]",
      prepare: "publish-helper prepare --input task.json",
      fill: "publish-helper fill --input task.json [--dry-run]",
      publish: "publish-helper publish --yes --input task.json [--dry-run]",
      auto: "publish-helper auto --input task.json [--yes] [--dry-run]",
      status: "publish-helper status [requestId]",
      cancel: "publish-helper cancel <requestId>",
      "install-host": "publish-helper install-host [--extension-id <32-char-id>]",
      "uninstall-host": "publish-helper uninstall-host",
    },
    exitCodes: EXIT_CODES,
  };
}

async function readTaskJson(inputOpt, stdin = process.stdin) {
  let rawText;
  if (!inputOpt || inputOpt === "-") {
    if (stdin.isTTY) {
      throw new CliError("MISSING_INPUT", "请通过 --input <file> 或标准输入传入任务 JSON", {
        exitCode: EXIT_CODES.INPUT,
      });
    }
    const chunks = [];
    for await (const chunk of stdin) chunks.push(chunk);
    rawText = Buffer.concat(chunks).toString("utf8");
  } else {
    try {
      rawText = await fs.promises.readFile(path.resolve(inputOpt), "utf8");
    } catch (err) {
      throw new CliError("INPUT_READ_FAILED", `无法读取任务文件 ${inputOpt}: ${err.message}`, {
        exitCode: EXIT_CODES.INPUT,
      });
    }
  }
  try {
    return JSON.parse(rawText);
  } catch (err) {
    throw new CliError("INVALID_JSON", `任务 JSON 解析失败: ${err.message}`, {
      exitCode: EXIT_CODES.INPUT,
    });
  }
}

async function waitForBridge(waitMs, env = process.env) {
  const deadline = Date.now() + waitMs;
  while (true) {
    const bridges = await discoverBridges({ env });
    if (bridges.length) return bridges[0];
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, 400));
  }
}

async function runDoctor({ waitMs = 0, env = process.env } = {}) {
  const manifestPath = path.join(nativeManifestDirectory(), `${NATIVE_HOST_NAME}.json`);
  const wrapperPath = nativeWrapperPath();
  const manifestExists = await fs.promises.access(manifestPath).then(() => true, () => false);
  const wrapperExists = await fs.promises.access(wrapperPath).then(() => true, () => false);

  const bridge = waitMs > 0 ? await waitForBridge(waitMs, env) : (await discoverBridges({ env }))[0] || null;
  let extensionPing = null;
  if (bridge) {
    try {
      extensionPing = await requestBridge("ping", {}, { socketPath: bridge.socketPath, timeoutMs: 5000, env });
    } catch {
      extensionPing = null;
    }
  }

  return {
    healthy: Boolean(manifestExists && wrapperExists && bridge && extensionPing),
    node: { version: process.version, ok: Number(process.versions.node.split(".")[0]) >= 20 },
    nativeHost: { manifestPath, manifestExists, wrapperPath, wrapperExists },
    bridge: bridge ? { connected: true, ...bridge } : { connected: false },
    extension: extensionPing || { connected: false },
  };
}

async function executeTask(prepared, { mode, env = process.env } = {}) {
  const bridges = await discoverBridges({ env });
  const targetSocket = bridges[0]?.socketPath;
  const assetServer = await startAssetServer(prepared.assets);
  try {
    return await requestBridge(
      mode,
      {
        requestId: prepared.requestId,
        mode,
        platforms: prepared.platforms,
        sequential: prepared.sequential,
        data: prepared.data,
        assets: assetServer.transportAssets,
      },
      { socketPath: targetSocket, timeoutMs: null, env },
    );
  } finally {
    await assetServer.close();
  }
}

export async function runCli(argv, { stdin = process.stdin, env = process.env } = {}) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      input: { type: "string", short: "i" },
      "dry-run": { type: "boolean" },
      yes: { type: "boolean" },
      refresh: { type: "boolean" },
      wait: { type: "string" },
      "extension-id": { type: "string" },
      timeout: { type: "string" },
    },
  });

  if (values.help || positionals[0] === "help" || positionals.length === 0 && !values.version) {
    return { command: "help", result: helpSpec() };
  }
  if (values.version || positionals[0] === "version") {
    return { command: "version", result: { name: PACKAGE_NAME, version: VERSION, node: process.version } };
  }

  const command = positionals[0];
  const timeoutMs = values.timeout ? Number(values.timeout) : DEFAULT_TIMEOUT_MS;

  switch (command) {
    case "install-host": {
      const extId = values["extension-id"] ? validateExtensionId(values["extension-id"]) : undefined;
      return { command, result: await installNativeHost({ extensionId: extId }) };
    }
    case "uninstall-host":
      return { command, result: await uninstallNativeHost() };
    case "doctor": {
      const waitSec = values.wait ? Number(values.wait) : 0;
      const waitMs = Number.isFinite(waitSec) && waitSec > 0 ? Math.min(waitSec * 1000, DEFAULT_WAIT_MS * 2) : 0;
      return { command, result: await runDoctor({ waitMs, env }) };
    }
    case "ping": {
      const bridges = await discoverBridges({ env });
      return {
        command,
        result: await requestBridge("ping", {}, { socketPath: bridges[0]?.socketPath, timeoutMs, env }),
      };
    }
    case "platforms": {
      const bridges = await discoverBridges({ env });
      return {
        command,
        result: await requestBridge(
          "platforms",
          { refresh: Boolean(values.refresh) },
          { socketPath: bridges[0]?.socketPath, timeoutMs, env },
        ),
      };
    }
    case "prepare": {
      const raw = await readTaskJson(values.input, stdin);
      const prepared = await prepareTaskInput(raw);
      return {
        command,
        result: {
          status: "prepared_local",
          ...prepared,
          assets: prepared.assets.map(({ path: _path, ...rest }) => rest),
        },
      };
    }
    case "fill":
    case "publish":
    case "auto": {
      const raw = await readTaskJson(values.input, stdin);
      const needsDashboardPlatforms = !Array.isArray(raw.platforms) || raw.platforms.length === 0;
      const needsDashboardMode = command === "auto" && !raw.mode;

      let dashboardState = null;
      if (needsDashboardPlatforms || needsDashboardMode) {
        const bridges = await discoverBridges({ env });
        const info = await requestBridge(
          "platforms",
          { refresh: false },
          { socketPath: bridges[0]?.socketPath, timeoutMs, env },
        );
        dashboardState = info?.dashboardState || null;
      }

      const effectiveMode =
        command === "auto"
          ? raw.mode || dashboardState?.mode || "fill"
          : command;

      if (effectiveMode === "publish" && !values.yes) {
        throw new CliError("CONFIRMATION_REQUIRED", "publish 必须显式传 --yes 确认", {
          exitCode: EXIT_CODES.CONFIRMATION_REQUIRED,
          hint: "确认视频与平台参数无误后添加 --yes 重试",
        });
      }

      const candidate = { ...raw };
      if (needsDashboardPlatforms) {
        const selected = dashboardState?.selectedPlatforms || [];
        if (selected.length === 0) {
          throw new CliError(
            "MISSING_PLATFORMS",
            "任务未指定 platforms，且当前插件工作台未勾选任何已登录平台",
            {
              exitCode: EXIT_CODES.INPUT,
              hint: "请在插件工作台勾选目标平台，或在任务 JSON 中显式传入 platforms",
            },
          );
        }
        candidate.platforms = selected;
      }

      const prepared = await prepareTaskInput(candidate, { modeOverride: effectiveMode });
      if (values["dry-run"]) {
        return {
          command,
          result: {
            status: "prepared_local",
            dryRun: true,
            ...prepared,
            assets: prepared.assets.map(({ path: _path, ...rest }) => rest),
          },
        };
      }
      return { command, result: await executeTask(prepared, { mode: effectiveMode, env }) };
    }
    case "status": {
      const requestId = positionals[1];
      const bridges = await discoverBridges({ env });
      return {
        command,
        result: await requestBridge(
          "status",
          requestId ? { requestId } : {},
          { socketPath: bridges[0]?.socketPath, timeoutMs, env },
        ),
      };
    }
    case "cancel": {
      const requestId = positionals[1];
      if (!requestId) {
        throw new CliError("MISSING_REQUEST_ID", "cancel 需要传入 requestId", {
          exitCode: EXIT_CODES.INPUT,
        });
      }
      const bridges = await discoverBridges({ env });
      return {
        command,
        result: await requestBridge(
          "cancel",
          { requestId },
          { socketPath: bridges[0]?.socketPath, timeoutMs, env },
        ),
      };
    }
    default:
      throw new CliError("UNKNOWN_COMMAND", `未知命令: ${command}`, {
        exitCode: EXIT_CODES.INPUT,
        hint: "运行 publish-helper --help 查看可用命令",
      });
  }
}

export async function main(argv = process.argv.slice(2)) {
  const commandName = argv[0] || "help";
  try {
    const { command, result } = await runCli(argv);
    process.stdout.write(`${JSON.stringify({ ok: true, command, result })}\n`);
    return 0;
  } catch (err) {
    const normalized = normalizeError(err);
    process.stderr.write(`${JSON.stringify({ ok: false, command: commandName, error: normalized.toJSON() })}\n`);
    return normalized.exitCode || EXIT_CODES.EXECUTION;
  }
}
