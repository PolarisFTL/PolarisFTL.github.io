import { DurableObject } from "cloudflare:workers";
import { fetchVisitorActivity } from "../../scripts/goatcounter-snapshot.mjs";

const pathname = "/visitor-activity.json";
const retryDelaySeconds = 60;
const cacheControl = "public, max-age=60, s-maxage=60";

function store(env) {
  return env.VISITOR_ACTIVITY.getByName("homepage");
}

function respond(env, body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": new URL(env.HOMEPAGE_URL).origin,
      "Cache-Control": status === 200 ? cacheControl : "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export class VisitorActivityStore extends DurableObject {
  #refreshing;

  async getSnapshot(allowBootstrap) {
    const snapshot = await this.ctx.storage.get("snapshot");
    if (snapshot || !allowBootstrap) return snapshot;
    // A fresh deployment can start serving data before its first scheduled run.
    const lastAttempt = await this.ctx.storage.get("lastAttempt");
    if (this.#refreshing || lastAttempt === undefined || Date.now() - lastAttempt >= retryDelaySeconds * 1000) {
      await this.refresh().catch(() => {});
    }
    return this.ctx.storage.get("snapshot");
  }

  async refresh() {
    this.#refreshing ??= this.#refresh().finally(() => {
      this.#refreshing = undefined;
    });
    await this.#refreshing;
  }

  async #refresh() {
    const now = Date.now();
    await this.ctx.storage.put("lastAttempt", now);

    const snapshot = await fetchVisitorActivity({
      site: this.env.GOATCOUNTER_SITE,
      token: this.env.GOATCOUNTER_API_TOKEN,
      homepageUrl: this.env.HOMEPAGE_URL,
      includeToday: true,
      now,
    });
    // Replace the stored snapshot only after all aggregate data pass validation.
    await this.ctx.storage.put("snapshot", snapshot);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== pathname) return respond(env, { error: "Not found" }, 404);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return respond(env, { error: "Method not allowed" }, 405, { Allow: "GET, HEAD" });
    }

    const cacheKey = new Request(new URL(pathname, url));
    const cache = caches.default;
    let response = await cache.match(cacheKey).catch(() => undefined);
    if (!response) {
      const snapshot = await store(env).getSnapshot(request.method === "GET").catch(() => undefined);
      if (snapshot) {
        response = respond(env, snapshot);
        ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      } else {
        response = respond(env, { error: "Visitor statistics are temporarily unavailable" }, 503, {
          "Retry-After": String(retryDelaySeconds),
        });
      }
    }
    return request.method === "HEAD"
      ? new Response(null, { status: response.status, headers: response.headers })
      : response;
  },

  async scheduled(_controller, env) {
    await store(env).refresh();
  },
};
