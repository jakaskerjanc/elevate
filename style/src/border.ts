// The state border mask: everything outside Slovenia and a 1.5 km margin is painted over, so the
// terrain, the hiking map, the elevation layers (relief, hillshade, contours) and the vector data
// stop at the border like the GURS orthophoto does (it has no imagery outside the country). The
// mask sits under each base set's labels, so names near the border stay whole. The polygon is
// the OSM border relation, extracted by web/scripts/build-border.ts, simplified and buffered here.
import { readFileSync } from "node:fs";
import buffer from "@turf/buffer";
import type { GeoJSONSourceSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Layer } from "./util.ts";

export const BORDER_SOURCE = "border-mask";

type Pt = [number, number];

/** Douglas-Peucker, iterative (the border has tens of thousands of points). */
function simplify(points: Pt[], tolerance: number): Pt[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const t2 = tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let far = -1;
    let farD = t2;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** How far the mask lies outside the border, so the border line and the map's edge stay whole. */
export const PADDING_KM = 1.5;

/**
 * The mask source: one polygon covering the world with Slovenia, widened by PADDING_KM, cut out
 * of it. The border is simplified first (`tolerance`, degrees; 1.5e-4 is about 15 m), then
 * buffered, then simplified again more coarsely: the padded edge is smooth and its exact
 * position does not matter, so the second pass keeps style.json small.
 */
export function borderSource(file: string, tolerance = 1.5e-4): GeoJSONSourceSpecification {
  const feature = JSON.parse(readFileSync(file, "utf8"));
  const rings: Pt[][] = [];
  for (const [ring] of feature.geometry.coordinates as Pt[][][]) {
    const padded = buffer({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [simplify(ring, tolerance)] } }, PADDING_KM, { units: "kilometers", steps: 4 });
    const polygons = padded!.geometry.type === "Polygon" ? [padded!.geometry.coordinates] : padded!.geometry.coordinates;
    for (const [outer] of polygons) rings.push(simplify(outer as Pt[], 3e-4).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4] as Pt));
  }
  const world: Pt[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  return { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ...rings] } } as never };
}

/** The mask layer; each base set carries its own copy, below that set's labels and symbols. */
export const borderMask = (id: string): Layer => ({ id, type: "fill", source: BORDER_SOURCE, paint: { "fill-color": "#ffffff", "fill-antialias": true } });
