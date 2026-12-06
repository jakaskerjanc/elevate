// The route plan as immutable values: waypoints and the routing settings. Every edit returns
// a new plan; History keeps snapshots for undo/redo. Legs are derived from the plan and keyed
// by their ends and mode, so the planner's leg cache makes undo free of requests.
import { decodePolyline, encodePolyline, type LngLat } from "./geo.ts";

/**
 * Every routed leg uses BRouter's hiking-mountain profile. Its two settings are the user's
 * choices: the hardest trail grade (SAC_scale_limit) and whether to reduce climbing
 * (consider_elevation, which makes it route like BRouter's plain hiking profile).
 * Off-trail legs are straight lines, chosen per waypoint.
 */
export const BROUTER_PROFILE = "hiking-mountain";
/**
 * Hardest SAC grade a route may use. T6 by default: no grade is ruled out, and the profile
 * still prefers easier trails when there is a choice. The user lowers it to stay off hard trails.
 */
export const DEFAULT_SAC = 6;
/** BRouter's own SAC_scale_limit when none is sent. */
const BROUTER_SAC = 3;

export interface Waypoint {
  id: string;
  lngLat: LngLat;
  /** False: the leg arriving at this waypoint is a straight line (off-trail). */
  snap: boolean;
}

export interface Plan {
  waypoints: readonly Waypoint[];
  /** Hardest trail grade (SAC), 1-6. */
  sac: number;
  /** Prefer routes with less climbing. */
  avoidClimb: boolean;
}

export interface LegSpec {
  key: string;
  from: LngLat;
  to: LngLat;
  /** A BRouter profile, or "straight". */
  mode: string;
  /** BRouter profile variables (profile:<name>=<value>). */
  params: Record<string, number>;
}

export const emptyPlan = (sac = DEFAULT_SAC, avoidClimb = false): Plan => ({ waypoints: [], sac, avoidClimb });

let nextId = 1;
const newId = () => `w${nextId++}`;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const at = (lngLat: LngLat): LngLat => [round6(lngLat[0]), round6(lngLat[1])];

export function legSpecs(plan: Plan): LegSpec[] {
  const legs: LegSpec[] = [];
  for (let i = 1; i < plan.waypoints.length; i++) {
    const from = plan.waypoints[i - 1].lngLat;
    const to = plan.waypoints[i].lngLat;
    const mode = plan.waypoints[i].snap ? BROUTER_PROFILE : "straight";
    const params: Record<string, number> = {};
    if (mode !== "straight" && plan.sac !== BROUTER_SAC) params.SAC_scale_limit = plan.sac;
    if (mode !== "straight" && plan.avoidClimb) params.consider_elevation = 1;
    const extra = Object.entries(params).map(([k, v]) => `;${k}=${v}`).join("");
    legs.push({ key: `${from.join(",")}|${to.join(",")}|${mode}${extra}`, from, to, mode, params });
  }
  return legs;
}

export const addWaypoint = (plan: Plan, lngLat: LngLat, snap = true): Plan => ({
  ...plan,
  waypoints: [...plan.waypoints, { id: newId(), lngLat: at(lngLat), snap }],
});

/** Inserts a waypoint before position `index` (1 = between the first and second). */
export function insertWaypoint(plan: Plan, index: number, lngLat: LngLat): Plan {
  const waypoints = plan.waypoints.slice();
  // The new point splits a leg; both halves keep that leg's straight/routed mode.
  waypoints.splice(index, 0, { id: newId(), lngLat: at(lngLat), snap: plan.waypoints[index]?.snap ?? true });
  return { ...plan, waypoints };
}

export const moveWaypoint = (plan: Plan, id: string, lngLat: LngLat): Plan => ({
  ...plan,
  waypoints: plan.waypoints.map((w) => (w.id === id ? { ...w, lngLat: at(lngLat) } : w)),
});

export const removeWaypoint = (plan: Plan, id: string): Plan => ({
  ...plan,
  waypoints: plan.waypoints.filter((w) => w.id !== id),
});

