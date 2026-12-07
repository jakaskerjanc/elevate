# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Experienced mountaineers planning tours in Slovenia, including demanding T3–T6 alpine routes.
They plan at a desk with a mouse and keyboard before going out, and need to judge a line by its
grade, exposure and how easy the path is to follow on the ground, not just by distance and
time.

## Product Purpose

potka is a static hiking map and route planner for Slovenia ("potka" is Slovene for a small
trail). It lets a mountaineer read the terrain and trails in alpine detail, find a place, and
plan a route whose difficulty, time and climbing they can trust. Success is a route planned on
potka that holds no surprises on the mountain: the grades, times and elevation profile match
what the trail turns out to be.

## Positioning

- **Alpine-grade map detail.** Cartography ported from the Elevate Mapsforge theme: paths
  coloured by SAC grade (T1–T6), dash patterns for trail visibility, bands for marked routes
  by network, lidar-based contours and hillshading.
- **Grade-aware routing.** Routes are capped at a chosen hardest SAC grade, with an option to
  reduce climbing; times follow DIN 33466, and the elevation profile is coloured by grade and
  way type.
- **Fast and focused.** Only Slovenia, only hiking. It loads quickly and does one job well.

## Operating Context

- Desktop planning session before a tour: search a peak, hut or pass, set start and finish,
  add waypoints, adjust the grade cap, read the profile, export GPX.
- Mouse and keyboard driven: click to add points, Shift+click for straight off-trail legs,
  drag to move, right-click for start/finish, Ctrl+Z / Ctrl+Shift+Z, `/` or Ctrl+K for search.
- GPX import of an existing track, which can be turned into a route.
- The route persists in the URL hash and localStorage, so a link carries the plan.

## Capabilities and Constraints

- Static site with no backend: OSM vector tiles (PMTiles via tilemaker) drawn by MapLibre GL
  JS, routing from BRouter (`hiking-mountain` profile), elevations from a DEM PMTiles archive,
  place search over a prebuilt index (about 25 000 named places) that runs in the browser.
- Coverage is Slovenia only.
- Hosted on GitHub Pages; tiles live on a GitHub Release, the site is about 530 MB.
- UI language is English. (The page's `lang` attribute is currently `sl`.)
- Desktop is the target; a phone layout is a nice-to-have, not a requirement.
- Terminology: SAC grades T1–T6, trail visibility, marked routes (local / regional /
  national / international), A for start, B for finish, numbered waypoints, "straight line
  (off-trail)" legs.

## Brand Commitments

- Name: **potka**, always lowercase.
- The map style is a derivative of Elevate 5.7 by Tobias Kühn and is licensed CC BY-NC-SA
  4.0: the product is non-commercial.
- The planned route is a solid pure blue line (`#0000ff`) with a white edge; an imported GPX
  track is purple (`#b000d6`). The UI chrome stays neutral so the
  map's colours carry the meaning.

## Evidence on Hand

- The map itself, the legend and the routing explanation in the info panel
  (`web/src/info.ts`), and the README.
- No users, testimonials, usage numbers or press exist; future work must not invent them.

## Product Principles

1. **Trust over convenience.** Grades, times and elevations are stated with their method and
   limits; nothing is rounded into false precision or hidden.
2. **The map is the product.** Interface chrome stays quiet and out of the way of the
   cartography.
3. **Expert density.** Show the detail a mountaineer needs to judge a line; don't simplify
   it away for beginners.
4. **One job, done well.** Slovenia and hiking only; resist features outside planning a route
   on the map.
