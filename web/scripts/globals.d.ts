// The handle web/src/main.ts puts on window, as seen from the Playwright scripts.
import type { Map } from "maplibre-gl";

declare global {
  interface Window {
    potkaMap?: Map;
  }
}
