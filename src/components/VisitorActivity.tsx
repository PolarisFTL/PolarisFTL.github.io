import { useEffect, useId, useRef, useState } from "react";
import { profile } from "../data/content";
import { asset } from "../links";
import "./VisitorActivity.css";

type RankedSource = { name: string; visitors: number };
type Activity = {
  periodVisitors: number;
  dailyVisitors: number[];
  referrers: RankedSource[];
  countries: RankedSource[];
  through?: string;
  updatedAt?: string;
};
type Snapshot = Activity & { through: string };

const sample: Activity = {
  periodVisitors: 248,
  dailyVisitors: [
    5, 6, 5, 9, 7, 5, 8, 10, 7, 8,
    9, 12, 9, 8, 8, 11, 10, 8, 13, 11,
    9, 12, 14, 10, 10, 15, 12, 13, 11, 16,
  ],
  referrers: [
    { name: "Direct", visitors: 86 },
    { name: "Google", visitors: 63 },
    { name: "GitHub", visitors: 35 },
  ],
  countries: [
    { name: "China", visitors: 112 },
    { name: "United States", visitors: 62 },
    { name: "Germany", visitors: 25 },
  ],
};

const breakdownLabels = { referrers: "Referrers", countries: "Countries" } as const;
const breakdownOptions = ["referrers", "countries"] as const;
const siteCode = String(import.meta.env.VITE_GOATCOUNTER_SITE ?? "").trim().toLowerCase();
const analyticsEnabled = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(siteCode);
const workerEndpoint = parseWorkerEndpoint(String(import.meta.env.VITE_VISITOR_ACTIVITY_URL ?? "").trim());
const showProductionActivity = analyticsEnabled || Boolean(workerEndpoint);
const dates = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const times = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const counts = new Intl.NumberFormat("en");
const dayMs = 86_400_000;
const refreshMs = 5 * 60_000;

function parseWorkerEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.pathname === "/visitor-activity.json"
      && url.href === `${url.origin}${url.pathname}` ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRanking(value: unknown): value is RankedSource[] {
  return Array.isArray(value) && value.length <= 3 && value.every((row) => (
    row && typeof row.name === "string" && row.name.length <= 253 && row.name.trim().length > 0
      && !/[\u0000-\u001f\u007f]/.test(row.name) && isCount(row.visitors)
  )) && new Set(value.map(({ name }) => name)).size === value.length;
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(value)
    && isDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function parseSnapshot(value: unknown, fromWorker: boolean): Snapshot | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Partial<Activity>;
  const { through, updatedAt, periodVisitors, dailyVisitors, referrers, countries } = data;
  const now = new Date();
  if (!isDate(through) || through > now.toISOString().slice(0, 10)
      || !isCount(periodVisitors) || !Array.isArray(dailyVisitors) || dailyVisitors.length !== 30
      || !dailyVisitors.every(isCount) || !isRanking(referrers) || !isRanking(countries)) return;
  if (fromWorker && (!isTimestamp(updatedAt) || updatedAt.slice(0, 10) < through || Date.parse(updatedAt) > now.getTime() + refreshMs)) return;
  return { through, periodVisitors, dailyVisitors, referrers, countries, updatedAt: fromWorker ? updatedAt : undefined };
}

function compareSnapshots(first: Snapshot, second: Snapshot) {
  const firstDay = Date.parse(first.through);
  const secondDay = Date.parse(second.through);
  // The static snapshot covers its whole final UTC day. A Worker snapshot may cover only part of it.
  const firstTime = first.updatedAt ? Date.parse(first.updatedAt) : firstDay + dayMs - 1;
  const secondTime = second.updatedAt ? Date.parse(second.updatedAt) : secondDay + dayMs - 1;
  return firstDay - secondDay || firstTime - secondTime;
}

