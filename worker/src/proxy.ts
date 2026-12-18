// Relays the PZS closed-sections feed with CORS headers for the Elevate site. The feed itself
// only allows https://poti.pzs.si. The last good copy is kept in the isolate's memory: fresh for
// FRESH_MS, and served marked stale for up to STALE_MS while PZS is down.

export const UPSTREAM_URL = "https://mapzs.pzs.si/api/pzs/sections/closed";
export const FRESH_MS = 5 * 60_000;
export const STALE_MS = 24 * 60 * 60_000;
const UPSTREAM_TIMEOUT_MS = 15_000;
const BROWSER_MAX_AGE_S = 300;

export interface Env {
  /** Comma-separated origins allowed to read the response. */
  ALLOWED_ORIGINS: string;
}

interface Deps {
  fetch: typeof fetch;
  now: () => number;
}

interface Copy {
  body: string;
  fetchedAt: number;
}

export function createProxy(deps: Deps) {
  let copy: Copy | undefined;
  let pending: Promise<Copy> | undefined;

  async function load(): Promise<Copy> {
    const response = await deps.fetch(UPSTREAM_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`PZS answered HTTP ${response.status}`);
    const body = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error("PZS answered with something other than JSON");
    }
    if (!Array.isArray(parsed)) throw new Error("PZS answered with JSON that is not a list of sections");
    return { body, fetchedAt: deps.now() };
  }

  /** One upstream request at a time; concurrent callers share it. */
  function refresh(): Promise<Copy> {
    pending ??= load()
      .then((next) => (copy = next))
      .finally(() => (pending = undefined));
    return pending;
  }

  return async function handle(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (new URL(request.url).pathname !== "/") return text("Not found", 404, cors);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { ...cors, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Max-Age": "86400" },
      });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return text("Method not allowed", 405, { ...cors, Allow: "GET, HEAD, OPTIONS" });
    }

    const now = deps.now();
    if (copy && now - copy.fetchedAt < FRESH_MS) return json(copy, cors, false);
    try {
      return json(await refresh(), cors, false);
    } catch (error) {
      if (copy && now - copy.fetchedAt < STALE_MS) return json(copy, cors, true);
      console.error("PZS closures fetch failed", error);
      return text("PZS closures are unavailable right now", 502, cors);
    }
  };
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allowed = env.ALLOWED_ORIGINS.split(",").map((item) => item.trim());
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(copy: Copy, cors: Record<string, string>, stale: boolean): Response {
  const headers: Record<string, string> = {
    ...cors,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": `public, max-age=${stale ? 60 : BROWSER_MAX_AGE_S}`,
    "Last-Modified": new Date(copy.fetchedAt).toUTCString(),
  };
  if (stale) headers["X-Closures-Stale"] = "1";
  return new Response(copy.body, { status: 200, headers });
}

function text(message: string, status: number, headers: Record<string, string>): Response {
  return new Response(message, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}
