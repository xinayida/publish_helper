import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { EXIT_CODES, EXTENSION_DISPLAY_NAME, NATIVE_HOST_NAME } from "./constants.js";
import { CliError } from "./errors.js";

const execFileAsync = promisify(execFile);
export const EXTENSION_ID_RE = /^[a-p]{32}$/;
export const DEFAULT_HOST_ENTRY = fileURLToPath(
  new URL("../bin/publish-helper-host.js", import.meta.url),
);
export const WINDOWS_REGISTRY_KEY = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`;

function inputError(code, message, details) {
  return new CliError(code, message, { exitCode: EXIT_CODES.INPUT, details });
}

export function validateExtensionId(id) {
  if (typeof id !== "string" || !EXTENSION_ID_RE.test(id)) {
    throw inputError("INVALID_EXTENSION_ID", "--extension-id 必须是 32 位小写 a-p Chrome 扩展 ID", { id });
  }
  return id;
}

export function nativeManifestDirectory({ platform = process.platform, home = os.homedir() } = {}) {
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts");
  }
  if (platform === "linux") {
    return path.join(home, ".config", "google-chrome", "NativeMessagingHosts");
  }
  if (platform === "win32") {
    return path.win32.join(home, ".publish-helper", "native-host");
  }
  throw inputError("UNSUPPORTED_PLATFORM", `不支持的操作系统: ${platform}`);
}

export function nativeWrapperPath({ platform = process.platform, home = os.homedir() } = {}) {
  if (platform === "win32") {
    return path.win32.join(home, ".publish-helper", "native-host", `${NATIVE_HOST_NAME}.cmd`);
  }
  return path.join(home, ".publish-helper", "native-host", `${NATIVE_HOST_NAME}.sh`);
}

function chromeUserDataDir({ platform = process.platform, home = os.homedir() } = {}) {
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Google", "Chrome");
  if (platform === "linux") return path.join(home, ".config", "google-chrome");
  if (platform === "win32") return path.win32.join(home, "AppData", "Local", "Google", "Chrome", "User Data");
  return null;
}

export async function discoverExtensionIds({ platform = process.platform, home = os.homedir() } = {}) {
  const userData = chromeUserDataDir({ platform, home });
  if (!userData) return [];
  let entries = [];
  try {
    entries = await fs.promises.readdir(userData, { withFileTypes: true });
  } catch {
    return [];
  }
  const profiles = entries
    .filter((e) => e.isDirectory() && (e.name === "Default" || /^Profile \d+$/.test(e.name)))
    .map((e) => e.name);

  const ids = new Set();
  for (const profile of profiles) {
    for (const pref of ["Preferences", "Secure Preferences"]) {
      try {
        const parsed = JSON.parse(await fs.promises.readFile(path.join(userData, profile, pref), "utf8"));
        const settings = parsed?.extensions?.settings || {};
        for (const [id, setting] of Object.entries(settings)) {
          if (!EXTENSION_ID_RE.test(id)) continue;
          let manifest = setting?.manifest || {};
          if (!manifest.name && typeof setting?.path === "string" && path.isAbsolute(setting.path)) {
            try {
              manifest = JSON.parse(await fs.promises.readFile(path.join(setting.path, "manifest.json"), "utf8"));
            } catch {
              // ignore
            }
          }
          if (manifest.name === EXTENSION_DISPLAY_NAME || manifest.name === "Publish Helper - 短视频一键发") {
            ids.add(id);
          }
        }
      } catch {
        // ignore missing or unreadable profile preferences
      }
    }
  }
  return [...ids];
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

export function createWrapperScript({
  execPath = process.execPath,
  hostPath = DEFAULT_HOST_ENTRY,
  platform = process.platform,
} = {}) {
  if (platform === "win32") {
    return `@echo off\r\n"${execPath}" "${hostPath}" %*\r\n`;
  }
  return `#!/bin/sh\nexec ${shellQuote(execPath)} ${shellQuote(hostPath)} "$@"\n`;
}

export function createNativeManifest({ extensionIds, wrapperPath }) {
  const ids = [...new Set(extensionIds)].map(validateExtensionId);
  if (!ids.length) {
    throw inputError("EXTENSION_NOT_FOUND", "未检测到已安装的 Publish Helper 扩展，请通过 --extension-id 指定");
  }
  return {
    name: NATIVE_HOST_NAME,
    description: "Publish Helper CLI Native Messaging bridge",
    path: wrapperPath,
    type: "stdio",
    allowed_origins: ids.map((id) => `chrome-extension://${id}/`),
  };
}

export async function installNativeHost({
  extensionId,
  platform = process.platform,
  home = os.homedir(),
  execPath = process.execPath,
  hostPath = DEFAULT_HOST_ENTRY,
} = {}) {
  const detected = await discoverExtensionIds({ platform, home });
  const ids = extensionId ? [extensionId, ...detected] : detected;
  const wrapperPath = nativeWrapperPath({ platform, home });
  const manifestDir = nativeManifestDirectory({ platform, home });
  const manifestPath = path.join(manifestDir, `${NATIVE_HOST_NAME}.json`);

  const manifest = createNativeManifest({ extensionIds: ids, wrapperPath });
  const wrapper = createWrapperScript({ execPath, hostPath, platform });

  await fs.promises.mkdir(path.dirname(wrapperPath), { recursive: true });
  await fs.promises.writeFile(wrapperPath, wrapper, "utf8");
  if (platform !== "win32") {
    await fs.promises.chmod(wrapperPath, 0o755);
  }

  await fs.promises.mkdir(manifestDir, { recursive: true });
  await fs.promises.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  if (platform === "win32") {
    await execFileAsync("reg", ["add", WINDOWS_REGISTRY_KEY, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"]);
  }

  return {
    installed: true,
    manifestPath,
    wrapperPath,
    allowedOrigins: manifest.allowed_origins,
  };
}

export async function uninstallNativeHost({ platform = process.platform, home = os.homedir() } = {}) {
  const wrapperPath = nativeWrapperPath({ platform, home });
  const manifestPath = path.join(nativeManifestDirectory({ platform, home }), `${NATIVE_HOST_NAME}.json`);

  await fs.promises.rm(manifestPath, { force: true });
  await fs.promises.rm(wrapperPath, { force: true });
  if (platform === "win32") {
    await execFileAsync("reg", ["delete", WINDOWS_REGISTRY_KEY, "/f"]).catch(() => {});
  }
  return { uninstalled: true, manifestPath, wrapperPath };
}
