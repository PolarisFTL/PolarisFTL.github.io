import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type {
  Award, Education, NewsItem, Profile, ProfileLink, ProfileLinkIcon, Publication, ResourceLinkData,
  ServiceGroup, ServiceItem, SiteContent,
} from "../src/data/types";

type Upload = (file: File) => Promise<string>;

type EditorProps = {
  section: keyof SiteContent;
  content: SiteContent;
  onChange: (next: SiteContent) => void;
  onUpload: Upload;
};

type FieldProps = {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "month" | "number" | "url";
  placeholder?: string;
  wide?: boolean;
};

function Field({ label, value, onChange, type = "text", placeholder, wide }: FieldProps) {
  return (
    <label className={wide ? "editor-field editor-wide" : "editor-field"}>
      <span>{label}</span>
      <input type={type} value={value ?? ""} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

function Area({ label, value, onChange, rows = 3 }: Pick<FieldProps, "label" | "value" | "onChange"> & { rows?: number }) {
  return (
    <label className="editor-field editor-wide">
      <span>{label}</span>
      <textarea value={value ?? ""} onChange={(event) => onChange(event.target.value)} rows={rows} />
    </label>
  );
}

function Select({ label, value, onChange, children }: Pick<FieldProps, "label" | "value" | "onChange"> & { children: ReactNode }) {
  return (
    <label className="editor-field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </label>
  );
}

function removeAt<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, current) => current !== index);
}

function moveAt<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function RecordList<T>({ items, onChange, create, caption, render, addLabel, expandable, ordering }: {
  items: readonly T[];
  onChange: (items: T[]) => void;
  create: () => T;
  caption: (item: T, index: number) => string;
  render: (item: T, changeItem: (item: T) => void, index: number) => ReactNode;
  addLabel: string;
  expandable?: boolean;
  ordering?: boolean;
}) {
  const serial = useRef(0);
  const [savedKeys, setSavedKeys] = useState<string[]>([]);
  const [newKey, setNewKey] = useState("");

  // Keep UI identities independent of edited fields and preserve them when moving or deleting rows.
  const keys = items.map((_, index) => savedKeys[index] ?? `loaded-${index}`);

  function add() {
    const key = `added-${serial.current++}`;
    setSavedKeys([...keys, key]);
    setNewKey(key);
    onChange([...items, create()]);
  }

  function remove(index: number) {
    setSavedKeys(removeAt(keys, index));
    onChange(removeAt(items, index));
  }

  function move(from: number, to: number) {
    setSavedKeys(moveAt(keys, from, to));
    onChange(moveAt(items, from, to));
  }

  return (
    <div className="editor-list">
      {items.map((item, index) => {
        const title = caption(item, index);
        const key = keys[index];
        const body = (
          <div className="editor-record-body">
            {render(item, (edited) => onChange(items.map((value, current) => current === index ? edited : value)), index)}
            <div className="editor-actions">
              {ordering && (
                <>
                  <button className="editor-button" type="button" disabled={index === 0} onClick={() => move(index, index - 1)}>上移</button>
                  <button className="editor-button" type="button" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>下移</button>
                </>
              )}
              <button className="editor-button editor-remove" type="button" aria-label={`移除 ${title}`} onClick={() => remove(index)}>移除</button>
            </div>
          </div>
        );
        return expandable ? (
          <details className="editor-record" key={key} open={key === newKey ? true : undefined}>
            <summary>{title}</summary>
            {body}
          </details>
        ) : (
          <div className="editor-record" key={key}>{body}</div>
        );
      })}
      <div className="editor-actions">
        <button type="button" className="editor-button" onClick={add}>{addLabel}</button>
      </div>
    </div>
  );
}

