// Route statistics from an elevation series: ascent/descent with smoothing, and hiking time.

/**
 * 5-point running median: removes single-sample DEM spikes without flattening slopes. The
 * window shrinks symmetrically at the ends, so the first and last values stay as they are.
 */
export function median5(values: readonly number[]): number[] {
  return values.map((_, i) => {
    const half = Math.min(2, i, values.length - 1 - i);
    const w = values.slice(i - half, i + half + 1).sort((a, b) => a - b);
    return w[half];
  });
}

/**
 * Total ascent and descent in metres. A change counts only once the elevation has moved
 * `hysteresis` metres from the last turning point, so DEM noise on flat ground adds nothing.
 */
export function ascentDescent(elevations: readonly number[], hysteresis = 5): { ascent: number; descent: number } {
  const e = median5(elevations);
  let ascent = 0;
  let descent = 0;
  if (!e.length) return { ascent, descent };
  let ref = e[0];
  for (const v of e) {
    if (v - ref >= hysteresis) {
      ascent += v - ref;
      ref = v;
    } else if (ref - v >= hysteresis) {
      descent += ref - v;
      ref = v;
    }
  }
  return { ascent, descent };
}

/**
 * Hiking time in seconds after DIN 33466 (used by the German, Austrian and Slovenian alpine
 * clubs): 4 km/h on the flat, 300 m/h up, 500 m/h down; the larger of the horizontal and
 * vertical times plus half the smaller.
 */
export function hikingTime(distanceM: number, ascentM: number, descentM: number): number {
  const horizontal = distanceM / 4000;
  const vertical = ascentM / 300 + descentM / 500;
  return (Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2) * 3600;
}

/**
 * Distance going up and going down, in metres. The smoothed profile is resampled every `step`
 * metres; a step counts as uphill or downhill when it climbs or drops at least `minRise` metres
 * (2 % by default), so DEM noise on the flat counts as neither.
 */
export function slopeDistances(
  dist: readonly number[],
  ele: readonly (number | undefined)[],
  step = 50,
  minRise = 1,
): { up: number; down: number } {
  const d: number[] = [];
  const e: number[] = [];
  dist.forEach((x, i) => {
    const v = ele[i];
    if (v !== undefined) {
      d.push(x);
      e.push(v);
    }
  });
  const s = median5(e);
  let up = 0;
  let down = 0;
  if (d.length < 2) return { up, down };
  const at = (x: number, j: number) => {
    while (j < d.length - 2 && d[j + 1] < x) j++;
    const t = d[j + 1] > d[j] ? (x - d[j]) / (d[j + 1] - d[j]) : 0;
    return { v: s[j] + (s[j + 1] - s[j]) * Math.max(0, Math.min(1, t)), j };
  };
  const total = d[d.length - 1];
  let j = 0;
  let prev = s[0];
  for (let x = d[0]; x < total; x += step) {
    const len = Math.min(step, total - x);
    const r = at(x + len, j);
    j = r.j;
    if (r.v - prev >= minRise * (len / step)) up += len;
    else if (prev - r.v >= minRise * (len / step)) down += len;
    prev = r.v;
  }
  return { up, down };
}

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km`;
}
