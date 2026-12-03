import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const rootFiles = [
  ".github/workflows/deploy.yml",
  ".gitignore",
  "index.html",
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.json",
  "vite.config.ts",
  "vite.admin.config.mjs",
];

const dataPath = "src/data/site-content.json";
const managedUpload = /^(?:images\/uploads\/[a-f0-9]{64}\.(?:png|jpg|webp)|papers\/uploads\/[a-f0-9]{64}\.pdf)$/;
const uploadDirectories = new Set(["public/images/uploads", "public/papers/uploads"]);
const sourceExtension = /\.(?:[cm]?js|jsx|ts|tsx|css|html|svg)$/i;
const publicExtension = /\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?|pdf)$/i;
const systemFolders = new Set(["node_modules", "dist", "dist-admin", "coverage", "tmp"]);
const allowedSegment = /^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_ .-]*$/u;
const gitSha = /^[a-f0-9]{40}$/;
const maxFiles = 300;
const maxFileSize = 8 * 1024 * 1024;
const maxTotalSize = 96 * 1024 * 1024;

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

function normalizeRepository(repository) {
  const name = typeof repository === "string" ? repository.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(name) || /\/(?:\.|\.\.)$/.test(name)) {
    throw error(400, "请输入 GitHub 仓库的 owner/repository 名称。");
  }
  return name;
}

function createClient(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{10,512}$/.test(token)) {
    throw error(400, "请输入有效的 GitHub 访问令牌。");
  }

  return async function request(path, { method = "GET", body } = {}) {
    let response;
    try {
      response = await fetch(`https://api.github.com${path}`, {
        method,
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw error(502, "暂时无法连接 GitHub。请检查网络后重试。");
    }

    if (!response.ok) {
      switch (response.status) {
        case 401: throw error(401, "GitHub 访问令牌无效或已过期。");
        case 403: throw error(403, "GitHub 拒绝了请求。请检查仓库权限、分支保护或 API 请求限额。");
        case 404: throw error(404, "GitHub 未找到目标资源，或令牌无法访问该仓库。");
        case 409: throw error(409, "GitHub 仓库状态发生冲突。请检查默认分支并重新预览。");
        case 422: throw error(422, "GitHub 拒绝了提交。请检查默认分支保护和工作流写入权限，并重新预览。");
        case 429: throw error(429, "GitHub API 请求过多。请稍后重试。");
        default: throw error(502, "GitHub 暂时无法完成请求。请稍后重新预览。");
      }
    }

    try {
      return await response.json();
    } catch {
      throw error(502, "GitHub 返回了无法读取的响应。请重新预览以核对仓库状态。");
    }
  };
}

function referencedUploads(value, result = new Set()) {
  if (typeof value === "string" && managedUpload.test(value)) result.add(value);
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) referencedUploads(child, result);
  }
  return result;
}

