// Elevations from the terrain archive the hillshade uses (tiles/dem.pmtiles: Mapterhorn,
// Terrarium-encoded WebP, 512 px tiles up to z12, ~13 m cells in Slovenia). Used for every
// point of the planned route and for imported tracks, so all profiles come from one DEM.
import { PMTiles } from "pmtiles";

/** Terrarium encoding: metres = R·256 + G + B/256 − 32768. */
export const terrarium = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export type TileSource = (z: number, x: number, y: number) => Promise<Pixels | undefined>;

export class DemSampler {
  private cache = new Map<string, Promise<Pixels | undefined>>();
  private readonly source: TileSource;
  private readonly zoom: number;
  private readonly tileSize: number;
  private readonly maxTiles: number;

  constructor(source: TileSource, zoom = 12, tileSize = 512, maxTiles = 64) {
    this.source = source;
    this.zoom = zoom;
    this.tileSize = tileSize;
    this.maxTiles = maxTiles;
  }

  /** Bilinear elevation at each point; undefined where the archive has no data. */
  async sample(points: readonly (readonly number[])[]): Promise<(number | undefined)[]> {
    const n = this.tileSize * 2 ** this.zoom;
    const pos = points.map(([lng, lat]) => {
      const s = Math.sin((lat * Math.PI) / 180);
      // Pixel centres sit at +0.5: shift so that integer coordinates are centres.
      return [((lng + 180) / 360) * n - 0.5, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - 0.5];
    });
    // Load every tile the points touch (with their right/bottom neighbours) before sampling.
    const keys = new Set<string>();
    for (const [x, y] of pos) {
      for (const dx of [0, 1]) for (const dy of [0, 1]) keys.add(this.tileKey(Math.floor(x) + dx, Math.floor(y) + dy));
    }
    const tiles = new Map<string, Pixels | undefined>();
    await Promise.all([...keys].map(async (k) => tiles.set(k, await this.tile(k))));

    const at = (px: number, py: number): number | undefined => {
      const t = tiles.get(this.tileKey(px, py));
      if (!t) return undefined;
      const i = ((py - Math.floor(py / this.tileSize) * this.tileSize) * t.width + (px - Math.floor(px / this.tileSize) * this.tileSize)) * 4;
      return terrarium(t.data[i], t.data[i + 1], t.data[i + 2]);
    };
    return pos.map(([x, y]) => {
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const v = [at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)];
      if (v.some((e) => e === undefined)) return v.find((e) => e !== undefined);
      const [a, b, c, d] = v as number[];
      return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
    });
  }

  private tileKey(px: number, py: number): string {
    return `${Math.floor(px / this.tileSize)}/${Math.floor(py / this.tileSize)}`;
  }

  private tile(key: string): Promise<Pixels | undefined> {
    let t = this.cache.get(key);
    if (!t) {
      const [x, y] = key.split("/").map(Number);
      t = this.source(this.zoom, x, y).catch(() => undefined);
      this.cache.set(key, t);
      if (this.cache.size > this.maxTiles) this.cache.delete(this.cache.keys().next().value!);
    }
    return t;
  }
}

/** Tile source reading a Terrarium PMTiles archive in the browser. */
export function pmtilesSource(url: string): TileSource {
  const archive = new PMTiles(url);
  return async (z, x, y) => {
    const tile = await archive.getZxy(z, x, y);
    if (!tile) return undefined;
    // No colour management or premultiplication: the pixel values are data, not colours.
    const bitmap = await createImageBitmap(new Blob([tile.data], { type: "image/webp" }), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  };
}
