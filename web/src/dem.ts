// The terrain archive (tiles/dem.pmtiles: Mapterhorn, Terrarium WebP, 512 px tiles, z0-12) and
// everything drawn from it. One reader and one tile cache serve the hillshading, the contour
// lines (made in the browser by maplibre-contour) and the route's elevations, so each DEM tile is
// downloaded once whichever of them asks first.
//
// The style names these sources with placeholder URLs (style/src/hillshade.ts, contours.ts):
// "dem://{z}/{x}/{y}" and "contours://{z}/{x}/{y}". setupDem() swaps in maplibre-contour's.
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import mlcontour from "maplibre-contour";
import { PMTiles } from "pmtiles";

export const DEM_MAXZOOM = 12;

/**
 * Contour intervals by zoom, matching the filters in style/src/contours.ts (500 m lines from z8,
 * 50 m from z9, 10 m from z14). Only the smallest interval matters: the style picks the 50 and
 * 500 m lines out by elevation.
 */
const CONTOUR_INTERVALS = { 8: 500, 9: 50, 14: 10 };

/** Raw tile bytes by "z/x/y", most recently used last. */
class TileCache {
  private readonly tiles = new Map<string, Promise<ArrayBuffer | undefined>>();
  private readonly archive: PMTiles;
  private readonly size: number;
  constructor(archive: PMTiles, size: number) {
    this.archive = archive;
    this.size = size;
  }

  get(z: number, x: number, y: number): Promise<ArrayBuffer | undefined> {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t) {
      this.tiles.delete(key);
    } else {
      // No abort signal: another user of the same tile may still want it.
      t = this.archive.getZxy(z, x, y).then((r) => r?.data);
      t.catch(() => this.tiles.delete(key));
    }
    this.tiles.set(key, t);
    if (this.tiles.size > this.size) this.tiles.delete(this.tiles.keys().next().value!);
    return t;
  }
}

export interface Dem {
  /** Raw Terrarium WebP bytes of a tile, undefined outside the archive. */
  tile(z: number, x: number, y: number): Promise<ArrayBuffer | undefined>;
}

/**
 * Registers the DEM and contour protocols and points the style's "dem://" and "contours://"
 * sources at them. Call before creating the map.
 */
export function setupDem(maplibre: typeof maplibregl, style: StyleSpecification, archiveUrl: string): Dem {
  const cache = new TileCache(new PMTiles(archiveUrl), 150);
  // worker: false keeps the DEM manager on this thread, where it can read the PMTiles archive.
  // Contour lines are traced here too; a tile takes a few milliseconds.
  // timeoutMs: maplibre-contour gives up on a DEM tile after 10 s by default and never retries,
  // leaving a hole in the hillshading and contours. Right after a deploy the Pages CDN pulls the
  // archive from origin again and the first range reads can take longer than that.
  const source = new mlcontour.DemSource({
    url: "pmtiles-dem://{z}/{x}/{y}",
    encoding: "terrarium",
    maxzoom: DEM_MAXZOOM,
    sparse: true,
    worker: false,
    timeoutMs: 60_000,
  });
  (source.manager as unknown as { getTile: (url: string, ac: AbortController) => Promise<{ data: Blob }> }).getTile = async (url) => {
    const [z, x, y] = url.slice("pmtiles-dem://".length).split("/").map(Number);
    const data = await cache.get(z, x, y);
    // A 404 tells maplibre-contour (sparse) to leave a missing neighbour out.
    if (!data) throw Object.assign(new Error(`no DEM tile ${z}/${x}/${y}`), { status: 404 });
    return { data: new Blob([data], { type: "image/webp" }) };
  };
  source.setupMaplibre(maplibre);

  // How many zooms below the contour tile the DEM tile it is traced from sits ("overzoom"). A
  // contour tile also needs the DEM around it, so tracing it from a tile of its own zoom pulls in
  // the whole ring of DEM tiles around the view, which the hillshading never loads. Traced from
  // one zoom lower, it is a quarter of a DEM tile and needs at most the three neighbours on that
  // corner; above z12 that lower tile is the z12 one the hillshading uses anyway.
  const overzoom = (z: number) => Math.max(1, z - DEM_MAXZOOM);
  const contourUrl = (z: number) =>
    source.contourProtocolUrl({
      thresholds: CONTOUR_INTERVALS,
      contourLayer: "contour",
      elevationKey: "ele",
      levelKey: "level",
      extent: 4096,
      buffer: 1,
      overzoom: overzoom(z),
    });
  maplibre.addProtocol("elevate-contours", (params, abortController) => {
    const [z, x, y] = params.url.slice("elevate-contours://".length).split("/").map(Number);
    const url = contourUrl(z).replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    return source.contourProtocolV4({ ...params, url }, abortController);
  });
  for (const s of Object.values(style.sources)) {
    const tiles = (s as { tiles?: string[] }).tiles;
    if (tiles?.[0] === "dem://{z}/{x}/{y}") tiles[0] = source.sharedDemProtocolUrl;
    if (tiles?.[0] === "contours://{z}/{x}/{y}") tiles[0] = "elevate-contours://{z}/{x}/{y}";
  }
  return { tile: (z, x, y) => cache.get(z, x, y) };
}
