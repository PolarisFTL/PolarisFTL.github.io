import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { SiteContent } from "../src/data/types";
import { Editors } from "./Editors";
import { GitHubPublish } from "./GitHubPublish";
import { request, uploadAsset, type WorkspaceContent } from "./api";
import "./style.css";

type Section = keyof SiteContent | "publish";

const sections: { id: Section; title: string; description: string }[] = [
  { id: "profile", title: "个人资料", description: "维护首页头像、Biography、联系方式和学术账号。" },
  { id: "publications", title: "论文", description: "添加或删除论文，维护作者、发表状态、链接和图示。" },
  { id: "news", title: "学术动态", description: "用月份和简短文字记录学术动态，也可以关联论文。" },
  { id: "education", title: "教育经历", description: "维护学校、时间和学位信息。条目按表单顺序显示。" },
  { id: "awards", title: "荣誉与奖项", description: "记录奖项的名称、月份和授予单位。" },
  { id: "services", title: "学术服务", description: "维护会议和期刊审稿记录。" },
  { id: "publish", title: "GitHub 发布", description: "将当前本地主页提交到目标仓库。" },
];

function Admin() {
  const [section, setSection] = useState<Section>("profile");
  const [workspace, setWorkspace] = useState<WorkspaceContent>();
  const [draft, setDraft] = useState<SiteContent>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = Boolean(draft && workspace && JSON.stringify(draft) !== JSON.stringify(workspace.content));
  const current = sections.find(({ id }) => id === section)!;

  async function load() {
    setLoading(true);
    setError("");

    try {
      const stored = await request<WorkspaceContent>("content");
      setWorkspace(stored);
      setDraft(stored.content);
    } catch (error) {
      setError(error instanceof Error ? error.message : "无法打开本地主页内容。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  async function save() {
    if (!draft || !workspace || saving) return;
    const submitted = draft;
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const stored = await request<WorkspaceContent>("content", {
        method: "PUT",
        body: { content: submitted, revision: workspace.revision },
      });
      setWorkspace(stored);
      setDraft((value) => value === submitted ? stored.content : value);
      setNotice("已保存到本地，可打开主页预览。");
    } catch (error) {
      setError(error instanceof Error ? error.message : "保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-app">
      <header className="admin-topbar">
        <div className="admin-topbar-inner">
          <div className="admin-brand"><span aria-hidden="true">TF</span><strong>学术主页管理</strong></div>
          <div className="admin-toolbar">
            <a href="http://127.0.0.1:5173/" target="_blank" rel="noopener noreferrer">预览主页</a>
            <button className="admin-button primary" type="button" onClick={save} disabled={!dirty || saving}>{saving ? "正在保存…" : "保存到本地"}</button>
          </div>
        </div>
      </header>
      <div className="admin-layout">
        <nav className="admin-nav" aria-label="内容管理">
          {sections.map(({ id, title }) => (
            <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}>
              {title}
            </button>
          ))}
          <div className="local-workspace"><span aria-hidden="true" />本地工作区</div>
        </nav>
        <main className="admin-content">
          <div className="admin-page-heading">
            <div>
              <h1>{current.title}</h1>
              <p>{current.description}</p>
            </div>
            {workspace && <span className={dirty ? "admin-status dirty" : "admin-status"} role="status">{dirty ? "有未保存修改" : "本地内容已保存"}</span>}
          </div>
          {error && <p className="admin-alert error" role="alert">{error}</p>}
          {notice && <p className="admin-alert" role="status">{notice}</p>}
          {loading && <p role="status">正在读取主页内容…</p>}
          {!loading && !workspace && <button className="admin-button" type="button" onClick={load}>重新载入</button>}
          {workspace && draft && (
            section === "publish"
              ? <GitHubPublish dirty={dirty} revision={workspace.revision} siteUrl={draft.profile.siteUrl} />
              : <fieldset className="admin-editors" disabled={saving}>
                <Editors
                  section={section}
                  content={draft}
                  onChange={(content) => { setDraft(content); setError(""); setNotice(""); }}
                  onUpload={uploadAsset}
                />
              </fieldset>
          )}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Admin />);
