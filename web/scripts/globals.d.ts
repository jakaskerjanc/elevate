// The handles web/src/main.ts puts on window, as seen from the Playwright scripts.
import type { Map } from "maplibre-gl";
import type { Planner } from "../src/route/planner.ts";
import type { PlaceSearch } from "../src/search/index.ts";

declare global {
  interface Window {
    elevateMap?: Map;
    elevateRoute?: Planner;
    elevateSearch?: PlaceSearch;
  }
}
