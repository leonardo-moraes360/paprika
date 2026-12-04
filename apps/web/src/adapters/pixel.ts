import { paletteRGBA, SPRITE_MAX_PALETTE, type Document } from "@paprika/core";
import type {
  PixelCel,
  PixelSwatch,
  PixelTimelineLayer,
  PixelTimelineTag,
} from "@/components/frontends/pixel-editor";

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

export type PixelTimelineData = {
  layers: readonly PixelTimelineLayer[];
  durations: readonly number[];
  tags: readonly PixelTimelineTag[];
};

export function pixelTimeline(
  doc: Document | null,
  spriteId: string | null,
): PixelTimelineData | null {
  const sprite = doc && spriteId ? doc.nodes[spriteId] : undefined;
  if (!doc || sprite?.type !== "sprite") return null;
  const count = sprite.frames.length;
  const layers: PixelTimelineLayer[] = [];
  for (let i = sprite.children.length - 1; i >= 0; i--) {
    const layer = doc.nodes[sprite.children[i]!];
    if (layer?.type !== "sprite_layer") continue;
    const cels: PixelCel[] = [];
    const links: (number | null)[] = [];
    for (let f = 0; f < count; f++) {
      const cel = layer.cels[String(f)];
      cels.push(!cel ? null : cel.link !== undefined ? "link" : "cel");
      links.push(cel?.link ?? null);
    }
    layers.push({
      id: layer.id,
      name: layer.name || layer.id,
      visible: layer.visible !== false,
      locked: layer.locked === true,
      cels,
      links,
    });
  }
  return {
    layers,
    durations: sprite.frames.map((f) => f.duration ?? 100),
    tags: sprite.tags.map((t) => ({
      name: t.name,
      from: t.from,
      to: t.to,
      direction: t.direction ?? "forward",
      ...(t.repeat !== undefined ? { repeat: t.repeat } : {}),
    })),
  };
}

const sameList = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function samePixelTimeline(
  a: PixelTimelineData | null,
  b: PixelTimelineData | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    sameList(a.durations, b.durations) &&
    a.tags.length === b.tags.length &&
    a.tags.every(
      (t, i) =>
        t.name === b.tags[i]!.name &&
        t.from === b.tags[i]!.from &&
        t.to === b.tags[i]!.to &&
        t.direction === b.tags[i]!.direction &&
        t.repeat === b.tags[i]!.repeat,
    ) &&
    a.layers.length === b.layers.length &&
    a.layers.every((l, i) => {
      const o = b.layers[i]!;
      return (
        l.id === o.id &&
        l.name === o.name &&
        l.visible === o.visible &&
        l.locked === o.locked &&
        sameList(l.cels, o.cels) &&
        sameList(l.links, o.links)
      );
    })
  );
}