function StringList({ items, onChange, label, addLabel, multiline }: {
  items: readonly string[];
  onChange: (items: string[]) => void;
  label: string;
  addLabel: string;
  multiline?: boolean;
}) {
  return (
    <RecordList
      items={items}
      onChange={onChange}
      create={() => ""}
      caption={(_, index) => `${label} ${index + 1}`}
      render={(value, change, index) => {
        const field = { label: `${label} ${index + 1}`, value, onChange: change };
        return multiline ? <Area {...field} /> : <Field {...field} />;
      }}
      addLabel={addLabel}
      ordering
    />
  );
}

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function FileUpload({ label, kind, onUpload, onUploaded }: {
  label: string;
  kind: "image" | "pdf";
  onUpload: Upload;
  onUploaded: (path: string, dimensions?: { width: number; height: number }) => void;
}) {
  const active = useRef(false);
  const commit = useRef(onUploaded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useLayoutEffect(() => { commit.current = onUploaded; }, [onUploaded]);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const dimensions = kind === "image" ? await imageSize(file) : undefined;
      const path = await onUpload(file);
      if (active.current) commit.current(path, dimensions);
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : "上传失败，请重试。");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <div className="editor-upload">
      <label className="editor-field">
        <span>{label}</span>
        <input
          type="file"
          accept={kind === "image" ? ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" : ".pdf,application/pdf"}
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      {busy && <p className="editor-note" role="status">正在上传…</p>}
      {error && <p className="editor-error" role="alert">{error}</p>}
    </div>
  );
}

function ImagePreview({ path, alt }: { path: string; alt: string }) {
  if (!/^images\/[\w./-]+\.(?:png|jpe?g|webp)$/i.test(path)) return null;
  return <img className="editor-preview" src={`/api/asset?path=${encodeURIComponent(path)}`} alt={alt || "图片预览"} loading="lazy" />;
}

const optional = (value: string) => value || undefined;

function ProfileLinks({ links, onChange }: { links: readonly ProfileLink[]; onChange: (links: ProfileLink[]) => void }) {
  return (
    <RecordList<ProfileLink>
      items={links}
      onChange={onChange}
      create={() => ({ label: "", href: "" })}
      caption={(link, index) => link.label || `学术链接 ${index + 1}`}
      addLabel="新增学术链接"
      render={(link, change) => (
        <div className="editor-grid">
          <Field label="链接名称" value={link.label} onChange={(label) => change({ ...link, label })} />
          <Select label="图标" value={link.icon} onChange={(value) => change({ ...link, icon: optional(value) as ProfileLinkIcon | undefined })}>
            <option value="">无</option>
            <option value="scholar">Google Scholar</option>
            <option value="github">GitHub</option>
            <option value="orcid">ORCID</option>
          </Select>
          <Field label="链接地址" value={link.href} onChange={(href) => change({ ...link, href })} wide />
        </div>
      )}
    />
  );
}

function ProfileEditor({ profile, onChange, onUpload }: { profile: Profile; onChange: (profile: Profile) => void; onUpload: Upload }) {
  const update = (fields: Partial<Profile>) => onChange({ ...profile, ...fields });
  const portrait = profile.portrait;
  return (
    <>
      <div className="editor-grid">
        <Field label="英文姓名" value={profile.name} onChange={(name) => update({ name })} />
        <Field label="中文姓名" value={profile.nameChinese} onChange={(nameChinese) => update({ nameChinese })} />
        <Field label="职位" value={profile.position} onChange={(position) => update({ position })} />
        <Field label="单位" value={profile.affiliation} onChange={(affiliation) => update({ affiliation })} />
        <Field label="领域" value={profile.field} onChange={(field) => update({ field })} />
        <Field label="邮箱" type="email" value={profile.email} onChange={(email) => update({ email })} />
        <Field label="网站地址" type="url" value={profile.siteUrl} onChange={(siteUrl) => update({ siteUrl })} />
        <Field label="页脚版权年份" type="number" value={profile.copyrightYear ? String(profile.copyrightYear) : ""} onChange={(value) => update({ copyrightYear: Number(value) })} />
        <Field label="座右铭（可选）" value={profile.motto} onChange={(motto) => update({ motto })} wide />
      </div>
      <div className="editor-fieldgroup">
        <h3>头像</h3>
        <ImagePreview path={portrait.src} alt={portrait.alt} />
        <div className="editor-grid">
          <Field label="头像描述" value={portrait.alt} onChange={(alt) => update({ portrait: { ...portrait, alt } })} />
          <FileUpload
            label="替换头像（PNG / JPG / WebP）"
            kind="image"
            onUpload={onUpload}
            onUploaded={(src, dimensions) => {
              if (dimensions) {
                update({ portrait: { ...portrait, ...dimensions, src, alt: portrait.alt || profile.name } });
              }
            }}
          />
        </div>
        {portrait.src && <p className="editor-note">{portrait.src} · {portrait.width} × {portrait.height}</p>}
      </div>
      <div className="editor-fieldgroup">
        <h3>个人简介</h3>
        <StringList items={profile.bio} onChange={(bio) => update({ bio })} label="简介段落" addLabel="新增段落" multiline />
      </div>
      <div className="editor-fieldgroup">
        <h3>学术链接</h3>
        <ProfileLinks links={profile.links} onChange={(links) => update({ links })} />
      </div>
    </>
  );
}

