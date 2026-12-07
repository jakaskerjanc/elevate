// Routing engines behind one function type, so the planner does not care who computes a leg.
// BRouter (brouter.de by default) is the primary engine; a straight line is the off-trail
// mode and the fallback when routing fails.
import { densify, distance, type LngLat } from "./geo.ts";
import { tagsPerCoordinate } from "./waytype.ts";

export interface Leg {
  /** [lng, lat] or [lng, lat, ele] from the engine. */
  coords: number[][];
  distance_m: number;
  engine: string;
  /** False for straight lines, whether chosen or a fallback after an error. */
  routed: boolean;
  /** Why routing failed, when this leg is a fallback. */
  error?: string;
  /** OSM tags of the segment ending at each coordinate (index 0 unused), when the engine gives them. */
  tags?: (string | undefined)[];
}

export interface RouteOpts {
  profile: string;
  /** Profile variables, sent as profile:<name>=<value>. */
  params?: Record<string, string | number>;
  signal?: AbortSignal;
}

export type Router = (from: LngLat, to: LngLat, opts: RouteOpts) => Promise<Leg>;

export const BROUTER_URL = "https://brouter.de/brouter";
const TIMEOUT_MS = 8000;

/** Straight line, densified every 25 m so the profile can sample the DEM along it. */
export const straightRouter: Router = async (from, to) => ({
  coords: densify(from, to, 25),
  distance_m: distance(from, to),
  engine: "straight",
  routed: false,
});

/**
 * `profiles` maps a profile name to the text of a BRouter profile that ships with the app. Such a
 * profile is uploaded (POST <base>/profile) on first use, and legs are routed with the id BRouter
 * gives it. BRouter answers an id it no longer has with HTTP 500 and no text; the profile is then
 * uploaded again, once.
 */
export function brouterRouter(
  base = BROUTER_URL,
  fetchFn: typeof fetch = (...a) => fetch(...a),
  profiles: Record<string, string> = {},
): Router {
  const ids = new Map<string, Promise<string>>();
  const profileId = (name: string, fresh = false): Promise<string> => {
    if (!(name in profiles)) return Promise.resolve(name);
    let id = ids.get(name);
    if (!id || fresh) {
      id = uploadProfile(base, profiles[name], fetchFn);
      ids.set(name, id);
      // A failed upload is tried again on the next leg.
      id.catch(() => ids.get(name) === id && ids.delete(name));
    }
    return id;
  };

  return async (from, to, { profile, params, signal }) => {
    const vars = Object.entries(params ?? {}).map(([k, v]) => `&profile:${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    const request = async (id: string) => {
      const url =
        `${base}?lonlats=${from[0].toFixed(6)},${from[1].toFixed(6)}|${to[0].toFixed(6)},${to[1].toFixed(6)}` +
        `&profile=${encodeURIComponent(id)}&alternativeidx=0&format=geojson${vars.join("")}`;
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const res = await fetchFn(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      return { res, text: await res.text() };
    };
    let { res, text } = await request(await profileId(profile));
    if (res.status === 500 && !text.trim() && profile in profiles) ({ res, text } = await request(await profileId(profile, true)));
    if (!res.ok) throw new Error(`BRouter ${res.status}: ${text.trim().slice(0, 200) || res.statusText}`);
    let json: { features?: { geometry?: { coordinates?: number[][] }; properties?: Record<string, unknown> }[] };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`BRouter: ${text.trim().slice(0, 200) || "not JSON"}`);
    }
    const feature = json.features?.[0];
    const coords = feature?.geometry?.coordinates;
    if (!coords?.length) throw new Error("BRouter: no route in the response");
    const length = Number(feature?.properties?.["track-length"]);
    const tags = tagsPerCoordinate(coords, feature?.properties?.messages);
    return { coords, distance_m: Number.isFinite(length) ? length : 0, engine: "brouter", routed: true, tags };
  };
}

/** Uploads a profile's text to BRouter; resolves to the id to route with ("custom_..."). */
async function uploadProfile(base: string, text: string, fetchFn: typeof fetch): Promise<string> {
  const res = await fetchFn(`${base}/profile`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: text,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const answer = await res.text();
  let json: { profileid?: string; error?: string } = {};
  try {
    json = JSON.parse(answer);
  } catch {
    // reported below
  }
  if (!res.ok || json.error || !json.profileid) {
    throw new Error(`BRouter did not accept the routing profile: ${(json.error ?? answer).trim().slice(0, 200) || res.status}`);
  }
  return json.profileid;
}

/**
 * Wraps a router so that a failure (error or timeout, not a cancel) becomes a straight line
 * that carries the error message.
 */
export function withFallback(router: Router): Router {
  return async (from, to, opts) => {
    try {
      return await router(from, to, opts);
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      const leg = await straightRouter(from, to, opts);
      return { ...leg, error: describeError(e) };
    }
  };
}

function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === "TimeoutError") return "BRouter did not answer in 8 s";
  // fetch() rejects with a TypeError ("Failed to fetch", "Load failed", ...) when the request
  // never got an answer: offline, server down, or blocked.
  if (e.name === "TypeError") return "BRouter could not be reached";
  return e.message;
}

/**
 * The panel's warning for legs that fell back to a straight line: how many, why, and what to do.
 * `failed` holds the legs' error messages (from withFallback); `sac` is the difficulty limit.
 */
export function routingWarning(failed: string[], sac: number): { title: string; detail: string } {
  const title = `${failed.length} ${failed.length === 1 ? "section" : "sections"} not routed`;
  const retry = "They are drawn as straight lines and routed again on your next change.";
  // BRouter's answers when no way joins the points (often only harder trails would).
  const noWay = failed.find((f) => /island|not mapped/i.test(f));
  if (noWay) {
    return {
      title,
      detail: sac < 6
        ? `BRouter found no way on trails up to T${sac}. Allow harder trails, or move the point onto a path.`
        : "BRouter found no way there. Move the point onto a path.",
    };
  }
  // BRouter stops a search that runs too long, typically a long detour around harder trails.
  if (failed.some((f) => /watchdog/i.test(f))) {
    return {
      title,
      detail: sac < 6
        ? `BRouter gave up looking for a way on trails up to T${sac}. Add a point in between, or allow harder trails.`
        : "BRouter gave up looking for a way. Add a point in between.",
    };
  }
  if (failed.includes("BRouter could not be reached")) {
    return { title, detail: `The routing server (BRouter) could not be reached: you may be offline, or it is down. ${retry}` };
  }
  if (failed.some((f) => f.startsWith("BRouter did not answer"))) {
    return { title, detail: `The routing server (BRouter) did not answer in time; it may be busy. ${retry}` };
  }
  return { title, detail: `${failed[0].replace(/\.?$/, ".")} ${retry}` };
}

/** Runs at most `n` routing requests at a time; the rest wait in order. */
export function limitConcurrency(router: Router, n: number): Router {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (from, to, opts) => {
    if (active >= n) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      opts.signal?.throwIfAborted();
      return await router(from, to, opts);
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}
