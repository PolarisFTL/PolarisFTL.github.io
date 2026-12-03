import { execFileSync } from "node:child_process";
import http from "node:http";
import { join } from "node:path";

function proxyUrl(value) {
  if (!value) return undefined;
  try {
    const proxy = new URL(value);
    return ["http:", "https:"].includes(proxy.protocol) ? proxy.href : undefined;
  } catch {
    return undefined;
  }
}

function windowsSystemProxy() {
  if (process.platform !== "win32") return undefined;

  const command = [
    "$github = [uri]'https://api.github.com/'",
    "$proxy = [System.Net.WebRequest]::GetSystemWebProxy().GetProxy($github)",
    'if ($proxy -and $proxy -ne $github) { [Console]::WriteLine($proxy.AbsoluteUri) }',
  ].join("; ");

  try {
    const powershell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const value = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", command], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
      windowsHide: true,
    }).trim();
    return proxyUrl(value);
  } catch {
    return undefined;
  }
}

export function configureGitHubNetwork() {
  if (typeof http.setGlobalProxyFromEnv !== "function") return undefined;

  const proxy = proxyUrl(process.env.https_proxy || process.env.HTTPS_PROXY) || windowsSystemProxy();
  if (!proxy) return undefined;

  const noProxy = [process.env.no_proxy ?? process.env.NO_PROXY, "localhost", "127.0.0.1", "[::1]"]
    .filter(Boolean)
    .join(",");

  try {
    return http.setGlobalProxyFromEnv({ HTTPS_PROXY: proxy, NO_PROXY: noProxy });
  } catch {
    return undefined;
  }
}
