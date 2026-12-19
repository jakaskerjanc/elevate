// Pure helpers for reading GURS REZI (register of geographical names) shapefiles and turning
// them into the point names the tiles carry. See build-rezi.ts for the CLI.

/** A dBASE III table as one string record per live row, keyed by field name. */
export function parseDbf(buf: Uint8Array, encoding: string): Record<string, string>[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = v.getUint32(4, true);
  const headerLen = v.getUint16(8, true);
  const recLen = v.getUint16(10, true);
  const decoder = new TextDecoder(encoding);
  const fields: { name: string; offset: number; length: number }[] = [];
  let offset = 1; // the first byte of a record is the deletion flag
  for (let p = 32; p < headerLen && buf[p] !== 0x0d; p += 32) {
    const length = buf[p + 16];
    const nameBytes = buf.subarray(p, p + 11);
    const end = nameBytes.indexOf(0);
    fields.push({ name: decoder.decode(end < 0 ? nameBytes : nameBytes.subarray(0, end)), offset, length });
    offset += length;
  }
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < count; i++) {
    const start = headerLen + i * recLen;
    if (start + recLen > buf.length || buf[start] === 0x2a) continue;
    const row: Record<string, string> = {};
    for (const f of fields) row[f.name] = decoder.decode(buf.subarray(start + f.offset, start + f.offset + f.length)).replace(/[\0\s]+$/, "").trim();
    rows.push(row);
  }
  return rows;
}

/** The vertices of the first part of each record's polyline, or null for null shapes. */
export function parseShp(buf: Uint8Array): ([number, number][] | null)[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: ([number, number][] | null)[] = [];
  let o = 100;
  while (o + 8 <= buf.length) {
    const contentBytes = v.getInt32(o + 4) * 2;
    const c = o + 8;
    o = c + contentBytes;
    const type = v.getInt32(c, true);
    if (type === 0) {
      out.push(null);
      continue;
    }
    if (type === 1 || type === 11 || type === 21) {
      out.push([[v.getFloat64(c + 4, true), v.getFloat64(c + 12, true)]]);
      continue;
    }
    // polyline / polygon (and their Z/M variants): bbox, numParts, numPoints, parts, points
    const numParts = v.getInt32(c + 36, true);
    const numPoints = v.getInt32(c + 40, true);
    const partsAt = c + 44;
    const pointsAt = partsAt + 4 * numParts;
    const first = numParts ? v.getInt32(partsAt, true) : 0;
    const end = numParts > 1 ? v.getInt32(partsAt + 4, true) : numPoints;
    const pts: [number, number][] = [];
    for (let i = first; i < end; i++) pts.push([v.getFloat64(pointsAt + 16 * i, true), v.getFloat64(pointsAt + 16 * i + 8, true)]);
    out.push(pts.length ? pts : null);
  }
  return out;
}

/** D96/TM (EPSG:3794) to WGS84 [lon, lat]: inverse transverse Mercator, Krüger series to n³. */
export function d96tmToWgs84(e: number, n: number): [number, number] {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const k0 = 0.9999;
  const lon0 = (15 * Math.PI) / 180;
  const N = f / (2 - f);
  const A = (a / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
  const beta = [N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96, N ** 2 / 48 + N ** 3 / 15, (17 * N ** 3) / 480];
  const delta = [2 * N - (2 * N ** 2) / 3 - 2 * N ** 3, (7 * N ** 2) / 3 - (8 * N ** 3) / 5, (56 * N ** 3) / 15];
  const xi = (n + 5000000) / (k0 * A);
  const eta = (e - 500000) / (k0 * A);
  let xiP = xi;
  let etaP = eta;
  beta.forEach((b, i) => {
    const j = 2 * (i + 1);
    xiP -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    etaP -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
  let phi = chi;
  delta.forEach((d, i) => (phi += d * Math.sin(2 * (i + 1) * chi)));
  const lam = lon0 + Math.atan2(Math.sinh(etaP), Math.cos(xiP));
  return [(lam * 180) / Math.PI, (phi * 180) / Math.PI];
}

const KINDS: Record<string, string> = {
  "4201": "field",
  "1201": "farmstead", "1202": "church", "1203": "castle", "1205": "building",
  "2101": "stream", "2102": "stream", "2103": "spring", "2104": "mouth", "2105": "waterfall", "2201": "lake", "2202": "glacier",
  "2301": "sea", "2302": "sea", "2303": "sea",
  "3103": "valley", "3108": "valley", "3109": "valley", "3104": "ridge", "3105": "saddle", "3106": "rock", "3107": "cave", "3201": "island", "3202": "cape",
  "5101": "other", "5103": "other", "5105": "other", "5106": "other", "5202": "other",
};

/** The kind of a REZI feature type (TIP_DANOST); null for types we leave to OSM or drop (streets). */
export const kindOf = (tip: string): string | null => KINDS[tip] ?? null;

const SCALE_ZOOM: [number, number][] = [[1_000_000, 8], [250_000, 10], [25_000, 13], [5_000, 15]];
const zoomOfScale = (scale: number): number => {
  // The nearest listed scale, on a log axis, in case a record carries an odd value.
  let best = SCALE_ZOOM[0];
  for (const s of SCALE_ZOOM) if (Math.abs(Math.log(scale / s[0])) < Math.abs(Math.log(scale / best[0]))) best = s;
  return best[1];
};

/**
 * Zoom range of each record: from the zoom of its source scale to the zoom where the same
 * feature has a finer-scale record (99 = open ended). Same order as the input.
 */
export function zoomBands(records: { feature: string; scale: number }[]): { minzoom: number; maxzoom: number }[] {
  const zooms = new Map<string, Set<number>>();
  for (const r of records) zooms.set(r.feature, (zooms.get(r.feature) ?? new Set()).add(zoomOfScale(r.scale)));
  return records.map((r) => {
    const minzoom = zoomOfScale(r.scale);
    const finer = [...zooms.get(r.feature)!].filter((z) => z > minzoom);
    return { minzoom, maxzoom: finer.length ? Math.min(...finer) : 99 };
  });
}

export const normName = (s: string): string => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

const haversineM = (lon1: number, lat1: number, lon2: number, lat2: number): number => {
  const r = Math.PI / 180;
  const h = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
};

/** Drops a REZI name when a same-named (case and spacing aside) OSM object lies within `radiusM`. */
export function dedupeAgainstOsm<T extends { name: string; lon: number; lat: number }>(names: T[], osm: { name: string; lon: number; lat: number }[], radiusM: number): T[] {
  const CELL = 0.02;
  const cell = (lon: number, lat: number): [number, number] => [Math.floor(lon / CELL), Math.floor(lat / CELL)];
  const grid = new Map<string, { name: string; lon: number; lat: number }[]>();
  for (const o of osm) {
    const [cx, cy] = cell(o.lon, o.lat);
    const key = `${cx},${cy}`;
    grid.set(key, [...(grid.get(key) ?? []), { ...o, name: normName(o.name) }]);
  }
  return names.filter((r) => {
    const name = normName(r.name);
    const [cx, cy] = cell(r.lon, r.lat);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const o of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (o.name === name && haversineM(r.lon, r.lat, o.lon, o.lat) <= radiusM) return false;
      }
    }
    return true;
  });
}
