import { describe, expect, it, vi } from "vitest";
import { createProxy, FRESH_MS, STALE_MS, UPSTREAM_URL } from "../src/proxy.ts";

const ENV = { ALLOWED_ORIGINS: "https://elevate.jakas.si, http://localhost:5173" };
const SITE = "https://elevate.jakas.si";
const BODY = JSON.stringify([{ id: 1, closed: true }]);

function setup(responses: Array<Response | Error>) {
  let now = 1_000_000;
  const upstream = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more upstream responses");
    if (next instanceof Error) throw next;
    return next;
  });
  const proxy = createProxy({ fetch: upstream as unknown as typeof fetch, now: () => now });
  return {
    upstream,
    advance: (ms: number) => (now += ms),
    get: (path = "/", origin: string | null = SITE, method = "GET") =>
      proxy(
        new Request(`https://elevate-closures.example.workers.dev${path}`, {
          method,
          headers: origin ? { Origin: origin } : {},
        }),
        ENV,
      ),
  };
}

const ok = (body = BODY) => new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });

describe("closures proxy", () => {
  it("passes the PZS feed through with CORS for an allowed origin", async () => {
    const { get, upstream } = setup([ok()]);
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BODY);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toMatch(/max-age=\d+/);
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(UPSTREAM_URL);
    expect(new Headers(init.headers).get("Origin")).toBeNull();
  });

  it("accepts each configured origin and leaves CORS off for others", async () => {
    const { get } = setup([ok()]);
    expect((await get("/", "http://localhost:5173")).headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:5173",
    );
    const foreign = await get("/", "https://evil.example");
    expect(foreign.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect((await get("/", null)).headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("serves a cached copy while it is fresh and refetches after", async () => {
    const newer = JSON.stringify([{ id: 2 }]);
    const { get, upstream, advance } = setup([ok(), ok(newer)]);
    await get();
    advance(FRESH_MS - 1);
    expect(await (await get()).text()).toBe(BODY);
    expect(upstream).toHaveBeenCalledTimes(1);
    advance(2);
    expect(await (await get()).text()).toBe(newer);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("falls back to the last good copy when PZS fails, and marks it stale", async () => {
    const { get, advance } = setup([ok(), new Response("down", { status: 503 }), new Error("network")]);
    await get();
    advance(FRESH_MS + 1);
    const stale = await get();
    expect(stale.status).toBe(200);
    expect(await stale.text()).toBe(BODY);
    expect(stale.headers.get("X-Closures-Stale")).toBe("1");
    // The failure is not cached: the next request tries PZS again.
    const again = await get();
    expect(again.headers.get("X-Closures-Stale")).toBe("1");
  });

  it("returns 502 when PZS fails and there is no usable copy", async () => {
    const { get, advance } = setup([new Response("<html>", { status: 200 }), ok(), new Error("network")]);
    const bad = await get();
    expect(bad.status).toBe(502);
    expect(bad.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    await get();
    advance(STALE_MS + 1);
    expect((await get()).status).toBe(502);
  });

  it("rejects a JSON body that is not an array of sections", async () => {
    const { get } = setup([ok('{"error":"maintenance"}')]);
    expect((await get()).status).toBe(502);
  });

  it("answers preflight, refuses other methods and paths", async () => {
    const { get, upstream } = setup([]);
    const preflight = await get("/", SITE, "OPTIONS");
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toContain("GET");
    expect((await get("/", SITE, "POST")).status).toBe(405);
    expect((await get("/other")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("shares one upstream request between concurrent callers", async () => {
    const { get, upstream } = setup([ok()]);
    const [a, b] = await Promise.all([get(), get()]);
    expect(await a.text()).toBe(BODY);
    expect(await b.text()).toBe(BODY);
    expect(upstream).toHaveBeenCalledOnce();
  });
});