function PaperLinks({ links, onChange, onUpload }: { links: readonly ResourceLinkData[]; onChange: (links: ResourceLinkData[]) => void; onUpload: Upload }) {
  return (
    <RecordList<ResourceLinkData>
      items={links}
      onChange={onChange}
      create={() => ({ label: "", href: "" })}
      caption={(link, index) => link.label || `论文链接 ${index + 1}`}
      addLabel="新增论文链接"
      render={(link, change) => (
        <div className="editor-grid">
          <Field label="链接名称" value={link.label} placeholder="Paper / Code / Supplementary / Project" onChange={(label) => change({ ...link, label })} />
          <Field label="链接地址" value={link.href} onChange={(href) => change({ ...link, href })} />
          <FileUpload label="上传 PDF 作为此链接" kind="pdf" onUpload={onUpload} onUploaded={(href) => change({ ...link, label: link.label || "Paper", href })} />
        </div>
      )}
    />
  );
}

function PaperFigure({ image, onChange, onUpload }: { image: Publication["image"]; onChange: (image: Publication["image"]) => void; onUpload: Upload }) {
  return (
    <div className="editor-fieldgroup">
      <h4>论文图片（可选）</h4>
      {image ? (
        <>
          <ImagePreview path={image.src} alt={image.alt} />
          <div className="editor-grid">
            <Field label="图片描述" value={image.alt} onChange={(alt) => onChange({ ...image, alt })} wide />
            <Field label="缩略图路径" value={image.src} onChange={(src) => onChange({ ...image, src })} />
            <FileUpload label="上传缩略图" kind="image" onUpload={onUpload} onUploaded={(src) => onChange({ ...image, src, full: image.full || src })} />
            <Field label="高清图路径" value={image.full} onChange={(full) => onChange({ ...image, full })} />
            <FileUpload label="上传高清图" kind="image" onUpload={onUpload} onUploaded={(full) => onChange({ ...image, full, src: image.src || full })} />
          </div>
          <button type="button" className="editor-button editor-remove" onClick={() => onChange(undefined)}>移除图片</button>
        </>
      ) : (
        <button type="button" className="editor-button" onClick={() => onChange({ src: "", full: "", alt: "" })}>添加图片</button>
      )}
    </div>
  );
}

function nextId(prefix: string, items: ReadonlyArray<{ id: string }>) {
  const used = new Set(items.map((item) => item.id));
  let next = 1;
  while (used.has(`${prefix}-${next}`)) next++;
  return `${prefix}-${next}`;
}

