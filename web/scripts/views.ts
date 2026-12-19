// Test views for compare.ts / render-ref.ts / fit-pzs-colors.ts, read from views.json.
import { readFileSync } from "node:fs";
import path from "node:path";

export type Mode = "terrain" | "ortho" | "pzs";
export interface View {
  id: string;
  name: string;
  center: [number, number];
  mode?: Mode;
  zooms?: number[];
  hideLayers?: string[];
}
export interface Views {
  zooms: number[];
  hideLayers?: string[];
  viewport: { width: number; height: number };
  views: View[];
}

export function loadViews(): Views {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, "views.json"), "utf8"));
}
export const viewZooms = (view: View, config: Views): number[] => view.zooms ?? config.zooms;
export const viewHideLayers = (view: View, config: Views): string[] => view.hideLayers ?? config.hideLayers ?? [];
export const viewMode = (view: View): Mode => view.mode ?? "terrain";