export const setAvoidClimb = (plan: Plan, avoidClimb: boolean): Plan => ({ ...plan, avoidClimb });

/** Straight (snap false) or routed leg into a waypoint. */
export const setSnap = (plan: Plan, id: string, snap: boolean): Plan => ({
  ...plan,
  waypoints: plan.waypoints.map((w) => (w.id === id ? { ...w, snap } : w)),
});

/** "Start here": moves the start of a route; a single point gets a new start before it. */
export function setStart(plan: Plan, lngLat: LngLat): Plan {
  const w = plan.waypoints;
  if (w.length >= 2) return { ...plan, waypoints: [{ ...w[0], lngLat: at(lngLat) }, ...w.slice(1)] };
  return { ...plan, waypoints: [{ id: newId(), lngLat: at(lngLat), snap: true }, ...w] };
}

/** "Finish here": moves the end of a route; with fewer than two points it adds the end. */
export function setFinish(plan: Plan, lngLat: LngLat): Plan {
  const w = plan.waypoints;
  if (w.length >= 2) return { ...plan, waypoints: [...w.slice(0, -1), { ...w[w.length - 1], lngLat: at(lngLat) }] };
  return addWaypoint(plan, lngLat);
}
export const setSac = (plan: Plan, sac: number): Plan => ({ ...plan, sac: Math.min(6, Math.max(1, Math.round(sac))) });

/** Reverses the route; each leg keeps its mode (the straight flag moves to the leg's other end). */
export function reversePlan(plan: Plan): Plan {
  const w = plan.waypoints;
  return {
    ...plan,
    waypoints: w.map((_, i) => ({ ...w[w.length - 1 - i], snap: i === 0 ? true : w[w.length - i].snap })),
  };
}

export function planFromPoints(points: readonly LngLat[], sac = DEFAULT_SAC, avoidClimb = false): Plan {
  return points.reduce((p, c) => addWaypoint(p, c), emptyPlan(sac, avoidClimb));
}

/** Undo/redo over plan snapshots. */
export class History {
  present: Plan;
  private past: Plan[] = [];
  private future: Plan[] = [];
  private readonly limit: number;
  constructor(present: Plan, limit = 200) {
    this.present = present;
    this.limit = limit;
  }

  push(next: Plan): void {
    if (next === this.present) return;
    this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = next;
    this.future = [];
  }
  undo(): boolean {
    const prev = this.past.pop();
    if (!prev) return false;
    this.future.push(this.present);
    this.present = prev;
    return true;
  }
  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.present);
    this.present = next;
    return true;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
}

/**
 * URL/storage form: r = polyline of the waypoints, d = SAC limit (when not the default),
 * c = 1 to reduce climbing, s = indices of waypoints reached by a straight leg. (Older links
 * may carry p = profile; it is ignored.)
 */
export function planToParams(plan: Plan): Record<string, string> {
  if (!plan.waypoints.length) return {};
  const out: Record<string, string> = { r: encodePolyline(plan.waypoints.map((w) => w.lngLat)) };
  if (plan.sac !== DEFAULT_SAC) out.d = String(plan.sac);
  if (plan.avoidClimb) out.c = "1";
  const straight = plan.waypoints.flatMap((w, i) => (i > 0 && !w.snap ? [i] : []));
  if (straight.length) out.s = straight.join(",");
  return out;
}

export function planFromParams(params: URLSearchParams): Plan | undefined {
  const r = params.get("r");
  if (!r) return undefined;
  const straight = new Set((params.get("s") ?? "").split(",").filter(Boolean).map(Number));
  const d = Number(params.get("d"));
  const sac = Number.isInteger(d) && d >= 1 && d <= 6 ? d : DEFAULT_SAC;
  try {
    const plan = planFromPoints(decodePolyline(r), sac, params.get("c") === "1");
    return { ...plan, waypoints: plan.waypoints.map((w, i) => (straight.has(i) ? { ...w, snap: false } : w)) };
  } catch {
    return undefined;
  }
}
