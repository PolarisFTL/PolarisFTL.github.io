import { execFileSync } from "node:child_process";
import http from "node:http";
import { isIP } from "node:net";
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

function macSystemProxy() {
  if (process.platform !== "darwin") return undefined;

  try {
    const settings = execFileSync("/usr/sbin/scutil", ["--proxy"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
      maxBuffer: 32_768,
    });
    if (!/^ {2}HTTPSEnable\s*:\s*1\s*$/m.test(settings)) return undefined;
    const host = /^ {2}HTTPSProxy\s*:\s*(\S+)\s*$/m.exec(settings)?.[1] ?? "";
    const port = Number(/^ {2}HTTPSPort\s*:\s*(\d+)\s*$/m.exec(settings)?.[1]);
    const ipv6 = host.replace(/^\[|\]$/g, "");
    const authority = isIP(ipv6) === 6 ? `[${ipv6}]` : /^[A-Za-z0-9.-]+$/.test(host) ? host : "";
    if (!authority || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;

    const exceptions = /^ {2}ExceptionsList\s*:\s*<array> \{\r?\n([\s\S]*?)^ {2}\}/m.exec(settings)?.[1] ?? "";
    const bypass = [...exceptions.matchAll(/^\s*\d+\s*:\s*([A-Za-z0-9.*:/-]+)\s*$/gm)].map((entry) => entry[1]);
    return { proxy: proxyUrl(`http://${authority}:${port}`), bypass };
  } catch {
    return undefined;
  }
}

export function configureGitHubNetwork() {
  if (typeof http.setGlobalProxyFromEnv !== "function") return undefined;

  const configuredProxy = proxyUrl(process.env.https_proxy || process.env.HTTPS_PROXY) || windowsSystemProxy();
  const macProxy = configuredProxy ? undefined : macSystemProxy();
  const proxy = configuredProxy ?? macProxy?.proxy;
  if (!proxy) return undefined;

  const noProxy = [process.env.no_proxy ?? process.env.NO_PROXY, ...(macProxy?.bypass ?? []), "localhost", "127.0.0.1", "[::1]"]
    .filter(Boolean)
    .join(",");

  try {
    return http.setGlobalProxyFromEnv({ HTTPS_PROXY: proxy, NO_PROXY: noProxy });
  } catch {
    return undefined;
  }
}
