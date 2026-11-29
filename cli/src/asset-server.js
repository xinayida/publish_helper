import fs from "node:fs";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { once } from "node:events";

function applyHeaders(response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
  response.setHeader(
    "Access-Control-Expose-Headers",
    "Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag",
  );
  response.setHeader("Access-Control-Allow-Private-Network", "true");
  response.setHeader("Cache-Control", "no-store, max-age=0");
  response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

function sendEmpty(response, status, headers = {}) {
  response.writeHead(status, { "Content-Length": "0", ...headers });
  response.end();
}

export function parseByteRange(header, size) {
  if (header === undefined) return null;
  if (typeof header !== "string" || !header.startsWith("bytes=") || header.includes(",")) {
    return { invalid: true };
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]) || size === 0) return { invalid: true };

  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
      return { invalid: true };
    }
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

function routeFor(token, index, name) {
  return `/v1/assets/${token}/${index}/${encodeURIComponent(name)}`;
}

export async function startAssetServer(
  assets,
  { host = "127.0.0.1", token = randomBytes(32).toString("hex") } = {},
) {
  if (host !== "127.0.0.1") throw new TypeError("Asset server must bind to 127.0.0.1");
  if (!/^[a-f0-9]{32,}$/i.test(token)) throw new TypeError("Asset token is too short");

  const routes = new Map();
  assets.forEach((asset, index) => routes.set(routeFor(token, index, asset.name), asset));

  const server = http.createServer(async (request, response) => {
    applyHeaders(response);
    const pathname = String(request.url || "").split("?", 1)[0];
    const asset = routes.get(pathname);
    if (!asset) {
      sendEmpty(response, 404);
      return;
    }
    if (request.method === "OPTIONS") {
      sendEmpty(response, 204);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendEmpty(response, 405, { Allow: "GET, HEAD, OPTIONS" });
      return;
    }

    let stat;
    try {
      stat = await fs.promises.stat(asset.path);
    } catch {
      sendEmpty(response, 404);
      return;
    }
    if (!stat.isFile() || stat.size !== asset.size) {
      sendEmpty(response, 409);
      return;
    }

    const range = parseByteRange(request.headers.range, asset.size);
    if (range?.invalid) {
      sendEmpty(response, 416, { "Content-Range": `bytes */${asset.size}` });
      return;
    }

    const start = range ? range.start : 0;
    const end = range ? range.end : Math.max(0, asset.size - 1);
    const length = asset.size === 0 ? 0 : end - start + 1;
    response.writeHead(range ? 206 : 200, {
      "Accept-Ranges": "bytes",
      "Content-Length": String(length),
      "Content-Type": asset.type,
      ETag: `"sha256-${asset.sha256}"`,
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${asset.size}` } : {}),
    });

    if (request.method === "HEAD" || asset.size === 0) {
      response.end();
      return;
    }

    const stream = fs.createReadStream(asset.path, { start, end });
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  });

  server.on("clientError", (_err, socket) => socket.destroy());
  server.listen(0, host);
  await once(server, "listening");
  const { port } = server.address();
  const baseUrl = `http://${host}:${port}`;

  const transportAssets = assets.map((asset, index) => ({
    role: asset.role,
    name: asset.name,
    type: asset.type,
    size: asset.size,
    sha256: asset.sha256,
    // 本地路径随素材透传给扩展，供发布历史仅记录路径而不复制文件
    path: asset.path,
    blobUrl: `${baseUrl}${routeFor(token, index, asset.name)}`,
  }));

  let closed = false;
  return {
    host,
    port,
    transportAssets,
    async close() {
      if (closed) return;
      closed = true;
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
      });
    },
  };
}