function PublicationsEditor({ items, onChange, onUpload }: { items: Publication[]; onChange: (items: Publication[]) => void; onUpload: Upload }) {
  return (
    <RecordList<Publication>
      items={items}
      onChange={onChange}
      create={() => ({
        id: nextId("paper", items), title: "", authors: [], category: "conference", venue: "", abbreviation: "", links: [],
      })}
      caption={(paper, index) => paper.title || `新论文 ${index + 1}`}
      addLabel="新增论文"
      expandable
      render={(paper, change) => {
        const update = (fields: Partial<Publication>) => change({ ...paper, ...fields });
        return (
          <>
            <div className="editor-grid">
              <Field label="论文标题" value={paper.title} onChange={(title) => update({ title })} wide />
              <Select label="论文类别" value={paper.category} onChange={(value) => update({ category: value === "journal" ? "journal" : "conference" })}>
                <option value="conference">会议</option>
                <option value="journal">期刊</option>
              </Select>
              <Field label="发表年份（可选）" type="number" value={paper.year === undefined ? "" : String(paper.year)} onChange={(value) => update({ year: value ? Number(value) : undefined })} />
              <Field label="会议或期刊全称" value={paper.venue} onChange={(venue) => update({ venue })} />
              <Field label="会议或期刊缩写（可选）" value={paper.abbreviation} onChange={(abbreviation) => update({ abbreviation })} />
              <Field label="状态（可选）" value={paper.status} onChange={(value) => update({ status: optional(value) })} />
              <Field label="作者贡献说明（可选）" value={paper.authorNote} onChange={(value) => update({ authorNote: optional(value) })} />
            </div>
            <div className="editor-fieldgroup">
              <h4>作者顺序</h4>
              <StringList items={paper.authors} onChange={(authors) => update({ authors })} label="作者" addLabel="新增作者" />
            </div>
            <PaperFigure image={paper.image} onChange={(image) => update({ image })} onUpload={onUpload} />
            <div className="editor-fieldgroup">
              <h4>论文链接（可选）</h4>
              <PaperLinks links={paper.links} onChange={(links) => update({ links })} onUpload={onUpload} />
            </div>
            <Area label="BibTeX（可选）" value={paper.bibtex} onChange={(value) => update({ bibtex: optional(value) })} rows={6} />
          </>
        );
      }}
    />
  );
}

function NewsEditor({ items, publications, onChange }: {
  items: SiteContent["news"];
  publications: Publication[];
  onChange: (items: SiteContent["news"]) => void;
}) {
  return (
    <RecordList<NewsItem>
      items={items}
      onChange={onChange}
      create={() => ({ date: "", text: "" })}
      caption={(item, index) => [item.date, item.lead || item.text].filter(Boolean).join(" · ") || `新新闻 ${index + 1}`}
      addLabel="新增新闻"
      expandable
      render={(item, change) => (
        <div className="editor-grid">
          <Field label="年月" type="month" value={item.date} onChange={(date) => change({ ...item, date })} />
          <Select label="关联论文（可选）" value={item.publicationId} onChange={(value) => change({ ...item, publicationId: optional(value) })}>
            <option value="">无</option>
            {publications.map((paper) => <option key={paper.id} value={paper.id}>{paper.title || paper.id}</option>)}
          </Select>
          <Field label="开头文字（可选）" value={item.lead} onChange={(value) => change({ ...item, lead: optional(value) })} wide />
          <Area label="新闻正文" value={item.text} onChange={(text) => change({ ...item, text })} />
        </div>
      )}
    />
  );
}

function EducationEditor({ items, onChange }: { items: SiteContent["education"]; onChange: (items: SiteContent["education"]) => void }) {
  return (
    <RecordList<Education>
      items={items}
      onChange={onChange}
      create={() => ({ id: nextId("education", items), school: "", details: [] })}
      caption={(item, index) => item.school || `新教育经历 ${index + 1}`}
      addLabel="新增教育经历"
      expandable
      render={(item, change) => {
        const update = (fields: Partial<Education>) => change({ ...item, ...fields });
        return (
          <>
            <div className="editor-grid">
              <Field label="学校或单位" value={item.school} onChange={(school) => update({ school })} />
              <Field label="页面日期文字（可选）" value={item.dateLabel} placeholder="YYYY.MM – YYYY.MM" onChange={(value) => update({ dateLabel: optional(value) })} />
              <Field label="开始年月（可选）" type="month" value={item.start} onChange={(value) => update({ start: optional(value) })} />
              <Field label="结束年月（可选）" type="month" value={item.end} onChange={(value) => update({ end: optional(value) })} />
            </div>
            <StringList items={item.details} onChange={(details) => update({ details })} label="学位、院系或专业" addLabel="新增经历详情" />
          </>
        );
      }}
    />
  );
}

