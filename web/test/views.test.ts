import { describe, expect, it } from "vitest";
import { loadViews, viewHideLayers, viewMode, viewZooms, type Views } from "../scripts/views.ts";

const config: Views = { zooms: [11, 13, 15], hideLayers: ["hillshade"], viewport: { width: 1200, height: 800 }, views: [] };
const v = { id: "a", name: "a", center: [14, 46] as [number, number] };

describe("views", () => {
  it("a view without its own zooms uses the global ones", () => expect(viewZooms(v, config)).toEqual([11, 13, 15]));
  it("a view's own zooms win", () => expect(viewZooms({ ...v, zooms: [12, 13, 14] }, config)).toEqual([12, 13, 14]));
  it("a view's own hideLayers win, even empty", () => expect(viewHideLayers({ ...v, hideLayers: [] }, config)).toEqual([]));
  it("a view without hideLayers uses the global list", () => expect(viewHideLayers(v, config)).toEqual(["hillshade"]));
  it("mode defaults to terrain", () => expect(viewMode(v)).toBe("terrain"));
  it("views.json parses and every pzs view has zooms within 8-14", () => {
    const cfg = loadViews();
    const pzs = cfg.views.filter((x) => viewMode(x) === "pzs");
    expect(pzs.length).toBeGreaterThan(0);
    for (const x of pzs) expect(viewZooms(x, cfg).every((z) => z >= 8 && z <= 14)).toBe(true);
  });
  it("the five sheet views render at 12-14", () => {
    const cfg = loadViews();
    for (const x of cfg.views.filter((x) => x.id.startsWith("pzs-") && !["pzs-pohorje", "pzs-kras"].includes(x.id))) expect(viewZooms(x, cfg)).toEqual([12, 13, 14]);
  });
});