async function collectProject(projectRoot) {
  const files = [];
  let totalSize = 0;

  async function inspect(path) {
    try {
      const stats = await lstat(join(projectRoot, path));
      if (stats.isSymbolicLink()) throw error(400, `发布源包含符号链接：${path}`);
      return stats;
    } catch (cause) {
      if (cause.code === "ENOENT") throw error(400, `发布源缺少文件：${path}`);
      throw cause;
    }
  }

  async function add(path, stats) {
    if (!stats.isFile()) throw error(400, `发布源需要常规文件：${path}`);
    if (stats.size > maxFileSize) throw error(413, `发布文件超过 8 MiB：${path}`);
    const contents = await readFile(join(projectRoot, path));
    if (contents.length > maxFileSize) throw error(413, `发布文件超过 8 MiB：${path}`);
    totalSize += contents.length;
    if (files.length >= maxFiles || totalSize > maxTotalSize) {
      throw error(413, "发布源超过文件数量或总大小限制。");
    }
    const sha = createHash("sha1").update(`blob ${contents.length}\0`).update(contents).digest("hex");
    files.push({ path, contents, sha });
    return contents;
  }

  async function addFile(path) {
    return add(path, await inspect(path));
  }

  async function checkDirectory(path) {
    const stats = await inspect(path);
    if (!stats.isDirectory()) throw error(400, `发布源需要目录：${path}`);
  }

  async function walk(path, isPublic) {
    await checkDirectory(path);
    const names = await readdir(join(projectRoot, path));
    for (const name of names) {
      if (!allowedSegment.test(name) || name.endsWith(".") || name !== name.trim() || systemFolders.has(name.toLowerCase())) continue;
      const child = `${path}/${name}`;
      if (child === dataPath || uploadDirectories.has(child)) continue;
      const stats = await inspect(child);
      if (stats.isDirectory()) {
        await walk(child, isPublic);
      } else if ((isPublic ? publicExtension : sourceExtension).test(name)) {
        await add(child, stats);
      }
    }
  }

  const root = await lstat(projectRoot);
  if (!root.isDirectory() || root.isSymbolicLink()) throw error(400, "发布源目录无效。");
  for (const path of [".github", ".github/workflows", "src", "src/data"]) await checkDirectory(path);
  for (const path of rootFiles) await addFile(path);

  const data = await addFile(dataPath);
  let content;
  try {
    content = JSON.parse(data.toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw error(400, "无法读取站点内容 JSON。请先保存有效内容。");
  }

  for (const directory of ["src", "admin", "public"]) await walk(directory, directory === "public");
  for (const upload of referencedUploads(content)) {
    const [category, , filename] = upload.split("/");
    await checkDirectory(`public/${category}`);
    await checkDirectory(`public/${category}/uploads`);
    const contents = await addFile(`public/${upload}`);
    if (createHash("sha256").update(contents).digest("hex") !== filename.split(".")[0]) {
      throw error(409, `上传素材的内容已变化，请在编辑器中重新上传：${upload}`);
    }
  }
  return files.sort((left, right) => left.path.localeCompare(right.path, "en"));
}

function requireSha(sha) {
  if (typeof sha !== "string" || !gitSha.test(sha)) throw error(502, "GitHub 返回了无效的 Git 对象标识。");
  return sha;
}

async function readBranch(client, apiPath, branch) {
  const ref = branch.split("/").map(encodeURIComponent).join("/");
  let result;
  try {
    result = await client(`${apiPath}/git/ref/heads/${ref}`);
  } catch (cause) {
    if (cause.status === 404 || cause.status === 409) {
      throw error(409, "目标仓库需要已有一次提交的默认分支。请用 README 初始化仓库后再预览。");
    }
    throw cause;
  }
  if (result.ref !== `refs/heads/${branch}` || result.object?.type !== "commit") {
    throw error(409, "GitHub 未返回目标仓库的默认分支。请重新预览。");
  }
  return { ref, sha: requireSha(result.object.sha) };
}

async function remoteState(client, repository) {
  const apiPath = `/repos/${repository}`;
  const metadata = await client(apiPath);
  const canonical = normalizeRepository(metadata.full_name);
  if (canonical.toLowerCase() !== repository.toLowerCase()) throw error(409, "GitHub 返回的仓库与请求不符。");
  if (metadata.archived || metadata.disabled) throw error(409, "目标仓库当前无法写入。");
  if (metadata.permissions?.push === false) throw error(403, "当前账号没有该 GitHub 仓库的写入权限。");
  const branch = metadata.default_branch;
  if (typeof branch !== "string" || !branch) throw error(409, "目标 GitHub 仓库没有默认分支。");
  const { ref, sha: baseSha } = await readBranch(client, apiPath, branch);
  const commit = await client(`${apiPath}/git/commits/${baseSha}`);
  const baseTree = requireSha(commit.tree?.sha);
  const tree = await client(`${apiPath}/git/trees/${baseTree}?recursive=1`);
  if (!Array.isArray(tree.tree) || tree.truncated) {
    throw error(409, "GitHub 未返回完整的仓库文件树，无法核对发布改动。");
  }

  return {
    repository: canonical,
    apiPath,
    ref,
    branch,
    baseSha,
    baseTree,
    paths: new Map(tree.tree.map((item) => [item.path, item])),
    repositoryUrl: `https://github.com/${canonical}`,
    actionsUrl: `https://github.com/${canonical}/actions`,
  };
}

function comparePaths(localFiles, remote) {
  const changes = [];
  for (const file of localFiles) {
    const components = file.path.split("/");
    for (let length = 1; length < components.length; length += 1) {
      const folder = components.slice(0, length).join("/");
      const entry = remote.get(folder);
      if (entry && entry.type !== "tree") throw error(409, `仓库中有文件占用了目录路径：${folder}`);
    }
    const existing = remote.get(file.path);
    if (existing && (existing.type !== "blob" || !["100644", "100755"].includes(existing.mode))) {
      throw error(409, `仓库中的路径与发布文件类型冲突：${file.path}`);
    }
    if (existing?.sha !== file.sha) {
      changes.push({ ...file, kind: existing ? "update" : "add", mode: existing?.mode ?? "100644" });
    }
  }
  return changes;
}

async function inspectPublication(projectRoot, client, repository) {
  const normalized = normalizeRepository(repository);
  const [files, state] = await Promise.all([collectProject(projectRoot), remoteState(client, normalized)]);
  const snapshot = createHash("sha256").update(JSON.stringify({
    repository: state.repository,
    branch: state.branch,
    baseSha: state.baseSha,
    files: files.map(({ path, contents }) => [path, createHash("sha256").update(contents).digest("hex")]),
  })).digest("hex");
  return { ...state, snapshot, changes: comparePaths(files, state.paths) };
}

async function getSiteUrl(client, apiPath) {
  try {
    const { html_url: href } = await client(`${apiPath}/pages`);
    if (typeof href === "string" && new URL(href).protocol === "https:") return { siteUrl: href };
  } catch {
    // A Pages site or permission to read it is optional.
  }
  return {};
}

export async function preparePublish(projectRoot, { repository, token }) {
  const client = createClient(token);
  const state = await inspectPublication(projectRoot, client, repository);
  return {
    repository: state.repository,
    branch: state.branch,
    baseSha: state.baseSha,
    snapshot: state.snapshot,
    files: state.changes.map(({ path, kind }) => ({ path, kind })),
    repositoryUrl: state.repositoryUrl,
    actionsUrl: state.actionsUrl,
    ...await getSiteUrl(client, state.apiPath),
  };
}

export async function publishProject(projectRoot, { repository, token, baseSha, snapshot }) {
  if (typeof baseSha !== "string" || !gitSha.test(baseSha) || typeof snapshot !== "string" || !/^[a-f0-9]{64}$/.test(snapshot)) {
    throw error(400, "请先预览本次 GitHub 上传的文件改动。");
  }
  const client = createClient(token);
  const state = await inspectPublication(projectRoot, client, repository);
  if (state.baseSha !== baseSha || state.snapshot !== snapshot) {
    throw error(409, "本地文件或 GitHub 默认分支已更新。请重新预览后再上传。");
  }
  if (state.changes.length === 0) throw error(409, "GitHub 仓库已包含这份网站内容，无需上传。");

  const tree = [];
  const blobShas = new Set([...state.paths.values()].filter(({ type }) => type === "blob").map(({ sha }) => sha));
  for (const file of state.changes) {
    if (!blobShas.has(file.sha)) {
      const blob = await client(`${state.apiPath}/git/blobs`, {
        method: "POST",
        body: { content: file.contents.toString("base64"), encoding: "base64" },
      });
      if (blob.sha !== file.sha) throw error(502, "GitHub 返回的文件校验值与本地文件不符。");
      blobShas.add(blob.sha);
    }
    tree.push({ path: file.path, mode: file.mode, type: "blob", sha: file.sha });
  }

  const nextTree = await client(`${state.apiPath}/git/trees`, {
    method: "POST",
    body: { base_tree: state.baseTree, tree },
  });
  const commit = await client(`${state.apiPath}/git/commits`, {
    method: "POST",
    body: { message: "Update academic homepage", tree: requireSha(nextTree.sha), parents: [baseSha] },
  });
  const commitSha = requireSha(commit.sha);

  const current = await client(state.apiPath);
  if (current.default_branch !== state.branch || (await readBranch(client, state.apiPath, state.branch)).sha !== baseSha) {
    throw error(409, "GitHub 默认分支已更新。请重新预览后再上传。");
  }
  await client(`${state.apiPath}/git/refs/heads/${state.ref}`, {
    method: "PATCH",
    body: { sha: commitSha, force: false },
  });

  return {
    commitSha,
    commitUrl: `${state.repositoryUrl}/commit/${commitSha}`,
    actionsUrl: state.actionsUrl,
    ...await getSiteUrl(client, state.apiPath),
  };
}
