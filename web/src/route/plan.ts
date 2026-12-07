// The route plan as immutable values: waypoints and the routing settings. Every edit returns
// a new plan; History keeps snapshots for undo/redo. Legs are derived from the plan and keyed
// by their ends and mode, so the planner's leg cache makes undo free of requests.
import { decodePolyline, encodePolyline, type LngLat } from "./geo.ts";

/**
 * Every routed leg uses elevate's own BRouter profile (elevate.brf, uploaded by the router): BRouter's
 * hiking-mountain with via ferratas graded like paths and a milder penalty for harder grades. Its
 * settings are the user's choices: the hardest trail grade (SAC_scale_limit), whether to reduce
 * climbing (consider_elevation), and whether to count distance alone (shortest_way) instead of
 * preferring easier, better trails. The three combine; the grade limit always holds.
 * Off-trail legs are straight lines, chosen per waypoint.
 */
export const BROUTER_PROFILE = "elevate";
/**
 * Hardest SAC grade a route may use. T6 by default: no grade is ruled out, and the profile
 * still prefers easier trails when there is a choice. The user lowers it to stay off hard trails.
 */
export const DEFAULT_SAC = 6;
/** The profile's own SAC_scale_limit, so it need not be sent. */
const PROFILE_SAC = 6;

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
  /**
   * Shortest way on any trail: distance alone counts. `sac` and `avoidClimb` are then ignored,
   * and kept for when it is turned off.
   */
  shortest: boolean;
  /**
   * The only waypoint is the finish (B), set before any start: the next point added goes before
   * it, as the start. Only ever set when there is exactly one waypoint.
   */
  loneFinish?: true;
}