function AwardsEditor({ items, onChange }: { items: SiteContent["awards"]; onChange: (items: SiteContent["awards"]) => void }) {
  return (
    <RecordList<Award>
      items={items}
      onChange={onChange}
      create={() => ({ date: "", title: "" })}
      caption={(item, index) => item.title || `新奖项 ${index + 1}`}
      addLabel="新增奖项"
      expandable
      render={(item, change) => (
        <div className="editor-grid">
          <Field label="奖项名称" value={item.title} onChange={(title) => change({ ...item, title })} />
          <Field label="年月" type="month" value={item.date} onChange={(date) => change({ ...item, date })} />
          <Field label="详情（可选）" value={item.detail} onChange={(value) => change({ ...item, detail: optional(value) })} wide />
        </div>
      )}
    />
  );
}

function ServicesEditor({ groups, onChange }: { groups: ServiceGroup[]; onChange: (groups: ServiceGroup[]) => void }) {
  return (
    <RecordList<ServiceGroup>
      items={groups}
      onChange={onChange}
      create={() => ({ title: "", items: [] })}
      caption={(group, index) => group.title || `新服务分组 ${index + 1}`}
      addLabel="新增服务分组"
      expandable
      render={(group, changeGroup) => (
        <>
          <Field label="分组名称" value={group.title} onChange={(title) => changeGroup({ ...group, title })} />
          <RecordList<ServiceItem>
            items={group.items}
            onChange={(items) => changeGroup({ ...group, items })}
            create={() => ({ name: "" })}
            caption={(item, index) => item.abbreviation || item.name || `新审稿记录 ${index + 1}`}
            addLabel="新增审稿记录"
            render={(item, change) => (
              <div className="editor-grid">
                <Field label="会议或期刊全称" value={item.name} onChange={(name) => change({ ...item, name })} wide />
                <Field label="缩写（可选）" value={item.abbreviation} onChange={(value) => change({ ...item, abbreviation: optional(value) })} />
                <Field label="审稿年份（可选）" value={item.years} onChange={(value) => change({ ...item, years: optional(value) })} />
              </div>
            )}
          />
        </>
      )}
    />
  );
}

export function Editors({ section, content, onChange, onUpload }: EditorProps) {
  function update<Key extends keyof SiteContent>(key: Key, value: SiteContent[Key]) {
    onChange({ ...content, [key]: value });
  }

  function updatePublications(publications: Publication[]) {
    const remaining = new Set(publications.map((paper) => paper.id));
    const news = content.news.map((item) => (
      item.publicationId && !remaining.has(item.publicationId) ? { ...item, publicationId: undefined } : item
    ));
    onChange({ ...content, publications, news });
  }

  return (
    <div className="editor-section" key={section}>
      {section === "profile" && <ProfileEditor profile={content.profile} onChange={(value) => update("profile", value)} onUpload={onUpload} />}
      {section === "publications" && <PublicationsEditor items={content.publications} onChange={updatePublications} onUpload={onUpload} />}
      {section === "news" && <NewsEditor items={content.news} publications={content.publications} onChange={(value) => update("news", value)} />}
      {section === "education" && <EducationEditor items={content.education} onChange={(value) => update("education", value)} />}
      {section === "awards" && <AwardsEditor items={content.awards} onChange={(value) => update("awards", value)} />}
      {section === "services" && <ServicesEditor groups={content.services} onChange={(value) => update("services", value)} />}
    </div>
  );
}
