import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { normalizeRepository, verifyGitHubAccount } from "./github.mjs";

function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readLocalCredential(owner) {
  return new Promise((resolve, reject) => {
    const installedGit = join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe");
    const git = process.platform === "win32" && existsSync(installedGit) ? installedGit : "git";
    const child = execFile(git, [
      "-c", "credential.interactive=false",
      "-c", "credential.helper=",
      "-c", "credential.helper=manager",
      "credential", "fill",
    ], {
      cwd: homedir(),
      env: { ...process.env, GCM_INTERACTIVE: "Never", GIT_TERMINAL_PROMPT: "0" },
      timeout: 6000,
      maxBuffer: 32_768,
      windowsHide: true,
    }, (failure, stdout) => {
      const credential = /^password=([a-zA-Z0-9_-]{10,512})\r?$/m.exec(stdout)?.[1];
      if (failure || !credential) {
        reject(authError(401, "本机没有可用的 GitHub 登录。请选择访问令牌，或先在 Git Credential Manager 中登录。"));
        return;
      }
      resolve(credential);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(`protocol=https\nhost=github.com\nusername=${owner}\n\n`);
  });
}

export async function githubCredentials(request, body) {
  const repository = normalizeRepository(body.repository);
  if (body.authMode === "local") {
    const token = await readLocalCredential(repository.split("/")[0]);
    const login = await verifyGitHubAccount(token, repository);
    return { repository, token, login };
  }

  if (body.authMode !== undefined && body.authMode !== "token") throw authError(400, "请选择 GitHub 登录方式。");
  const token = /^Bearer ([a-zA-Z0-9_-]{10,512})$/.exec(request.headers.authorization ?? "")?.[1];
  if (!token) throw authError(401, "请输入此仓库的 GitHub 访问令牌。");
  return { repository, token };
}
