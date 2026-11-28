import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function runtimeDirectory({
  env = process.env,
  platform = process.platform,
  uid = process.getuid?.() ?? 0,
  tempDir = os.tmpdir(),
} = {}) {
  if (env.PUBLISH_HELPER_RUNTIME_DIR) {
    return path.resolve(env.PUBLISH_HELPER_RUNTIME_DIR);
  }
  if (platform === "win32") {
    return path.win32.join(tempDir, "publish-helper");
  }
  return path.join(tempDir, `publish-helper-${uid}`);
}

export function defaultSocketPath(options = {}) {
  const { platform = process.platform, instanceId = "default" } = options;
  if (options.env?.PUBLISH_HELPER_SOCKET_PATH) {
    return options.env.PUBLISH_HELPER_SOCKET_PATH;
  }
  const safeId = String(instanceId).replace(/[^A-Za-z0-9._-]/g, "");
  if (platform === "win32") {
    return `\\\\.\\pipe\\publish-helper-v1-${safeId}`;
  }
  return path.join(runtimeDirectory(options), `bridge-${safeId}.sock`);
}

export function registryFilePath(options = {}) {
  return path.join(runtimeDirectory(options), "bridges.json");
}

export async function ensureSecureRuntimeDir(dirPath, { platform = process.platform } = {}) {
  if (platform === "win32") {
    await fs.promises.mkdir(dirPath, { recursive: true });
    return;
  }
  await fs.promises.mkdir(dirPath, { recursive: true, mode: 0o700 });
  await fs.promises.chmod(dirPath, 0o700);
}
