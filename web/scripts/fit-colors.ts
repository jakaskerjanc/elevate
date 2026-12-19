// Pure helpers for fit-pzs-colors.ts: probe decoding, Lab conversion, per-band colour statistics.
export type Lab = [number, number, number];
export type Sample = { cls: string; elev: number; lab: Lab };
export type BandRow = { cls: string; band: number; n: number; median: Lab; hex: string };

/** The elevation probe paints red = elevation / 10 m (0 m → 0, 2550 m → 255). */
export const elevationFromProbe = (r: number): number => r * 10;

const lin = (u: number) => ((u /= 255) <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const finv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
const gamma = (u: number) => (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055);

/** sRGB (0-255) → CIELAB (D65), as in compare.ts. */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToHex([L, a, b]: Lab): string {
  const fy = (L + 16) / 116;
  const X = 0.95047 * finv(fy + a / 500);
  const Y = finv(fy);
  const Z = 1.08883 * finv(fy - b / 200);
  const rgb = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
  return "#" + rgb.map((u) => Math.round(Math.min(1, Math.max(0, gamma(u))) * 255).toString(16).padStart(2, "0")).join("");
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Median Lab colour of the samples of each class in each `bandM` metre elevation band. */
export function bandStats(samples: Sample[], bandM: number): BandRow[] {
  const groups = new Map<string, Sample[]>();
  for (const s of samples) {
    const band = Math.floor(s.elev / bandM) * bandM;
    const key = `${s.cls}\t${band}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups]
    .map(([key, g]) => {
      const [cls, band] = key.split("\t");
      const med: Lab = [median(g.map((s) => s.lab[0])), median(g.map((s) => s.lab[1])), median(g.map((s) => s.lab[2]))];
      return { cls, band: Number(band), n: g.length, median: med, hex: labToHex(med) };
    })
    .sort((a, b) => a.cls.localeCompare(b.cls) || a.band - b.band);
}