async function fetchSnapshot(url: string, fromWorker: boolean, lifetime: AbortSignal) {
  if (lifetime.aborted) return;
  const controller = new AbortController();
  const abort = () => controller.abort();
  lifetime.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, 4_000);

  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (response.ok) return parseSnapshot(await response.json(), fromWorker);
  } catch {
    // A missing or unreachable snapshot is handled by the other source.
  } finally {
    window.clearTimeout(timeout);
    lifetime.removeEventListener("abort", abort);
  }
}

function startTracking() {
  const canonical = new URL(profile.siteUrl);
  const homepage = canonical.pathname;
  const page = window.location.pathname;
  if (window.location.origin !== canonical.origin || (page !== homepage && page !== `${homepage}index.html`)) return;
  if (document.getElementById("homepage-goatcounter")) return;

  const tracker = document.createElement("script");
  tracker.id = "homepage-goatcounter";
  tracker.src = "https://gc.zgo.at/count.js";
  tracker.dataset.goatcounter = `https://${siteCode}.goatcounter.com/count`;
  tracker.dataset.goatcounterSettings = JSON.stringify({ path: homepage, no_events: true });
  tracker.async = true;
  document.head.append(tracker);
}

function drawTrend(canvas: HTMLCanvasElement, dailyVisitors: number[]) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);

  context.font = '10px "Segoe UI", Arial, sans-serif';
  const peak = Math.max(1, ...dailyVisitors);
  const step = 2 * 10 ** Math.floor(Math.log10(peak));
  const maximum = Math.ceil(peak / step) * step;
  const margin = { left: Math.max(25, Math.ceil(context.measureText(String(maximum)).width) + 8), right: 5, top: 7, bottom: 6 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const y = (visitors: number) => margin.top + plotHeight * (1 - visitors / maximum);

  context.textAlign = "right";
  context.textBaseline = "middle";
  context.fillStyle = "#617184";
  context.strokeStyle = "#e1e8f0";
  context.lineWidth = 1;

  for (const level of [maximum, maximum / 2, 0]) {
    const gridY = y(level);
    context.fillText(String(level), margin.left - 6, gridY);
    context.beginPath();
    context.moveTo(margin.left, gridY);
    context.lineTo(width - margin.right, gridY);
    context.stroke();
  }

  const points = dailyVisitors.map((visitors, day) => ({
    x: margin.left + plotWidth * day / (dailyVisitors.length - 1),
    y: y(visitors),
  }));
  const first = points[0];
  const last = points[points.length - 1];

  context.beginPath();
  context.moveTo(first.x, first.y);
  points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
  context.lineTo(last.x, y(0));
  context.lineTo(first.x, y(0));
  context.closePath();
  context.fillStyle = "#eef4fa";
  context.fill();

  context.beginPath();
  context.moveTo(first.x, first.y);
  points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
  context.lineWidth = 1.7;
  context.lineJoin = "round";
  context.strokeStyle = "#315d88";
  context.stroke();
}

function Trend({ periodVisitors, dailyVisitors, through }: Activity) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lastDay = through ? new Date(through) : null;
  const firstDay = lastDay ? new Date(lastDay.getTime() - 29 * dayMs) : null;
  const leftLabel = firstDay ? dates.format(firstDay) : "Day 1";
  const rightLabel = lastDay ? dates.format(lastDay) : "Day 30";
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const render = () => drawTrend(element, dailyVisitors);
    render();

    const resize = new ResizeObserver(render);
    resize.observe(element);
    return () => resize.disconnect();
  }, [dailyVisitors]);

  return (
    <div className="visitor-activity__trend">
      <p className="visitor-activity__metric-label">{through ? "Visits" : "Visitors"} in the last 30 days</p>
      <p className="visitor-activity__total">{counts.format(periodVisitors)}</p>
      <canvas
        ref={canvas}
        className="visitor-activity__canvas"
        role="img"
        aria-label={`${through ? "Daily visit trend" : "Sample daily visitor trend"} over 30 days. ${dailyVisitors[0]} on ${leftLabel} and ${dailyVisitors[dailyVisitors.length - 1]} on ${rightLabel}.`}
      />
      <div className="visitor-activity__days" aria-hidden="true"><span>{leftLabel}</span><span>{rightLabel}</span></div>
    </div>
  );
}

