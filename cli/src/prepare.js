import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { EXIT_CODES } from "./constants.js";
import { CliError } from "./errors.js";
import { validateShortVideoTask } from "./shared/validate.js";

const execFileAsync = promisify(execFile);

const MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function inferMime(filePath, explicitType) {
  if (explicitType && typeof explicitType === "string") return explicitType;
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

async function inspectLocalAsset(asset, index) {
  const filePath = asset.path;
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    throw new CliError("INVALID_ASSET_PATH", `assets[${index}].path 必须是绝对路径`, {
      exitCode: EXIT_CODES.INPUT,
    });
  }
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    throw new CliError("ASSET_NOT_FOUND", `找不到素材文件: ${filePath}`, {
      exitCode: EXIT_CODES.INPUT,
    });
  }
  if (!stat.isFile()) {
    throw new CliError("INVALID_ASSET", `素材路径不是普通文件: ${filePath}`, {
      exitCode: EXIT_CODES.INPUT,
    });
  }

  const hash = createHash("sha256");
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", resolve);
    stream.on("error", reject);
  });

  return {
    role: asset.role || "video",
    name: asset.name || path.basename(filePath),
    type: inferMime(filePath, asset.type),
    size: stat.size,
    sha256: hash.digest("hex"),
    path: filePath,
  };
}

async function tryExtractAutoCovers(videoPath, existingRoles) {
  if (existingRoles.has("cover") && existingRoles.has("horizontalCover")) {
    return [];
  }
  const outDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "ph-cover-"));
  const coverPath = path.join(outDir, "auto-cover.jpg");

  const extractAt = async (ss) => {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-ss", ss, "-i", videoPath, "-vframes", "1", "-q:v", "2", coverPath],
      { timeout: 15_000 },
    );
    const stat = await fs.promises.stat(coverPath);
    return stat.isFile() && stat.size > 0;
  };

  let extracted = false;
  try {
    extracted = await extractAt("00:00:01");
  } catch {
    try {
      extracted = await extractAt("00:00:00");
    } catch {
      extracted = false;
    }
  }

  if (!extracted) {
    await fs.promises.rm(outDir, { recursive: true, force: true }).catch(() => {});
    return [];
  }

  const generated = [];
  if (!existingRoles.has("cover")) {
    generated.push({ role: "cover", path: coverPath, name: "auto-cover.jpg", type: "image/jpeg" });
  }
  if (!existingRoles.has("horizontalCover")) {
    generated.push({
      role: "horizontalCover",
      path: coverPath,
      name: "auto-horizontal-cover.jpg",
      type: "image/jpeg",
    });
  }
  return generated;
}

export async function prepareTaskInput(rawInput, { modeOverride } = {}) {
  const candidate = { ...rawInput };
  if (modeOverride) candidate.mode = modeOverride;
  const normalized = validateShortVideoTask(candidate, { requireAssets: true });
  const requestId = normalized.requestId || randomUUID();

  const existingRoles = new Set(normalized.assets.map((a) => a.role || "video"));
  const videoAsset = normalized.assets.find((a) => (a.role || "video") === "video");
  const autoCovers = videoAsset ? await tryExtractAutoCovers(videoAsset.path, existingRoles) : [];
  const allAssets = [...normalized.assets, ...autoCovers];

  const assets = await Promise.all(allAssets.map((asset, i) => inspectLocalAsset(asset, i)));

  return {
    requestId,
    mode: normalized.mode,
    ...(normalized.sequential === undefined ? {} : { sequential: normalized.sequential }),
    platforms: normalized.platforms,
    data: normalized.data,
    assets,
  };
}
