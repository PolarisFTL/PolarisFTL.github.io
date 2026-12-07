import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const rootFiles = [
  ".github/workflows/deploy.yml",
  ".gitignore",
  "index.html",
  "package.json",
  "pnpm-lock.yaml",
  "scripts/refresh-visitor-activity.mjs",
  "tsconfig.json",
  "vite.config.ts",
  "vite.admin.config.mjs",
];

const dataPath = "src/data/site-content.json";
const managedUpload = /^(?:images\/uploads\/[a-f0-9]{64}\.(?:png|jpg|webp)|papers\/uploads\/[a-f0-9]{64}\.pdf)$/;
const uploadDirectories = new Set(["public/images/uploads", "public/papers/uploads"]);
const sourceExtension = /\.(?:[cm]?js|jsx|ts|tsx|css|html|svg)$/i;
const publicExtension = /\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?|pdf)$/i;
const textExtension = /\.(?:[cm]?js|jsx|ts|tsx|css|html|json|ya?ml|svg)$/i;
const systemFolders = new Set(["node_modules", "dist", "dist-admin", "coverage", "tmp"]);
const allowedSegment = /^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_ .-]*$/u;
const gitSha = /^[a-f0-9]{40}$/;
const maxFiles = 300;
const maxFileSize = 8 * 1024 * 1024;
const maxTotalSize = 96 * 1024 * 1024;
const transientNetworkErrors = new Set([
  "ECONNREFUSED", "ECONNRESET", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
]);

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

export function normalizeRepository(repository) {
  const name = typeof repository === "string" ? repository.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(name) || /\/(?:\.|\.\.)$/.test(name)) {
    throw error(400, "请输入 GitHub 仓库的 owner/repository 名称。");
  }
  return name;
}

function rateLimitFailure(headers) {
  const retryAfter = headers.get("retry-after") ?? "";
  const resetAt = headers.get("x-ratelimit-reset") ?? "";
  let seconds = 0;
  if (/^\d{1,8}$/.test(retryAfter)) {
    seconds = Number(retryAfter);
  } else if (headers.get("x-ratelimit-remaining") === "0" && /^\d{1,12}$/.test(resetAt)) {
    seconds = Math.ceil(Number(resetAt) - Date.now() / 1000);
  }
  if (seconds > 0 && seconds < 60) return error(429, `GitHub API 达到请求限额。请等待 ${seconds} 秒后重试。`);
  const wait = seconds >= 60 ? `约 ${Math.ceil(seconds / 60)} 分钟` : "至少 1 分钟";
  return error(429, `GitHub API 达到请求限额。请等待${wait}后重试。`);
}