/** What a waypoint is to the route: its start (A), its finish (B) or a point between. */
export type Role = "start" | "finish" | "via";
export function waypointRole(plan: Plan, index: number): Role {
  const n = plan.waypoints.length;
  if (n === 1) return plan.loneFinish ? "finish" : "start";
  return index === 0 ? "start" : index === n - 1 ? "finish" : "via";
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

export const emptyPlan = (sac = DEFAULT_SAC, avoidClimb = false, shortest = false): Plan => ({ waypoints: [], sac, avoidClimb, shortest });

let nextId = 1;
const newId = () => `w${nextId++}`;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const at = (lngLat: LngLat): LngLat => [round6(lngLat[0]), round6(lngLat[1])];

/** The plan with new waypoints; `loneFinish` is kept only when asked for and there is one point. */
function withWaypoints(plan: Plan, waypoints: Waypoint[], loneFinish = false): Plan {
  const { loneFinish: _, ...rest } = plan;
  return loneFinish && waypoints.length === 1 ? { ...rest, waypoints, loneFinish: true } : { ...rest, waypoints };
}

export function legSpecs(plan: Plan): LegSpec[] {
  const legs: LegSpec[] = [];
  for (let i = 1; i < plan.waypoints.length; i++) {
    const from = plan.waypoints[i - 1].lngLat;
    const to = plan.waypoints[i].lngLat;
    const mode = plan.waypoints[i].snap ? BROUTER_PROFILE : "straight";
    const params: Record<string, number> = {};
    if (mode !== "straight") {
      if (plan.sac !== PROFILE_SAC) params.SAC_scale_limit = plan.sac;
      if (plan.avoidClimb) params.consider_elevation = 1;
      if (plan.shortest) params.shortest_way = 1;
    }
    const extra = Object.entries(params).map(([k, v]) => `;${k}=${v}`).join("");
    legs.push({ key: `${from.join(",")}|${to.join(",")}|${mode}${extra}`, from, to, mode, params });
  }
  return legs;
}

/**
 * Adds a point at the end of the route. With only a finish set, the point is the start instead,
 * and `snap` sets the leg from it to the finish.
 */
export function addWaypoint(plan: Plan, lngLat: LngLat, snap = true): Plan {
  const point = { id: newId(), lngLat: at(lngLat), snap: true };
  if (plan.loneFinish) return withWaypoints(plan, [point, { ...plan.waypoints[0], snap }]);
  return withWaypoints(plan, [...plan.waypoints, { ...point, snap }]);
}

/** Inserts a waypoint before position `index` (1 = between the first and second). */
export function insertWaypoint(plan: Plan, index: number, lngLat: LngLat): Plan {
  const waypoints = plan.waypoints.slice();
  // The new point splits a leg; both halves keep that leg's straight/routed mode.
  waypoints.splice(index, 0, { id: newId(), lngLat: at(lngLat), snap: plan.waypoints[index]?.snap ?? true });
  return withWaypoints(plan, waypoints);
}

export const moveWaypoint = (plan: Plan, id: string, lngLat: LngLat): Plan => ({
  ...plan,
  waypoints: plan.waypoints.map((w) => (w.id === id ? { ...w, lngLat: at(lngLat) } : w)),
});

/** Removes a point. Removing the start of a two-point route leaves its finish, still the finish. */
export function removeWaypoint(plan: Plan, id: string): Plan {
  const index = plan.waypoints.findIndex((w) => w.id === id);
  if (index < 0) return plan;
  const waypoints = plan.waypoints.filter((w) => w.id !== id);
  return withWaypoints(plan, waypoints, plan.waypoints.length === 2 ? index === 0 : !!plan.loneFinish);
}

export const setAvoidClimb = (plan: Plan, avoidClimb: boolean): Plan => ({ ...plan, avoidClimb });
export const setShortest = (plan: Plan, shortest: boolean): Plan => ({ ...plan, shortest });

/** Straight (snap false) or routed leg into a waypoint. */
export const setSnap = (plan: Plan, id: string, snap: boolean): Plan => ({
  ...plan,
  waypoints: plan.waypoints.map((w) => (w.id === id ? { ...w, snap } : w)),
});

/**
 * "Start here": moves the start of a route. A single point (start or finish) gets a new start
 * before it; on an empty map it is the start.
 */
export function setStart(plan: Plan, lngLat: LngLat): Plan {
  const w = plan.waypoints;
  if (w.length >= 2) return withWaypoints(plan, [{ ...w[0], lngLat: at(lngLat) }, ...w.slice(1)]);
  return withWaypoints(plan, [{ id: newId(), lngLat: at(lngLat), snap: true }, ...w]);
}

/**
 * "Finish here": moves the finish of a route (also a lone finish). A lone start gets the finish
 * after it; on an empty map the point is a finish, and the next point added is the start.
 */
export function setFinish(plan: Plan, lngLat: LngLat): Plan {
  const w = plan.waypoints;
  if (w.length >= 2 || plan.loneFinish) {
    return withWaypoints(plan, [...w.slice(0, -1), { ...w[w.length - 1], lngLat: at(lngLat) }], plan.loneFinish);
  }
  if (!w.length) return withWaypoints(plan, [{ id: newId(), lngLat: at(lngLat), snap: true }], true);
  return addWaypoint(plan, lngLat);
}

/** Removes every point. */
export const clearPlan = (plan: Plan): Plan => withWaypoints(plan, []);
export const setSac = (plan: Plan, sac: number): Plan => ({ ...plan, sac: Math.min(6, Math.max(1, Math.round(sac))) });

/** Reverses the route; each leg keeps its mode (the straight flag moves to the leg's other end). */
export function reversePlan(plan: Plan): Plan {
  const w = plan.waypoints;
  if (w.length === 1) return withWaypoints(plan, [{ ...w[0], snap: true }], !plan.loneFinish);
  return withWaypoints(plan, w.map((_, i) => ({ ...w[w.length - 1 - i], snap: i === 0 ? true : w[w.length - i].snap })));
}

export function planFromPoints(points: readonly LngLat[], sac = DEFAULT_SAC, avoidClimb = false, shortest = false): Plan {
  return points.reduce((p, c) => addWaypoint(p, c), emptyPlan(sac, avoidClimb, shortest));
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
 * c = 1 to reduce climbing, l = 1 for the shortest way (length only), s = indices of waypoints
 * reached by a straight leg, f = 1 when the
 * only point is the finish. (Older links may carry p = profile; it is ignored.)
 */
export function planToParams(plan: Plan): Record<string, string> {
  if (!plan.waypoints.length) return {};
  const out: Record<string, string> = { r: encodePolyline(plan.waypoints.map((w) => w.lngLat)) };
  if (plan.sac !== DEFAULT_SAC) out.d = String(plan.sac);
  if (plan.avoidClimb) out.c = "1";
  if (plan.shortest) out.l = "1";
  const straight = plan.waypoints.flatMap((w, i) => (i > 0 && !w.snap ? [i] : []));
  if (straight.length) out.s = straight.join(",");
  if (plan.loneFinish) out.f = "1";
  return out;
}

export function planFromParams(params: URLSearchParams): Plan | undefined {
  const r = params.get("r");
  if (!r) return undefined;
  const straight = new Set((params.get("s") ?? "").split(",").filter(Boolean).map(Number));
  const d = Number(params.get("d"));
  const sac = Number.isInteger(d) && d >= 1 && d <= 6 ? d : DEFAULT_SAC;
  try {
    const plan = planFromPoints(decodePolyline(r), sac, params.get("c") === "1", params.get("l") === "1");
    const waypoints = plan.waypoints.map((w, i) => (straight.has(i) ? { ...w, snap: false } : w));
    return withWaypoints(plan, waypoints, params.get("f") === "1");
  } catch {
    return undefined;
  }
}
