// Sprite images: Elevate SVGs (style/elevate-res/) at the height Elevate draws them, and our own
// PZS-style SVGs (style/pzs-res/).
// Layers ask for an image with img(); build-style.ts then writes every requested image, resized,
// into the directory the sprite is built from.

export type ResDir = "elevate-res" | "pzs-res";
const used = new Map<string, { file: string; height: number; dir: ResDir }>();

/** Sprite name for `<dir>/<file>.svg` drawn `height` px tall (Elevate: Mapsforge symbol-height). */
export function img(file: string, height: number, dir: ResDir = "elevate-res"): string {
  const name = dir === "elevate-res" ? `${file}-${height}` : `${dir}-${file}-${height}`;
  used.set(name, { file, height, dir });
  return name;
}

export const usedImages = (): ReadonlyMap<string, { file: string; height: number; dir: ResDir }> => used;
