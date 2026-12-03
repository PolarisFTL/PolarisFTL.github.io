import type { SiteContent } from "./types.ts";

const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const emailPattern = /^[A-Za-z0-9.!_+%-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const imagePathPattern = /^images\/.+\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const pdfPathPattern = /^papers\/.+\.pdf$/i;
const pageIds = [
  "main", "menu-toggle", "site-navigation", "root", "home", "name", "about",
  "news", "news-title", "publications", "publications-title", "education",
  "education-title", "awards", "awards-title", "services", "services-title", "modal-heading",
];

function invalid(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    invalid(path, "must be an object.");
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string, check: (item: unknown, path: string) => void) {
  if (!Array.isArray(value)) invalid(path, "must be a list.");
  value.forEach((item, index) => check(item, `${path}, item ${index + 1}`));
}

function text(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    invalid(path, allowEmpty ? "must be text." : "requires text.");
  }
  if (/[\u0000\uD800-\uDFFF]/u.test(value)) invalid(path, "contains invalid Unicode text.");
  return value;
}

function optionalText(value: unknown, path: string) {
  if (value !== undefined) text(value, path, true);
}

function integer(value: unknown, path: string, min: number, max?: number) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || (max !== undefined && value > max)) {
    invalid(path, max === undefined ? `must be a whole number of at least ${min}.` : `must be a whole number from ${min} to ${max}.`);
  }
}

function month(value: unknown, path: string): string {
  const date = text(value, path);
  if (!monthPattern.test(date)) invalid(path, "use YYYY-MM, such as 2026-09.");
  return date;
}

function localPath(value: unknown, path: string, kind: "image" | "pdf") {
  const src = text(value, path);
  const allowed = kind === "image" ? imagePathPattern : pdfPathPattern;
  const safeParts = src.split("/").every((part) =>
    /^[\p{L}\p{M}\p{N}_ .-]+$/u.test(part) &&
    part === part.trim() && !part.startsWith(".") && !part.endsWith("."),
  );
  if (!allowed.test(src) || !safeParts) {
    invalid(path, kind === "image" ? "use a relative image path under images/." : "use a relative PDF path under papers/.");
  }
}

function httpsUrl(value: unknown, path: string): URL {
  const href = text(value, path);
  if (!href.startsWith("https://") || /[\s\\]/u.test(href)) invalid(path, "use a complete HTTPS link.");
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    invalid(path, "use a complete HTTPS link.");
  }
  if (!url.hostname || url.username || url.password) invalid(path, "use a complete HTTPS link without account credentials.");
  return url;
}

function checkProfile(value: unknown, path: string) {
  const profile = object(value, path);
  for (const key of ["name", "position", "affiliation", "field"]) text(profile[key], `${path}.${key}`);
  for (const key of ["nameChinese", "motto"]) text(profile[key], `${path}.${key}`, true);
  if (!emailPattern.test(text(profile.email, `${path}.email`))) invalid(`${path}.email`, "enter a valid email address.");
  const siteUrl = httpsUrl(profile.siteUrl, `${path}.siteUrl`);
  if (!String(profile.siteUrl).endsWith("/") || siteUrl.search || siteUrl.hash) {
    invalid(`${path}.siteUrl`, "use the site URL with a trailing slash and no query or fragment.");
  }
  integer(profile.copyrightYear, `${path}.copyrightYear`, 1000, 9999);

  const portrait = object(profile.portrait, `${path}.portrait`);
  localPath(portrait.src, `${path}.portrait.src`, "image");
  text(portrait.alt, `${path}.portrait.alt`);
  integer(portrait.width, `${path}.portrait.width`, 1);
  integer(portrait.height, `${path}.portrait.height`, 1);

  list(profile.bio, `${path}.bio`, text);
  list(profile.links, `${path}.links`, (item, itemPath) => {
    const link = object(item, itemPath);
    text(link.label, `${itemPath}.label`);
    httpsUrl(link.href, `${itemPath}.href`);
    if (link.icon !== undefined && link.icon !== "scholar" && link.icon !== "github" && link.icon !== "orcid") {
      invalid(`${itemPath}.icon`, "choose Scholar, GitHub or ORCID, or leave the icon off.");
    }
  });
}

