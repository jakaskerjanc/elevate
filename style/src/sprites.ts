// Sprite images: Elevate SVGs (style/elevate-res/) at the height Elevate draws them.
// Layers ask for an image with img(); build-style.ts then writes every requested image, resized,
// into the directory the sprite is built from.

const used = new Map<string, { file: string; height: number }>();

/** Sprite name for Elevate's `<file>.svg` drawn `height` px tall (Mapsforge symbol-height). */
export function img(file: string, height: number): string {
  const name = `${file}-${height}`;
  used.set(name, { file, height });
  return name;
}

export const usedImages = (): ReadonlyMap<string, { file: string; height: number }> => used;
