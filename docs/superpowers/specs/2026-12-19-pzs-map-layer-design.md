# PZS map as a base map option

## Intent

Mountaineers planning in elevate know the printed-style Planinska zveza Slovenije (PZS) hiking
map. The user has a regional export of it (`storzic_7_b.sqlitedb`, OruxMaps format) and wants it
available in the site like the orthophoto: a built-in layer, shipped to every visitor. More
regions (more `.sqlitedb` exports) will be added later, so adding one must be cheap.

## Goals

- A third option, **PZS map**, in the base map card next to Terrain and Orthophoto.
- Our trails, symbols and labels are hidden in this mode (user's choice, option C, 2026-12-19);
  only the planner's route, GPX track and closures are drawn on top of the PZS tiles.
- Outside the covered area the terrain base still shows, so the map never goes blank.
- Adding a region = drop a `.sqlitedb` into `data/pzs/`, run `make pzs`, then `make release`.
- Static site, no backend, same hosting as the other tiles (GitHub Release `site-data`).

## Non-goals

- No per-region UI, no overlay-with-opacity slider.
- (Done later, 2026-12-19: tiles are re-encoded as lossy WebP quality 80 in `make pzs`, see `web/scripts/pzs-webp.ts`.)
- No PZS legend.

## Constraints

- **Licence (accepted risk, the user's call).** The PZS map is copyrighted and the site is public
  on GitHub Pages; the style's CC BY-NC-SA licence does not cover it. The layer credits
  "Karta Planinske zveze Slovenije" in its attribution (taken from the file's `meta` table) and
  the README states where the data comes from and that it is not covered by the project licence.
- **Size.** This region is 19 MB (472 PNG tiles, 256 px). The site is about 530 MB against the
  1 GB Pages limit, so roughly 25 regions this size is the ceiling before re-encoding.
- Source format: SQLite table `tiles(x, y, z, s, image)`; the stored `z` is `17 - realZoom`
  (here 2..6 = real 11..15); `y` is already XYZ (not TMS); `s` is 0 throughout.
- Tiles stop at real zoom 15; deeper zooms are overzoomed by MapLibre.
- Build tools are Node 26 and go-pmtiles (already required). Node's built-in `node:sqlite`
  reads the files, so no new dependency.

## Approaches considered

1. **One merged PMTiles archive (chosen).** `make pzs` converts every `data/pzs/*.sqlitedb` into
   one `data/out/pzs.pmtiles`, uploaded with the other archives. One source in the style, one
   release asset, and the existing PMTiles protocol reads it.
2. Loose `z/x/y.png` files in the site. Rejected: thousands of files on Pages as regions grow.
3. Read the `.sqlitedb` in the browser. Rejected: ships a SQLite engine and large downloads
   for no gain.

## Design

- **`web/scripts/build-pzs.ts`** (plain Node): for each input file, copy tiles into an
  MBTiles database (`zoom_level = 17 - z`, `tile_row = 2^zoom - 1 - y`, later files replace
  earlier tiles on overlap), write the `metadata` table (`format=png`, min/max zoom, union
  bounds, name, attribution from `meta`), then run `pmtiles convert` and `pmtiles cluster`
  like the map archive. The zoom mapping is checked against the file's own coverage polygon.
- **`Makefile`:** `pzs` target (`data/out/pzs.pmtiles` depends on `data/pzs/*.sqlitedb` and the
  script); `release` also uploads it.
- **`style/src/pzs.ts`:** a raster source `pmtiles://tiles/pzs.pmtiles` (tileSize 256, bounds
  from the archive) and a raster layer `pzs-map`, `visibility: none`, placed above the terrain
  drawing (hillshade, contours, water, cliffs, buildings) and below the trails in
  `style/build-style.ts`, so the opaque PZS tiles cover those layers where they have tiles and
  nothing is hidden outside that area (settled by looking at it, see the plan's Task 3).
- **`web/src/basemap.ts`:** `BaseMode` gains `"pzs"`; the card gets a third radio ("PZS map",
  "Hiking map (PZS)"); in PZS mode the terrain base stays visible and `pzs-map` shows on top.
  Saved in localStorage like the other modes; the startup rule for orthophoto is kept as is.
- **Release and CI:** `web/public/tiles` gets `pzs.pmtiles` the same way `dem.pmtiles` does;
  `.github/workflows/pages.yml` downloads it, and warns instead of failing when a release has
  none (the layer is then simply hidden or absent).
- **Docs:** README sections for the layer, adding a region, and the licence note.

## Left to the builder

- Which vector layers look doubled over the PZS map (hillshade, buildings, water polygons) and
  should be hidden in PZS mode; decide by looking at it in the browser. Trails, labels,
  contours and the route stay on top.
- Exact card wording, the swatch for the new option, and handling of the source when no
  archive exists (dev without `make pzs`).
- Tests: a unit test for the zoom and row conversion on a tiny generated fixture; a visual
  check of the area at zoom 11, 13 and 15 and just outside the covered bounds.
