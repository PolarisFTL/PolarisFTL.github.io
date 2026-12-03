import type { SiteContent } from "../src/data/types";

export interface WorkspaceContent {
  content: SiteContent;
  revision: string;
}

export type PublishAuthentication =
  | { mode: "local" }
  | { mode: "token"; token: string };

export interface PublishPlan {
  repository: string;
  branch: string;
  login?: string;
  baseSha: string;
  snapshot: string;
  files: { path: string; kind: "add" | "update" }[];
  repositoryUrl: string;
  actionsUrl: string;
  siteUrl?: string;
}

export interface PublishResult {
  commitSha: string;
  commitUrl: string;
  actionsUrl: string;
  siteUrl?: string;
}

export async function request<T>(path: string, options?: {
  method: "PUT" | "POST";
  body: object;
  authentication?: PublishAuthentication;
}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  const authentication = options?.authentication;
  const body = authentication ? { ...options?.body, authMode: authentication.mode } : options?.body;

  if (options) headers.set("Content-Type", "application/json");
  if (authentication?.mode === "token") headers.set("Authorization", `Bearer ${authentication.token}`);

  const response = await fetch(`/api/${path}`, {
    method: options?.method ?? "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers,
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof data?.error === "string" ? data.error : "后台请求失败，请重试。");
  }
  if (data === null) throw new Error("后台返回格式无效。");
  return data as T;
}

export async function uploadAsset(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error("文件上限为 8 MB。");
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("无法读取此文件。"));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.readAsDataURL(file);
  });
  const { path } = await request<{ path: string }>("upload", { method: "POST", body: { data: encoded } });
  return path;
}
