import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fetchVisitorActivity } from "../../scripts/goatcounter-snapshot.mjs";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      const stub = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stub)}` };
    }
    return nextResolve(specifier, context);
  },
});
const { default: worker, VisitorActivityStore } = await import("./index.mjs");
hooks.deregister();

const endpoint = "https://example.workers.dev/visitor-activity.json";
const homepageUrl = "https://polarisftl.github.io/";
const mockToken = "test-read-only-token";

function sampleStatistics(url) {
  const lastDay = url.searchParams.get("end").slice(0, 10);
  switch (url.pathname) {
    case "/api/v0/stats/total":
      return { total: 4, stats: [{ day: lastDay, daily: 4 }] };
    case "/api/v0/stats/toprefs":
      return { stats: [
        { name: "github.com/private/path?key=private", count: 2, ref_scheme: "h" },
        { name: "https://www.github.com/other", count: 1, ref_scheme: "h" },
        { name: "", count: 1, ref_scheme: "o" },
      ] };
    case "/api/v0/stats/locations":
      return { stats: [{ name: "China", count: 2 }] };
    default:
      throw new Error("Unexpected request");
  }
}

function fixture(t) {
  const rows = new Map();
  const storage = {
    async get(key) { return rows.get(key); },
    async put(key, value) { rows.set(key, value); },
  };
  const env = {
    GOATCOUNTER_SITE: "polarisftl",
    GOATCOUNTER_API_TOKEN: mockToken,
    HOMEPAGE_URL: homepageUrl,
    VISITOR_ACTIVITY: {
      getByName(name) {
        assert.equal(name, "homepage");
        return object;
      },
    },
  };
  let object = new VisitorActivityStore({ storage }, env);
  const cache = new Map();
  const pending = [];
  const caches = { default: {
    async match(key) { return cache.get(key.url)?.clone(); },
    async put(key, response) { cache.set(key.url, response); },
  } };
  t.mock.method(globalThis, "fetch", async (url) => Response.json(sampleStatistics(url)));
  Object.defineProperty(globalThis, "caches", { configurable: true, value: caches });
  t.after(() => { delete globalThis.caches; });

  return {
    env,
    cache,
    fetch(url = endpoint, method = "GET") {
      return worker.fetch(new Request(url, { method }), env, {
        waitUntil(promise) { pending.push(promise); },
      });
    },
    async drainCache() { await Promise.all(pending.splice(0)); },
    restart() { object = new VisitorActivityStore({ storage }, env); },
  };
}

test("shared aggregation preserves completed days and includes today for live snapshots", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.hostname, "polarisftl.goatcounter.com");
    assert.equal(url.searchParams.get("include_paths"), "/academic-homepage");
    assert.equal(url.searchParams.get("path_by_name"), "true");
    assert.equal(options.headers.Authorization, `Bearer ${mockToken}`);
    assert.equal(options.redirect, "manual");
    requests.push(url);
    return Response.json(sampleStatistics(url));
  });
  const args = {
    site: "polarisftl", token: mockToken, homepageUrl: `${homepageUrl}Academic-Homepage/`,
    now: Date.parse("2026-12-09T04:51:22Z"),
  };
  const daily = await fetchVisitorActivity(args);
  const live = await fetchVisitorActivity({ ...args, includeToday: true });

  assert.equal(requests.length, 6);
  assert.equal(daily.through, "2026-12-08");
  assert.equal(live.through, "2026-12-09");
  for (const url of requests.slice(0, 3)) {
    assert.equal(url.searchParams.get("start"), "2026-11-09T00:00:00.000Z");
    assert.equal(url.searchParams.get("end"), "2026-12-08T23:00:00.000Z");
  }
  for (const url of requests.slice(3)) {
    assert.equal(url.searchParams.get("start"), "2026-11-10T00:00:00.000Z");
    assert.equal(url.searchParams.get("end"), "2026-12-09T04:00:00.000Z");
  }
  assert.equal(live.updatedAt, "2026-12-09T04:51:22.000Z");
  assert.deepEqual(live.dailyVisitors, [...new Array(29).fill(0), 4]);
  assert.deepEqual(live.referrers, [{ name: "GitHub", visitors: 3 }, { name: "Direct", visitors: 1 }]);
});

test("public bootstrap and a concurrent scheduled refresh share one upstream request batch", async (t) => {
  const f = fixture(t);
  const release = Promise.withResolvers();
  const started = Promise.withResolvers();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (++calls === 3) started.resolve();
    await release.promise;
    return Response.json(sampleStatistics(url));
  });

  assert.equal((await f.fetch(endpoint, "HEAD")).status, 503);
  assert.equal((await f.fetch(endpoint, "POST")).status, 405);
  assert.equal((await f.fetch(new URL("/other", endpoint))).status, 404);
  assert.equal(calls, 0);
  const first = f.fetch();
  await started.promise;
  const second = f.fetch(`${endpoint}?ignored=1`);
  const cron = worker.scheduled({}, f.env);
  await new Promise(setImmediate);
  assert.equal(calls, 3);
  release.resolve();
  const [response, concurrent] = await Promise.all([first, second, cron]);
  assert.equal(response.status, 200);
  assert.equal(concurrent.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://polarisftl.github.io");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=60, s-maxage=60");
  assert.equal((await response.json()).periodVisitors, 4);
  await f.drainCache();
  assert.equal(f.cache.size, 1);
  const head = await f.fetch(`${endpoint}?ignored=2`, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(calls, 3);
});

test("refresh failures leave the durable snapshot intact across object restarts", async (t) => {
  const f = fixture(t);
  const first = await f.fetch();
  const saved = await first.json();
  await f.drainCache();
  f.cache.clear();
  t.mock.method(globalThis, "fetch", async () => new Response("PRIVATE UPSTREAM BODY", { status: 503 }));
  await assert.rejects(worker.scheduled({}, f.env), /GoatCounter stats\/(total|toprefs|locations) returned HTTP 503/);
  f.restart();
  const response = await f.fetch();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), saved);
});

test("failed bootstrap persists its cooldown without preventing scheduled retries", async (t) => {
  const f = fixture(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("PRIVATE UPSTREAM BODY", { status: 503 });
  });
  const unavailable = await f.fetch();
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("Retry-After"), "60");
  assert.equal(unavailable.headers.get("Cache-Control"), "no-store");
  assert.equal((await unavailable.text()).includes("PRIVATE UPSTREAM BODY"), false);
  assert.equal(calls, 3);
  f.restart();
  await f.fetch();
  assert.equal(calls, 3);
  await assert.rejects(worker.scheduled({}, f.env), /HTTP 503/);
  assert.equal(calls, 6);
});
