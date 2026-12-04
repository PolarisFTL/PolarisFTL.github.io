import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { normalizeRepository, verifyGitHubAccount } from "./github.mjs";

function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

function credentialCommand(executable, args, cwd, env, input) {
  return new Promise((resolve) => {
    const child = execFile(executable, args, {
      cwd,
      env,
      timeout: 6000,
      maxBuffer: 32_768,
      windowsHide: true,
    }, (failure, stdout) => resolve(failure ? "" : stdout));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function readGitCredential(git, owner, helpers, cwd, env, repository) {
  const path = repository ? `path=${repository}.git\n` : "";
  const credential = await credentialCommand(git, [
    "-c", "credential.interactive=false",
    "-c", "credential.helper=",
    ...helpers.flatMap((helper) => ["-c", `credential.helper=${helper}`]),
    "credential", "fill",
  ], cwd, { ...env, GCM_INTERACTIVE: "Never", GIT_TERMINAL_PROMPT: "0" }, `protocol=https\nhost=github.com\nusername=${owner}\n${path}\n`);
  return /^password=([a-zA-Z0-9_-]{10,512})\r?$/m.exec(credential)?.[1];
}

async function readMacCredential(owner, repository) {
  const env = { ...process.env };
  for (const name of ["GH_TOKEN", "GITHUB_TOKEN", "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS"]) {
    delete env[name];
  }
  env.PATH = [env.PATH, "/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin", "/bin"].filter(Boolean).join(":");
  env.GH_PROMPT_DISABLED = "1";
  env.GH_NO_UPDATE_NOTIFIER = "1";
  env.GIT_ASKPASS = "/usr/bin/false";
  env.SSH_ASKPASS = "/usr/bin/false";

  const ghArgs = ["auth", "token", "--hostname", "github.com"];
  const token = (await credentialCommand("gh", [...ghArgs, "--user", owner], "/", env)).trim();
  if (/^[a-zA-Z0-9_-]{10,512}$/.test(token)) return token;

  const credential = await readGitCredential("git", owner, ["osxkeychain", "manager"], "/", env, repository);
  if (credential) return credential;

  // GitHub CLI may store the owner with different capitalization. The API still verifies the active account.
  const activeToken = (await credentialCommand("gh", ghArgs, "/", env)).trim();
  if (/^[a-zA-Z0-9_-]{10,512}$/.test(activeToken)) return activeToken;
  throw authError(401, "macOS 上没有找到此 GitHub 账号的登录凭据。可在终端运行 gh auth login，也可以直接填写访问令牌。");
}

async function readLocalCredential(repository) {
  const [owner] = repository.split("/");
  if (process.platform === "darwin") return readMacCredential(owner, repository);

  const installedGit = join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe");
  const git = process.platform === "win32" && existsSync(installedGit) ? installedGit : "git";
  const credential = await readGitCredential(git, owner, ["manager"], homedir(), process.env);
  if (credential) return credential;
  throw authError(401, "本机没有可用的 GitHub 登录。请选择访问令牌，或先在 Git Credential Manager 中登录。");
}

export async function githubCredentials(request, body) {
  const repository = normalizeRepository(body.repository);
  if (body.authMode === "local") {
    const token = await readLocalCredential(repository);
    const login = await verifyGitHubAccount(token, repository);
    return { repository, token, login };
  }

  if (body.authMode !== undefined && body.authMode !== "token") throw authError(400, "请选择 GitHub 登录方式。");
  const token = /^Bearer ([a-zA-Z0-9_-]{10,512})$/.exec(request.headers.authorization ?? "")?.[1];
  if (!token) throw authError(401, "请输入此仓库的 GitHub 访问令牌。");
  return { repository, token };
}
