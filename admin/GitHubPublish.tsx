import { useState, type FormEvent } from "react";
import { request, type PublishAuthentication, type PublishPlan, type PublishResult } from "./api";

type AuthMode = PublishAuthentication["mode"];

export function GitHubPublish({ dirty, revision, siteUrl }: { dirty: boolean; revision: string; siteUrl: string }) {
  const [repository, setRepository] = useState("PolarisFTL/PolarisFTL.github.io");
  const [authMode, setAuthMode] = useState<AuthMode>("local");
  const [token, setToken] = useState("");
  const [checked, setChecked] = useState<{ plan: PublishPlan; revision: string; authMode: AuthMode }>();
  const [result, setResult] = useState<PublishResult>();
  const [busy, setBusy] = useState<"checking" | "publishing">();
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const plan = checked?.revision === revision && checked.authMode === authMode && !dirty ? checked.plan : undefined;
  const authentication: PublishAuthentication = authMode === "token"
    ? { mode: "token", token: token.trim() }
    : { mode: "local" };
  const canCheck = !dirty && !busy && Boolean(repository.trim())
    && (authentication.mode === "local" || Boolean(authentication.token));

  function resetPreview() {
    setChecked(undefined);
    setConfirmed(false);
    setResult(undefined);
    setError("");
  }

  function changeAuthMode(next: AuthMode) {
    setAuthMode(next);
    setToken("");
    resetPreview();
  }

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCheck) return;
    resetPreview();
    setBusy("checking");

    try {
      const plan = await request<PublishPlan>("github/check", {
        method: "POST",
        body: { repository: repository.trim() },
        authentication,
      });
      setChecked({ plan, revision, authMode });
    } catch (error) {
      setError(error instanceof Error ? error.message : "无法连接 GitHub。");
    } finally {
      setBusy(undefined);
    }
  }

  async function publish() {
    if (!plan || !confirmed || !canCheck || !plan.files.length) return;
    setBusy("publishing");
    setError("");

    try {
      const published = await request<PublishResult>("github/publish", {
        method: "POST",
        body: { repository: plan.repository, baseSha: plan.baseSha, snapshot: plan.snapshot },
        authentication,
      });
      setResult(published);
      setChecked(undefined);
      setConfirmed(false);
      setToken("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "提交失败，请重新检查仓库。");
      setChecked(undefined);
      setConfirmed(false);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <form className="admin-panel publish-panel" onSubmit={check}>
        <div className="panel-heading">
          <h2>发布到 GitHub</h2>
          <p>检查仓库后，你可以审阅文件清单并将已保存的主页提交到默认分支。</p>
        </div>
        <div className="editor-grid">
          <label className="editor-field">
            <span>目标仓库</span>
            <input value={repository} onChange={(event) => { setRepository(event.target.value); resetPreview(); }} required autoComplete="off" spellCheck={false} disabled={Boolean(busy)} />
            <small>格式为 owner/repository</small>
          </label>
          <label className="editor-field">
            <span>登录方式</span>
            <select
              value={authMode}
              onChange={(event) => changeAuthMode(event.target.value === "token" ? "token" : "local")}
              disabled={Boolean(busy)}
            >
              <option value="local">使用本机 GitHub 登录</option>
              <option value="token">使用 GitHub 访问令牌</option>
            </select>
            {authMode === "local" && <small>使用这台电脑上已有的 GitHub 登录。</small>}
          </label>
          {authMode === "token" && (
            <label className="editor-field editor-wide">
              <span>GitHub 访问令牌</span>
              <input type="password" value={token} onChange={(event) => { setToken(event.target.value); resetPreview(); }} required autoComplete="off" disabled={Boolean(busy)} />
              <small>令牌须授权当前填写的目标仓库，仅在此页面会话使用。</small>
            </label>
          )}
        </div>
        <details className="publish-help">
          <summary>首次配置</summary>
          <ol>
            {authMode === "token" && (
              <li>创建 Fine-grained token 时选中当前目标仓库，并为 <strong>Contents</strong> 和 <strong>Workflows</strong> 授予读写权限。</li>
            )}
            <li>目标仓库需要已有一次提交。空仓库可以先添加 README。</li>
            <li>在仓库 <strong>Settings → Pages</strong> 中将 Source 设为 <strong>GitHub Actions</strong>。提交成功后，可到 Actions 查看网站部署状态。</li>
          </ol>
          {authMode === "token" && (
            <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">创建访问令牌</a>
          )}
        </details>
        <div className="publish-actions">
          <button className="admin-button primary" type="submit" disabled={!canCheck}>{busy === "checking" ? "正在检查…" : "检查仓库与变更"}</button>
          {dirty && <p>本地有待保存的修改。</p>}
        </div>
      </form>
      {error && <p className="admin-alert error" role="alert">{error}</p>}
      {plan && (
        <section className="admin-panel publish-panel" aria-labelledby="publish-preview">
          <div className="panel-heading">
            <h2 id="publish-preview">变更预览</h2>
            <p>
              <a href={plan.repositoryUrl} target="_blank" rel="noopener noreferrer">{plan.repository}</a> · <code>{plan.branch}</code>
              {authMode === "local" && plan.login && <> · GitHub 账号 <strong>{plan.login}</strong></>}
            </p>
          </div>
          {plan.siteUrl && plan.siteUrl.replace(/\/$/, "") !== siteUrl.replace(/\/$/, "") && (
            <p className="admin-alert">此仓库的 Pages 地址为 {plan.siteUrl}。如需在那里正式发布，请在个人资料中核对主页 URL。</p>
          )}
          {plan.files.length ? (
            <>
              <ul className="publish-files" aria-label="将提交的文件">
                {plan.files.map(({ path, kind }) => (
                  <li key={path}><span>{kind === "add" ? "新增" : "更新"}</span><code>{path}</code></li>
                ))}
              </ul>
              <label className="publish-confirm">
                <input type="checkbox" checked={confirmed} disabled={Boolean(busy)} onChange={(event) => setConfirmed(event.target.checked)} />
                <span>确认向此仓库的默认分支提交以上文件。</span>
              </label>
              <button className="admin-button primary" type="button" onClick={publish} disabled={!confirmed || !canCheck}>{busy === "publishing" ? "正在提交…" : "上传到 GitHub"}</button>
            </>
          ) : <p className="publish-empty" role="status">此仓库已包含本地版本。</p>}
        </section>
      )}
      {result && (
        <section className="admin-panel publish-panel publish-result" role="status">
          <h2>已提交到 GitHub</h2>
          <p>提交编号 <code>{result.commitSha.slice(0, 12)}</code>。部署进度可以在 GitHub Actions 查看。</p>
          <div className="publish-result-links">
            <a href={result.commitUrl} target="_blank" rel="noopener noreferrer">查看提交</a>
            <a href={result.actionsUrl} target="_blank" rel="noopener noreferrer">查看 Actions</a>
            {result.siteUrl && <a href={result.siteUrl} target="_blank" rel="noopener noreferrer">打开线上主页</a>}
          </div>
        </section>
      )}
    </>
  );
}
