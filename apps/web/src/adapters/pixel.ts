import { paletteRGBA, SPRITE_MAX_PALETTE, type Document } from "@paprika/core";
import type { PixelSwatch } from "@/components/frontends/pixel-editor";

export type PixelSprite = {
  name: string;
  width: number;
  height: number;
  mode: "indexed" | "rgba";
  colors: number;
  frames: number;
  full: boolean;
  swatches: readonly PixelSwatch[];
};

const css = (c: readonly number[] | null) =>
  c
    ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.round((c[3]! / 255) * 1000) / 1000})`
    : null;

export function pixelSprite(
  doc: Document | null,
  spriteId: string | null,
): PixelSprite | null {
  const sprite = doc && spriteId ? doc.nodes[spriteId] : undefined;
  if (!doc || sprite?.type !== "sprite") return null;
  const rgba = paletteRGBA(doc, sprite);
  const transparent =
    sprite.colorMode === "indexed" ? (sprite.transparentIndex ?? null) : null;
  const swatches: PixelSwatch[] =
    sprite.colorMode === "rgba" ? [{ index: null, color: null }] : [];
  sprite.palette.forEach((entry, index) =>
    swatches.push({
      index,
      color: index === transparent ? null : css(rgba[index] ?? null),
      value: entry.color,
      ...(entry.name ? { name: entry.name } : {}),
    }),
  );
  return {
    name: sprite.name || sprite.id,
    width: sprite.gridWidth,
    height: sprite.gridHeight,
    mode: sprite.colorMode,
    colors: sprite.palette.length,
    frames: sprite.frames.length,
    full: sprite.palette.length >= SPRITE_MAX_PALETTE,
    swatches,
  };
}

export function samePixelSprite(
  a: PixelSprite | null,
  b: PixelSprite | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.name === b.name &&
    a.width === b.width &&
    a.height === b.height &&
    a.mode === b.mode &&
    a.colors === b.colors &&
    a.frames === b.frames &&
    a.full === b.full &&
    a.swatches.length === b.swatches.length &&
    a.swatches.every(
      (s, i) =>
        s.index === b.swatches[i]!.index &&
        s.color === b.swatches[i]!.color &&
        s.value === b.swatches[i]!.value &&
        s.name === b.swatches[i]!.name,
    )
  );
}