async function githubFailure(response, path, method, updatesWorkflow) {
  const { status, headers } = response;
  if (status === 401) return error(401, "GitHub 登录凭据无效或已过期。请重新登录或更新访问令牌。");
  if (status === 429 || (status === 403 && (headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0"))) {
    return rateLimitFailure(headers);
  }
  if (![403, 404, 409, 422].includes(status)) {
    return error(502, "GitHub 暂时无法完成请求。请稍后重新预览。");
  }

  const payload = await response.json().catch(() => null);
  const messages = [payload?.message];
  if (Array.isArray(payload?.errors)) {
    for (const entry of payload.errors.slice(0, 10)) {
      messages.push(typeof entry === "string" ? entry : entry?.message, entry?.code);
    }
  }
  // GitHub response content is used for classification only, never shown to the user.
  const detail = messages.filter((message) => typeof message === "string").map((message) => message.slice(0, 1000)).join(" ");
  const repoEndpoint = /^\/repos\/[^/]+\/[^/]+$/.test(path);
  const refRead = path.includes("/git/ref/heads/");
  const ssoHeader = headers.get("x-github-sso") ?? "";

  if (status === 403 && /\brate limits?\b|\babuse detection\b/i.test(detail)) return rateLimitFailure(headers);
  if (/^(?:required|partial-results)\b/i.test(ssoHeader) || /\bSAML\b|single sign-on/i.test(detail)) {
    return error(403, "仓库所属组织要求 SAML 单点登录（SSO）。请登录该组织并按组织规则授权此凭据，再重新检查仓库。");
  }
  if (/\bGH00[6-8]\b|\bGH013\b|protected branch|branch protection|repository rule|ruleset|through a pull request|required status checks/i.test(detail)) {
    return error(403, "GitHub 的分支保护或仓库规则阻止了直接提交。请查看仓库的 Settings → Rules，并按仓库要求通过 Pull Request 或满足检查后再更新默认分支。");
  }
  if (/(?:workflow scope|workflows? permission|workflows? write)|refus\w+[^\r\n]*\bworkflow\b/i.test(detail)) {
    return error(403, "GitHub 拒绝更新工作流。请在令牌中授权此仓库，并启用 Workflows: Read and write。旧版令牌需要 workflow scope。");
  }
  if (/non-fast-forward|not a fast[- ]forward/i.test(detail)) {
    return error(409, "GitHub 默认分支有新的提交。请重新预览后再上传。");
  }
  if (/git repository is empty|empty repository/i.test(detail)) {
    return error(409, "目标仓库尚无提交。请用 README 初始化默认分支后再预览。");
  }

  if (status === 404) {
    if (refRead) {
      return error(404, "GitHub 未返回默认分支。请确认分支已有提交，且凭据已授权此仓库的 Contents 权限。空仓库可先用 README 初始化。");
    }
    if (repoEndpoint) {
      return error(404, "GitHub 未找到仓库或隐藏了无权访问的仓库。请核对 owner/repository。若使用细粒度令牌，请选择正确的资源所有者并将此仓库加入授权范围。");
    }
    if (path === "/user") return error(404, "GitHub 未返回登录账号。请重新登录 GitHub 后重试。");
    return error(404, "GitHub 未找到请求的资源，或凭据没有访问权限。请确认目标仓库授权和 Contents 权限，并重新预览。");
  }
  if (status === 409) return error(409, "GitHub 仓库状态发生冲突。请检查默认分支并重新预览。");

  if (path === "/user") return error(status, "GitHub 无法读取当前登录账号。请重新登录 GitHub 后重试。");
  if (method === "GET") {
    if (repoEndpoint) {
      return error(status, "GitHub 拒绝读取目标仓库。请确认账号有访问权限。若使用细粒度令牌，请检查资源所有者并将此仓库加入授权范围。");
    }
    return error(status, "GitHub 拒绝读取目标仓库。请确认账号的仓库权限，以及凭据已授权此仓库。读取代码需要 Contents: Read。");
  }
  const workflow = updatesWorkflow ? "本次更新工作流，还需要 Workflows: Read and write。" : "";
  if (status === 403 || /resource not accessible|insufficient permission/i.test(detail)) {
    return error(status, `GitHub 拒绝写入。请确认凭据已授权此仓库，并启用 Contents: Read and write。${workflow}`);
  }
  return error(422, `GitHub 没有接受提交请求。请检查默认分支规则和 Contents: Read and write 权限，并重新预览。${workflow}`);
}

function createClient(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{10,512}$/.test(token)) {
    throw error(400, "请输入有效的 GitHub 访问令牌。");
  }

  return async function request(path, { method = "GET", body, updatesWorkflow = false } = {}) {
    let response;
    const attempts = method === "GET" ? 3 : 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        response = await fetch(`https://api.github.com${path}`, {
          method,
          redirect: "error",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
            Connection: "close",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(method === "GET" ? 8_000 : 20_000),
        });
        break;
      } catch (cause) {
        const temporary = cause.name === "TimeoutError"
          || transientNetworkErrors.has(cause.cause?.code ?? cause.code);
        if (attempt === attempts || !temporary) {
          const message = method === "GET"
            ? "后台无法连接 GitHub。请确认网络与系统代理可用，再检查仓库。"
            : "提交时与 GitHub 的连接中断。请重新检查仓库与变更，确认远端状态。";
          throw error(502, message);
        }
        await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
      }
    }

    if (!response.ok) throw await githubFailure(response, path, method, updatesWorkflow);

    try {
      return await response.json();
    } catch {
      throw error(502, "GitHub 返回了无法读取的响应。请重新预览以核对仓库状态。");
    }
  };
}

export async function verifyGitHubAccount(token, repository) {
  const [owner] = normalizeRepository(repository).split("/");
  const account = await createClient(token)("/user");
  const login = account?.login;
  if (typeof login !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(login)) {
    throw error(502, "GitHub 返回了无效的登录账号。请重新登录后重试。");
  }
  if (login.toLowerCase() !== owner.toLowerCase()) {
    throw error(403, `本机 GitHub 登录账号为 ${login}，与仓库所有者 ${owner} 不一致。请切换本机登录账号，或使用有权访问仓库的令牌。`);
  }
  return login;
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
    const source = await readFile(join(projectRoot, path));
    if (source.length > maxFileSize) throw error(413, `发布文件超过 8 MiB：${path}`);
    const contents = path === ".gitignore" || textExtension.test(path)
      ? Buffer.from(source.toString("utf8").replace(/\r\n/g, "\n"))
      : source;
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
  for (const path of [".github", ".github/workflows", "scripts", "src", "src/data"]) await checkDirectory(path);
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
  const result = await client(`${apiPath}/git/ref/heads/${ref}`);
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
  if (typeof branch !== "string" || !branch) throw error(409, "目标 GitHub 仓库没有默认分支。空仓库可先用 README 初始化。");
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

  const updatesWorkflow = state.changes.some(({ path }) => path.startsWith(".github/workflows/"));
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
    updatesWorkflow,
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
    updatesWorkflow,
    body: { sha: commitSha, force: false },
  });

  return {
    commitSha,
    commitUrl: `${state.repositoryUrl}/commit/${commitSha}`,
    actionsUrl: state.actionsUrl,
    ...await getSiteUrl(client, state.apiPath),
  };
}
