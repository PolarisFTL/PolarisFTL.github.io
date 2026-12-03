import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative } from "node:path";
import { validateSiteContent } from "../../src/data/validate.ts";
import { preparePublish, publishProject } from "./github.mjs";

const maxUpload = 8 * 1024 * 1024;
const maxContent = 2 * 1024 * 1024;
const assetTypes = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".ico": "image/x-icon",
};

function digest(data) {
  return createHash("sha256").update(data).digest("hex");
}

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function json(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request, limit) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw fail(415, "请求格式必须为 JSON。");
  }

  const limitValue = Number(request.headers["content-length"] ?? 0);
  if (limitValue > limit) {
    request.resume();
    throw fail(413, "请求体积超出限制。");
  }

  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw fail(413, "请求体积超出限制。");
    }
    chunks.push(chunk);
  }

  try {
    const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw fail(400, "无法读取请求中的 JSON。");
  }
}

function detectExtension(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return ".png";
  if (buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return ".jpg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return ".webp";
  if (buffer.toString("ascii", 0, 5) === "%PDF-") return ".pdf";
  throw fail(415, "请选择 PNG、JPEG、WebP 图片或 PDF。");
}

async function saveUpload(publicRoot, body) {
  if (typeof body.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) {
    throw fail(400, "文件编码无效。");
  }

  const bytes = Buffer.from(body.data, "base64");
  if (bytes.length > maxUpload) throw fail(413, "文件上限为 8 MB。");

  const extension = detectExtension(bytes);
  const folder = extension === ".pdf" ? "papers/uploads" : "images/uploads";
  const assetPath = `${folder}/${digest(bytes)}${extension}`;
  const file = join(publicRoot, assetPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: "wx" }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  return assetPath;
}

async function serveAsset(response, publicRoot, requestedPath) {
  const extension = extname(requestedPath).toLowerCase();
  const supportedPath = requestedPath === "favicon.ico"
    || /^(images|papers)\/(?:[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_ .-]*\/)*[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_ .-]*$/u.test(requestedPath);
  if (!supportedPath || !Object.hasOwn(assetTypes, extension)) {
    throw fail(400, "无效的媒体路径。");
  }

  const file = await realpath(join(publicRoot, requestedPath)).catch(() => {
    throw fail(404, "媒体文件不存在。");
  });
  const pathWithinRoot = relative(await realpath(publicRoot), file);
  if (isAbsolute(pathWithinRoot) || pathWithinRoot.startsWith("..")) throw fail(403, "媒体路径不在站点目录中。");
  const bytes = await readFile(file);
  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Type": assetTypes[extension],
    "X-Content-Type-Options": "nosniff",
  });
  response.end(bytes);
}

async function verifyAssets(publicRoot, content) {
  const paths = new Set([content.profile.portrait.src]);
  for (const paper of content.publications) {
    if (paper.image) {
      paths.add(paper.image.src);
      paths.add(paper.image.full);
    }
    for (const link of paper.links) {
      if (link.href.startsWith("papers/")) paths.add(link.href);
    }
  }

  const resolvedRoot = await realpath(publicRoot);
  for (const path of paths) {
    const file = await realpath(join(resolvedRoot, path)).catch(() => null);
    const within = file === null ? "" : relative(resolvedRoot, file);
    if (!file || !within || isAbsolute(within) || within.startsWith("..") || !(await stat(file)).isFile()) {
      throw fail(422, `找不到主页使用的素材：${path}。请上传文件或修正路径。`);
    }
  }
}


function tokenFrom(request) {
  const token = /^Bearer ([a-zA-Z0-9_\-]{10,512})$/.exec(request.headers.authorization ?? "")?.[1];
  if (!token) throw fail(401, "请输入此仓库的 GitHub 访问令牌。");
  return token;
}

export function registerAdminApi(projectRoot, port) {
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  const publicRoot = join(projectRoot, "public");
  const contentFile = join(projectRoot, "src", "data", "site-content.json");
  let writes = Promise.resolve();

  function serialize(change) {
    const operation = writes.then(change);
    writes = operation.catch(() => {});
    return operation;
  }

  async function load() {
    const source = await readFile(contentFile, "utf8");
    const content = validateSiteContent(JSON.parse(source.replace(/^\uFEFF/, "")));
    return { content, revision: digest(source) };
  }

  async function save(body) {
    const current = await load();
    if (body.revision !== current.revision) throw fail(409, "本地内容已变化。请复制当前草稿中要保留的内容，重新载入后再保存。");

    let content;
    try {
      content = validateSiteContent(body.content);
    } catch (error) {
      throw fail(422, error.message);
    }

    await verifyAssets(publicRoot, content);

    const source = JSON.stringify(content, null, 2) + "\n";
    const revision = digest(source);
    if (revision === current.revision) return { content, revision };

    const temp = `${contentFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, source, { flag: "wx" });
      await rename(temp, contentFile);
    } finally {
      await rm(temp, { force: true });
    }

    return { content, revision };
  }

  return async (request, response, next) => {
    const url = new URL(request.url ?? "/", origin);
    if (!url.pathname.startsWith("/api/")) return next();

    try {
      const remote = request.socket.remoteAddress;
      const originHeader = request.headers.origin;
      const isRead = request.method === "GET";
      if ((remote !== "127.0.0.1" && remote !== "::ffff:127.0.0.1")
          || request.headers.host !== host
          || (isRead ? originHeader && originHeader !== origin : originHeader !== origin)) {
        throw fail(403, "管理接口仅接受本地后台页面的请求。");
      }

      if (isRead && url.pathname === "/api/content") return json(response, 200, await load());
      if (isRead && url.pathname === "/api/asset") {
        await serveAsset(response, publicRoot, url.searchParams.get("path") ?? "");
        return;
      }

      if (request.method === "PUT" && url.pathname === "/api/content") {
        const body = await readJson(request, maxContent);
        return json(response, 200, await serialize(() => save(body)));
      }

      if (request.method === "POST" && url.pathname === "/api/upload") {
        const body = await readJson(request, Math.ceil(maxUpload * 4 / 3) + 1024);
        const path = await serialize(() => saveUpload(publicRoot, body));
        return json(response, 201, { path });
      }

      if (request.method === "POST" && url.pathname === "/api/github/check") {
        const token = tokenFrom(request);
        const { repository } = await readJson(request, 4096);
        return json(response, 200, await preparePublish(projectRoot, { repository, token }));
      }

      if (request.method === "POST" && url.pathname === "/api/github/publish") {
        const token = tokenFrom(request);
        const { repository, baseSha, snapshot } = await readJson(request, 4096);
        const result = await serialize(() => publishProject(projectRoot, { repository, token, baseSha, snapshot }));
        return json(response, 200, result);
      }

      throw fail(404, "未找到管理接口。");
    } catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
      if (!response.headersSent) json(response, status, { error: status === 500 && !error.status ? "后台无法完成此操作。请检查本地文件与网络后重试。" : error.message });
      else response.end();
    }
  };
}
