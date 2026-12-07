import { describe, expect, it } from "vitest";
import {
  addWaypoint, clearPlan, emptyPlan, History, insertWaypoint, legSpecs, moveWaypoint, planFromParams, planFromPoints,
  planToParams, removeWaypoint, reversePlan, setAvoidClimb, setFinish, setSac, setShortest, setStart, waypointRole, type Plan,
} from "../src/route/plan.ts";
import type { LngLat } from "../src/route/geo.ts";

const pts: LngLat[] = [[13.8, 46.3], [13.81, 46.31], [13.82, 46.32], [13.83, 46.33]];
const build = (): Plan => pts.reduce((p, c) => addWaypoint(p, c), emptyPlan());

describe("plan", () => {
  it("derives one leg per pair of waypoints", () => {
    const legs = legSpecs(build());
    expect(legs).toHaveLength(3);
    expect(legs[0].mode).toBe("elevate");
    expect(new Set(legs.map((l) => l.key)).size).toBe(3);
  });

  it("changes exactly the two legs next to a moved waypoint", () => {
    const plan = build();
    const before = new Set(legSpecs(plan).map((l) => l.key));
    const moved = moveWaypoint(plan, plan.waypoints[2].id, [13.825, 46.322]);
    const changed = legSpecs(moved).filter((l) => !before.has(l.key));
    expect(changed).toHaveLength(2);
  });

  it("changes one leg when an inner waypoint is removed, two when one is inserted", () => {
    const plan = build();
    const before = new Set(legSpecs(plan).map((l) => l.key));
    expect(legSpecs(removeWaypoint(plan, plan.waypoints[1].id)).filter((l) => !before.has(l.key))).toHaveLength(1);
    expect(legSpecs(insertWaypoint(plan, 1, [13.805, 46.305])).filter((l) => !before.has(l.key))).toHaveLength(2);
  });

  it("routes straight legs into waypoints with snap off", () => {
    const plan = addWaypoint(build(), [13.84, 46.34], false);
    expect(legSpecs(plan).map((l) => l.mode)).toEqual(["elevate", "elevate", "elevate", "straight"]);
    expect(legSpecs(setSac(plan, 5)).at(-1)!.params).toEqual({});
  });

  it("keeps each leg's mode when reversed", () => {
    const plan = addWaypoint(build(), [13.84, 46.34], false);
    const modes = legSpecs(plan).map((l) => l.mode);
    const rev = reversePlan(plan);
    expect(legSpecs(rev).map((l) => l.mode)).toEqual(modes.slice().reverse());
    expect(rev.waypoints[0].lngLat).toEqual(plan.waypoints.at(-1)!.lngLat);
  });

  it("undoes and redoes", () => {
    const h = new History(emptyPlan());
    const states = [h.present];
    for (const p of pts) {
      h.push(addWaypoint(h.present, p));
      states.push(h.present);
    }
    for (let i = states.length - 2; i >= 0; i--) {
      expect(h.undo()).toBe(true);
      expect(h.present).toBe(states[i]);
    }
    expect(h.undo()).toBe(false);
    expect(h.redo()).toBe(true);
    expect(h.present).toBe(states[1]);
    h.push(setSac(h.present, 5));
    expect(h.canRedo).toBe(false);
  });

  it("round-trips through URL parameters", () => {
    const plan = setAvoidClimb(addWaypoint(build(), [13.84, 46.34], false), true);
    const params = new URLSearchParams(planToParams(plan));
    expect(params.get("c")).toBe("1");
    expect(params.get("s")).toBe("4");
    const back = planFromParams(params)!;
    expect(back.avoidClimb).toBe(true);
    // Older links with a profile still open, routed the one way there is now.
    const old = planFromParams(new URLSearchParams(`${params}&p=shortest`))!;
    expect(legSpecs(old)[0].mode).toBe("elevate");
    expect(back.waypoints.map((w) => w.lngLat)).toEqual(plan.waypoints.map((w) => w.lngLat));
    expect(back.waypoints.map((w) => w.snap)).toEqual([true, true, true, true, false]);
    expect(planFromParams(new URLSearchParams("r=%%%"))).toBeUndefined();
    expect(planToParams(emptyPlan())).toEqual({});
  });
});

describe("SAC limit", () => {
  it("adds the limit to routed legs, and to the leg key", () => {
    const base = build();
    const t4 = setSac(base, 4);
    // T6 by default, which is also the elevate profile's own default, so nothing is sent for it.
    expect(base.sac).toBe(6);
    expect(legSpecs(base)[0].params).toEqual({});
    expect(legSpecs(setSac(base, 3))[0].params).toEqual({ SAC_scale_limit: 3 });
    expect(planToParams(base).d).toBeUndefined();
    expect(legSpecs(t4)[0].params).toEqual({ SAC_scale_limit: 4 });
    expect(legSpecs(t4)[0].key).not.toBe(legSpecs(base)[0].key);
    const back = planFromParams(new URLSearchParams(planToParams(t4)))!;
    expect(back.sac).toBe(4);
    expect(setSac(base, 9).sac).toBe(6);
  });

  it("sends consider_elevation when avoiding climbs, as its own cache key", () => {
    const base = build();
    const flat = setAvoidClimb(setSac(base, 4), true);
    expect(legSpecs(flat)[0].params).toEqual({ SAC_scale_limit: 4, consider_elevation: 1 });
    expect(legSpecs(flat)[0].key).not.toBe(legSpecs(setSac(base, 4))[0].key);
  });

  it("routes by distance alone when shortest, still within the limit and with climbing", () => {
    const base = setAvoidClimb(setSac(build(), 4), true);
    const short = setShortest(base, true);
    expect(legSpecs(short)[0].params).toEqual({ SAC_scale_limit: 4, consider_elevation: 1, shortest_way: 1 });
    expect(legSpecs(setShortest(build(), true))[0].params).toEqual({ shortest_way: 1 });
    expect(legSpecs(short)[0].key).not.toBe(legSpecs(base)[0].key);
    expect(legSpecs(setShortest(short, false))[0]).toEqual(legSpecs(base)[0]);
    const back = planFromParams(new URLSearchParams(planToParams(short)))!;
    expect(back).toMatchObject({ shortest: true, sac: 4, avoidClimb: true });
    expect(planToParams(base).l).toBeUndefined();
  });
});

