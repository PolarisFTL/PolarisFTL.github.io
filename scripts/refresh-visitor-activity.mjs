import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";

const daysInWindow = 30;
const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;
const siteCodePattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const output = new URL("../dist/visitor-activity.json", import.meta.url);
const siteContent = new URL("../src/data/site-content.json", import.meta.url);
const officialReferrers = new Set([
  "Baidu", "Email", "Google", "Hacker News", "RSS", "Slack Chat",
  "Telegram Messenger", "Yahoo", "Yandex",
]);

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function referrerName({ name, ref_scheme: scheme }) {
  if (scheme === "c") return "Campaigns";
  if (!name || /^\(?(?:direct|none)\)?$/i.test(name)) return "Direct";
  if (scheme === "g" && officialReferrers.has(name)) return name;
  if (scheme !== "h" && scheme !== "g") return "Other";

  const url = URL.parse(/^https?:\/\//i.test(name) ? name : `https://${name}`);
  const hostname = url?.hostname.replace(/^www\./, "").replace(/\.$/, "");
  if (!hostname || url.username || url.password || isIP(hostname)
    || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(hostname)) return "Other";
  if (hostname === "github.com") return "GitHub";
  return hostname;
}

function topThree(response, getName) {
  const rows = response?.stats;
  if (rows === null) return [];
  if (!Array.isArray(rows)) throw new Error("GoatCounter returned invalid breakdown data.");

  const totals = new Map();
  for (const row of rows) {
    if (!isCount(row?.count) || typeof row.name !== "string") {
      throw new Error("GoatCounter returned an invalid breakdown row.");
    }
    const name = getName(row);
    if (name && row.count > 0) totals.set(name, (totals.get(name) ?? 0) + row.count);
  }
  return Array.from(totals, ([name, visitors]) => ({ name, visitors }))
    .sort((first, second) => second.visitors - first.visitors || first.name.localeCompare(second.name, "en"))
    .slice(0, 3);
}

async function refresh() {
  const site = process.env.GOATCOUNTER_SITE?.trim().toLowerCase();
  const token = process.env.GOATCOUNTER_API_TOKEN?.trim();
  if (!site || !siteCodePattern.test(site) || !token) {
    throw new Error("Set GOATCOUNTER_SITE to the hosted site code and configure GOATCOUNTER_API_TOKEN.");
  }

  const { profile } = JSON.parse(await readFile(siteContent, "utf8"));
  const canonical = URL.parse(profile?.siteUrl ?? "");
  if (!canonical || canonical.protocol !== "https:") {
    throw new Error("Set the homepage's canonical HTTPS URL before refreshing visitor statistics.");
  }
  // GoatCounter strips trailing slashes and looks up the stored path in lowercase.
  const homepagePath = canonical.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const api = `https://${site}.goatcounter.com/api/v0/`;
  async function request(path, params) {
    const url = new URL(path, api);
    if (params) url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new Error(`GoatCounter ${path} could not be reached.`);
    });
    if (!response.ok) throw new Error(`GoatCounter ${path} returned HTTP ${response.status}.`);
    return response.json().catch(() => {
      throw new Error(`GoatCounter ${path} did not return valid JSON.`);
    });
  }

  // GoatCounter groups the daily totals and country dates by the token owner's
  // dashboard timezone. Match that timezone to this snapshot's UTC window.
  const account = await request("me");
  const timezone = account?.user?.settings?.timezone;
  if (timezone !== "UTC" && timezone !== ".UTC") {
    throw new Error("Set the GoatCounter API token owner's timezone to UTC.");
  }

  const today = new Date().setUTCHours(0, 0, 0, 0);
  const start = today - daysInWindow * dayMs;
  const dates = Array.from({ length: daysInWindow }, (_, index) =>
    new Date(start + index * dayMs).toISOString().slice(0, 10));
  const range = {
    start: new Date(start).toISOString(),
    end: new Date(today - hourMs).toISOString(),
    path_by_name: "true",
    include_paths: homepagePath,
  };
  const [overview, referrers, locations] = await Promise.all([
    request("stats/total", range),
    request("stats/toprefs", { ...range, limit: "100" }),
    request("stats/locations", { ...range, limit: "3" }),
  ]);

  const periodVisitors = overview?.total;
  const rows = overview?.stats;
  if (!isCount(periodVisitors) || (!Array.isArray(rows) && !(periodVisitors === 0 && rows === null))) {
    throw new Error("GoatCounter returned invalid visitor totals.");
  }
  const countsByDay = new Map();
  for (const row of rows ?? []) {
    if (!dates.includes(row?.day) || !isCount(row.daily) || countsByDay.has(row.day)) {
      throw new Error("GoatCounter returned an unexpected visitor date or count.");
    }
    countsByDay.set(row.day, row.daily);
  }
  const dailyVisitors = dates.map((date) => countsByDay.get(date) ?? 0);
  if (dailyVisitors.reduce((sum, count) => sum + count, 0) !== periodVisitors) {
    throw new Error("GoatCounter daily visits do not match the total for the date range.");
  }

  const snapshot = {
    through: dates.at(-1),
    periodVisitors,
    dailyVisitors,
    referrers: topThree(referrers, referrerName),
    countries: topThree(locations, ({ name }) => name),
  };
  const temporary = new URL(`./.visitor-activity-${randomUUID()}.tmp`, output);
  try {
    try {
      await writeFile(temporary, `${JSON.stringify(snapshot)}\n`, { flag: "wx" });
      await rename(temporary, output);
    } finally {
      await rm(temporary, { force: true });
    }
  } catch {
    throw new Error("Could not write dist/visitor-activity.json. Run the site build first.");
  }
}

try {
  await refresh();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
