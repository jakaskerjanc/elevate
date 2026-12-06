// Geometry helpers for routes: distances, simplification and a compact text encoding of
// coordinate lists (Google's polyline algorithm, precision 5 ≈ 1 m).

export type LngLat = [number, number];

const R = 6_371_008.8; // mean Earth radius, metres
const rad = Math.PI / 180;

/** Great-circle distance in metres. */
export function distance(a: readonly number[], b: readonly number[]): number {
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance from the start to each point, in metres. */
export function cumulative(coords: readonly (readonly number[])[]): number[] {
  const out = new Array<number>(coords.length);
  let d = 0;
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) d += distance(coords[i - 1], coords[i]);
    out[i] = d;
  }
  return out;
}

/** Points every `step` metres along a straight line from a to b, both ends included. */
export function densify(a: LngLat, b: LngLat, step: number): LngLat[] {
  const n = Math.max(1, Math.ceil(distance(a, b) / step));
  const out: LngLat[] = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

/** Douglas–Peucker on lon/lat with a tolerance in metres (local equirectangular projection). */
export function simplify<T extends readonly number[]>(coords: readonly T[], tolerance: number): T[] {
  if (coords.length <= 2) return coords.slice();
  const lat0 = coords[0][1] * rad;
  const xy = coords.map((c) => [c[0] * rad * Math.cos(lat0) * R, c[1] * rad * R]);
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let worst = -1;
    let worstD = tolerance;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance(xy[i], xy[first], xy[last]);
      if (d > worstD) {
        worst = i;
        worstD = d;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return coords.filter((_, i) => keep[i]);
}

/** Simplifies until at most `max` points remain, doubling the tolerance from `start` metres. */
export function simplifyTo<T extends readonly number[]>(coords: readonly T[], max: number, start = 10): T[] {
  let tolerance = start;
  let out = simplify(coords, tolerance);
  while (out.length > max) out = simplify(coords, (tolerance *= 2));
  return out;
}

function segmentDistance(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Encodes [lng, lat] pairs with the polyline algorithm (lat first, precision 5). */
export function encodePolyline(coords: readonly LngLat[]): string {
  let out = "";
  let pLat = 0;
  let pLng = 0;
  for (const [lng, lat] of coords) {
    const iLat = Math.round(lat * 1e5);
    const iLng = Math.round(lng * 1e5);
    out += encodeNumber(iLat - pLat) + encodeNumber(iLng - pLng);
    pLat = iLat;
    pLng = iLng;
  }
  return out;
}

function encodeNumber(n: number): string {
  let v = n < 0 ? ~(n << 1) : n << 1;
  let out = "";
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return out + String.fromCharCode(v + 63);
}

/** Decodes a polyline into [lng, lat] pairs. Throws on malformed input. */
export function decodePolyline(text: string): LngLat[] {
  const out: LngLat[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      if (i >= text.length) throw new Error("truncated polyline");
      b = text.charCodeAt(i++) - 63;
      if (b < 0 || b > 63) throw new Error("invalid polyline character");
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}