describe("start, finish, straight", () => {
  it("moves the ends of a route, or adds them", async () => {
    const { setStart, setFinish, setSnap } = await import("../src/route/plan.ts");
    const plan = build();
    const s = setStart(plan, [13.7, 46.2]);
    expect(s.waypoints).toHaveLength(4);
    expect(s.waypoints[0].lngLat).toEqual([13.7, 46.2]);
    expect(s.waypoints[0].id).toBe(plan.waypoints[0].id);
    const f = setFinish(plan, [13.9, 46.4]);
    expect(f.waypoints.at(-1)!.lngLat).toEqual([13.9, 46.4]);
    expect(f.waypoints).toHaveLength(4);
    // One point: Start here puts a new start before it, Finish here adds the end.
    const one = addWaypoint(emptyPlan(), [13.8, 46.3]);
    expect(setStart(one, [13.7, 46.2]).waypoints.map((w) => w.lngLat)).toEqual([[13.7, 46.2], [13.8, 46.3]]);
    expect(setFinish(one, [13.9, 46.4]).waypoints.map((w) => w.lngLat)).toEqual([[13.8, 46.3], [13.9, 46.4]]);
    expect(setStart(emptyPlan(), [13.7, 46.2]).waypoints).toHaveLength(1);
    const straight = setSnap(plan, plan.waypoints[2].id, false);
    expect(legSpecs(straight).map((l) => l.mode)).toEqual(["elevate", "straight", "elevate"]);
  });
});

describe("a finish set before the start", () => {
  const A: LngLat = [13.7, 46.2];
  const B: LngLat = [13.9, 46.4];
  const C: LngLat = [13.8, 46.3];
  const coords = (p: Plan) => p.waypoints.map((w) => w.lngLat);
  const roles = (p: Plan) => p.waypoints.map((_, i) => waypointRole(p, i));

  it("Finish here on an empty map makes the point the finish (B)", () => {
    const b = setFinish(emptyPlan(), B);
    expect(roles(b)).toEqual(["finish"]);
    expect(roles(addWaypoint(emptyPlan(), A))).toEqual(["start"]);
  });

  it("the next point added becomes the start, before the finish", () => {
    const ab = addWaypoint(setFinish(emptyPlan(), B), A);
    expect(coords(ab)).toEqual([A, B]);
    expect(roles(ab)).toEqual(["start", "finish"]);
    expect(ab.loneFinish).toBeUndefined();
    // Shift+click: a straight leg from the new start to the finish.
    expect(legSpecs(addWaypoint(setFinish(emptyPlan(), B), A, false))[0].mode).toBe("straight");
    // Then points go on after the finish, as always.
    expect(coords(addWaypoint(ab, C))).toEqual([A, B, C]);
  });

  it("Start here adds the start, Finish here moves the lone finish", () => {
    const b = setFinish(emptyPlan(), B);
    expect(coords(setStart(b, A))).toEqual([A, B]);
    const moved = setFinish(b, C);
    expect(coords(moved)).toEqual([C]);
    expect(roles(moved)).toEqual(["finish"]);
    expect(moved.waypoints[0].id).toBe(b.waypoints[0].id);
  });

  it("removing the start of a two-point route leaves the finish; removing the finish leaves the start", () => {
    const ab = planFromPoints([A, B]);
    expect(roles(removeWaypoint(ab, ab.waypoints[0].id))).toEqual(["finish"]);
    expect(roles(removeWaypoint(ab, ab.waypoints[1].id))).toEqual(["start"]);
    expect(removeWaypoint(removeWaypoint(ab, ab.waypoints[0].id), ab.waypoints[1].id).loneFinish).toBeUndefined();
    const abc = planFromPoints([A, C, B]);
    expect(roles(removeWaypoint(abc, abc.waypoints[0].id))).toEqual(["start", "finish"]);
  });

  it("reversing swaps a lone start and finish; clearing forgets it", () => {
    const b = setFinish(emptyPlan(), B);
    expect(roles(reversePlan(b))).toEqual(["start"]);
    expect(roles(reversePlan(reversePlan(b)))).toEqual(["finish"]);
    expect(clearPlan(b).loneFinish).toBeUndefined();
  });

  it("survives the link and storage form", () => {
    const b = setFinish(emptyPlan(), B);
    expect(planToParams(b).f).toBe("1");
    expect(roles(planFromParams(new URLSearchParams(planToParams(b)))!)).toEqual(["finish"]);
    expect(planToParams(addWaypoint(emptyPlan(), A)).f).toBeUndefined();
    // f only means something with one point.
    expect(planFromParams(new URLSearchParams(`${new URLSearchParams(planToParams(planFromPoints([A, B])))}&f=1`))!.loneFinish).toBeUndefined();
  });
});
