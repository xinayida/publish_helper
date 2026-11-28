import { readFileSync } from "node:fs";
import { EXIT_CODES, MAX_NATIVE_MESSAGE_BYTES, NATIVE_HOST_NAME, PROTOCOL_VERSION } from "./shared/protocol.js";

export const PACKAGE_NAME = "@publish-helper/cli";
export const VERSION = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;

export { EXIT_CODES, MAX_NATIVE_MESSAGE_BYTES, NATIVE_HOST_NAME, PROTOCOL_VERSION };

export const DEFAULT_TIMEOUT_MS = 120_000;
export const DEFAULT_WAIT_MS = 30_000;
export const EXTENSION_DISPLAY_NAME = "Publish Helper";

export const COMMANDS = Object.freeze([
  "help",
  "version",
  "ping",
  "doctor",
  "platforms",
  "prepare",
  "fill",
  "publish",
  "auto",
  "status",
  "cancel",
  "install-host",
  "uninstall-host",
]);