function checkPublication(value: unknown, path: string, ids: Set<string>, anchors: Set<string>) {
  const publication = object(value, path);
  const id = text(publication.id, `${path}.id`);
  if (!idPattern.test(id)) invalid(`${path}.id`, "use lowercase letters, numbers and hyphens.");
  if (anchors.has(id) || anchors.has(`${id}-title`)) invalid(`${path}.id`, "choose a unique ID that is not already used by a page section or publication.");
  anchors.add(id);
  anchors.add(`${id}-title`);
  ids.add(id);

  if (publication.category !== "conference" && publication.category !== "journal") {
    invalid(`${path}.category`, "choose conference or journal.");
  }
  text(publication.title, `${path}.title`);
  text(publication.venue, `${path}.venue`);
  text(publication.abbreviation, `${path}.abbreviation`, true);
  list(publication.authors, `${path}.authors`, text);
  if (Array.isArray(publication.authors) && publication.authors.length === 0) {
    invalid(`${path}.authors`, "请至少填写一位作者。");
  }
  for (const key of ["authorNote", "status", "bibtex"]) optionalText(publication[key], `${path}.${key}`);
  if (publication.year !== undefined) integer(publication.year, `${path}.year`, 1000, 9999);

  if (publication.image !== undefined) {
    const image = object(publication.image, `${path}.image`);
    localPath(image.src, `${path}.image.src`, "image");
    localPath(image.full, `${path}.image.full`, "image");
    text(image.alt, `${path}.image.alt`);
  }
  list(publication.links, `${path}.links`, (item, itemPath) => {
    const link = object(item, itemPath);
    text(link.label, `${itemPath}.label`);
    const href = text(link.href, `${itemPath}.href`);
    if (href.startsWith("papers/")) localPath(href, `${itemPath}.href`, "pdf");
    else httpsUrl(href, `${itemPath}.href`);
  });
}

export function validateSiteContent(value: unknown): SiteContent {
  const data = object(value, "Site content");
  checkProfile(data.profile, "Profile");

  const publicationIds = new Set<string>();
  const anchors = new Set(pageIds);
  list(data.publications, "Publications", (item, path) => checkPublication(item, path, publicationIds, anchors));

  list(data.news, "News", (item, path) => {
    const entry = object(item, path);
    month(entry.date, `${path}.date`);
    text(entry.text, `${path}.text`);
    optionalText(entry.lead, `${path}.lead`);
    if (entry.publicationId !== undefined && !publicationIds.has(text(entry.publicationId, `${path}.publicationId`))) {
      invalid(`${path}.publicationId`, "choose an existing publication or remove the link.");
    }
  });

  const educationIds = new Set<string>();
  list(data.education, "Education", (item, path) => {
    const entry = object(item, path);
    const id = text(entry.id, `${path}.id`);
    if (educationIds.has(id)) invalid(`${path}.id`, "choose a unique education ID.");
    educationIds.add(id);
    text(entry.school, `${path}.school`);
    optionalText(entry.dateLabel, `${path}.dateLabel`);
    const start = entry.start === undefined ? undefined : month(entry.start, `${path}.start`);
    if (entry.end !== undefined) {
      const end = month(entry.end, `${path}.end`);
      if (!start || end < start) invalid(`${path}.end`, "enter a start date on or before the end date.");
    }
    list(entry.details, `${path}.details`, text);
  });

  list(data.awards, "Awards", (item, path) => {
    const entry = object(item, path);
    month(entry.date, `${path}.date`);
    text(entry.title, `${path}.title`);
    optionalText(entry.detail, `${path}.detail`);
  });
  list(data.services, "Services", (item, path) => {
    const group = object(item, path);
    text(group.title, `${path}.title`);
    list(group.items, `${path}.items`, (service, itemPath) => {
      const entry = object(service, itemPath);
      text(entry.name, `${itemPath}.name`);
      optionalText(entry.abbreviation, `${itemPath}.abbreviation`);
      optionalText(entry.years, `${itemPath}.years`);
    });
  });

  return data as SiteContent;
}
