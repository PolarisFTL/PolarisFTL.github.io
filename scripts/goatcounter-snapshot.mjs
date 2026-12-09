const daysInWindow = 30;
const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;
const siteCodePattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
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
  if (!hostname || url.username || url.password
    || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(hostname)) return "Other";
  return hostname === "github.com" ? "GitHub" : hostname;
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

export async function fetchVisitorActivity({ site, token, homepageUrl, includeToday = false, now = Date.now() }) {
  const siteCode = site?.trim().toLowerCase();
  const apiToken = token?.trim();
  if (!siteCode || !siteCodePattern.test(siteCode) || !apiToken) {
    throw new Error("Set GOATCOUNTER_SITE to the hosted site code and configure GOATCOUNTER_API_TOKEN.");
  }
  const canonical = URL.parse(homepageUrl ?? "");
  if (!canonical || canonical.protocol !== "https:") {
    throw new Error("Set the homepage's canonical HTTPS URL before refreshing visitor statistics.");
  }

  // GoatCounter strips trailing slashes and compares stored paths in lowercase.
  const homepagePath = canonical.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const api = `https://${siteCode}.goatcounter.com/api/v0/`;
  async function request(path, params) {
    const url = new URL(path, api);
    url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new Error(`GoatCounter ${path} could not be reached.`);
    });
    if (!response.ok) throw new Error(`GoatCounter ${path} returned HTTP ${response.status}.`);
    return response.json().catch(() => {
      throw new Error(`GoatCounter ${path} did not return valid JSON.`);
    });
  }

  // GoatCounter uses inclusive hour buckets and a UTC token-owner timezone.
  // The current hour bucket can contain visits even before that hour ends.
  const today = new Date(now).setUTCHours(0, 0, 0, 0);
  const lastDay = includeToday ? today : today - dayMs;
  const start = lastDay - (daysInWindow - 1) * dayMs;
  const end = includeToday ? Math.floor(now / hourMs) * hourMs : today - hourMs;
  const dates = Array.from({ length: daysInWindow }, (_, index) =>
    new Date(start + index * dayMs).toISOString().slice(0, 10));
  const range = {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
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

  return {
    through: dates.at(-1),
    updatedAt: new Date(now).toISOString(),
    periodVisitors,
    dailyVisitors,
    referrers: topThree(referrers, referrerName),
    countries: topThree(locations, ({ name }) => name),
  };
}