export function VisitorActivity() {
  const heading = useId();
  const [breakdown, setBreakdown] = useState<keyof typeof breakdownLabels>("referrers");
  const [activity, setActivity] = useState<Activity | null | undefined>(import.meta.env.DEV ? sample : undefined);

  useEffect(() => {
    if (import.meta.env.DEV || !showProductionActivity) return;
    if (analyticsEnabled) startTracking();

    const lifetime = new AbortController();
    let lastStart: number | undefined;
    let pending = false;
    let displayed: Snapshot | undefined;

    async function refresh() {
      const now = performance.now();
      if (document.visibilityState !== "visible" || pending || lifetime.signal.aborted
          || (lastStart !== undefined && (!workerEndpoint || now - lastStart < refreshMs))) return;

      lastStart = now;
      pending = true;
      try {
        let newest = workerEndpoint ? await fetchSnapshot(workerEndpoint, true, lifetime.signal) : undefined;
        if (newest?.through !== new Date().toISOString().slice(0, 10)) {
          const fallback = await fetchSnapshot(asset("visitor-activity.json"), false, lifetime.signal);
          if (fallback && (!newest || compareSnapshots(fallback, newest) > 0)) newest = fallback;
        }

        if (lifetime.signal.aborted) return;
        if (newest && (!displayed || compareSnapshots(newest, displayed) >= 0)) {
          displayed = newest;
          setActivity(newest);
        } else if (!displayed) {
          setActivity(null);
        }
      } finally {
        pending = false;
      }
    }

    void refresh();
    document.addEventListener("visibilitychange", refresh);
    const interval = workerEndpoint ? window.setInterval(refresh, refreshMs) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(interval);
      lifetime.abort();
    };
  }, []);

  if (!import.meta.env.DEV && !showProductionActivity) return null;

  const updated = activity?.updatedAt ? new Date(activity.updatedAt) : undefined;

  return (
    <section className="visitor-activity" aria-labelledby={heading}>
      <header className="visitor-activity__header">
        <h2 id={heading}>Visitor Activity</h2>
        {updated ? (
          <time className="visitor-activity__caption" dateTime={activity?.updatedAt}>
            Updated {dates.format(updated)}, {times.format(updated)} UTC
          </time>
        ) : activity?.through ? (
          <time className="visitor-activity__caption" dateTime={activity.through}>
            Through {dates.format(new Date(activity.through))} (UTC)
          </time>
        ) : import.meta.env.DEV && <span className="visitor-activity__caption">Sample data</span>}
      </header>
      {activity ? <div className="visitor-activity__body">
        <Trend {...activity} />
        <div className="visitor-activity__breakdown">
          <div className="visitor-activity__switch" role="group" aria-label="Break down visitor activity by">
            {breakdownOptions.map((option) => (
              <button key={option} type="button" aria-pressed={breakdown === option} onClick={() => setBreakdown(option)}>
                {breakdownLabels[option]}
              </button>
            ))}
          </div>
          {activity[breakdown].length ? <ul className="visitor-activity__list" aria-label={`Top ${breakdown} by share of visits`}>
            {activity[breakdown].map(({ name, visitors }) => {
              const share = activity.periodVisitors ? Math.min(100, Math.round(visitors / activity.periodVisitors * 100)) : 0;
              return (
                <li key={name}>
                  <div className="visitor-activity__row"><span>{name}</span><span>{share}%</span></div>
                  <div className="visitor-activity__bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></div>
                </li>
              );
            })}
          </ul> : <p className="visitor-activity__status">No {breakdown} recorded for this period.</p>}
        </div>
      </div> : (
        <p className="visitor-activity__status" role="status">
          {activity === undefined ? "Loading visitor statistics…" : "Visitor statistics are temporarily unavailable."}
        </p>
      )}
    </section>
  );
}
