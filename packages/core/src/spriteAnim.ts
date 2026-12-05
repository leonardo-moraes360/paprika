import { round4 } from "./num.js";
import type { Document, Node, SpriteLayerNode, SpriteNode } from "./schema.js";
import { encodeCel, spriteFrameDoc, spriteRaster, type SpriteRaster } from "./sprite.js";

export type SpriteTagEntry = SpriteNode["tags"][number];

export const SPRITE_ONION_MAX_STEPS = 8;
export const SPRITE_ONION_DEFAULT_BEFORE = 1;
export const SPRITE_ONION_DEFAULT_AFTER = 1;
export const SPRITE_ONION_DEFAULT_OPACITY = 0.35;
export const SPRITE_ONION_DEFAULT_BEFORE_COLOR = "#e11d48";
export const SPRITE_ONION_DEFAULT_AFTER_COLOR = "#2563eb";

export interface SpritePlaySequence {
  frames: number[];
  totalDurationMs: number;
  fps: number;
  loop: boolean;
  repeat: number | null;
  tag?: SpriteTagEntry;
}

export interface SpriteOnionOptions {
  before?: number;
  after?: number;
  opacity?: number;
  tint?: boolean;
  beforeColor?: string;
  afterColor?: string;
  loop?: boolean;
  tag?: string;
}

type RGB8 = [number, number, number];

const div255 = (x: number) => Math.floor((x + 127) / 255);

export function spritePlayOrder(frames: readonly number[], direction: SpriteTagEntry["direction"] = "forward"): number[] {
  const n = frames.length;
  const rev = [...frames].reverse();
  switch (direction) {
    case "reverse":
      return rev;
    case "pingpong":
      return n < 3 ? [...frames] : [...frames, ...rev.slice(1, n - 1)];
    case "pingpong_reverse":
      return n < 3 ? rev : [...rev, ...frames.slice(1, n - 1)];
    default:
      return [...frames];
  }
}

function getSprite(doc: Document, spriteId: string): SpriteNode {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);
  return sprite;
}

function findTag(sprite: SpriteNode, tagName: string): SpriteTagEntry {
  const found = sprite.tags.find((t) => t.name === tagName);
  if (found) return found;
  const names = sprite.tags.map((t) => t.name).join(", ");
  throw new Error(`sprite "${sprite.id}" has no tag "${tagName}" (tags: ${names})`);
}

export function spritePlaySequence(doc: Document, spriteId: string, tag?: string): SpritePlaySequence {
  const sprite = getSprite(doc, spriteId);
  const count = sprite.frames.length;
  let found: SpriteTagEntry | undefined;
  let raw: number[];
  if (tag) {
    found = findTag(sprite, tag);
    raw = [];
    for (let i = found.from; i <= found.to && i < count; i++) raw.push(i);
  } else {
    raw = Array.from({ length: count }, (_, i) => i);
  }
  const frames = spritePlayOrder(raw, found?.direction ?? "forward");
  let totalDurationMs = 0;
  for (const f of frames) totalDurationMs += sprite.frames[f]?.duration ?? 100;
  const fps = totalDurationMs > 0 ? round4((frames.length * 1000) / totalDurationMs) : 0;
  const repeat = found?.repeat ?? null;
  const loop = repeat !== 1;
  return found ? { frames, totalDurationMs, fps, loop, repeat, tag: found } : { frames, totalDurationMs, fps, loop, repeat };
}

function parseHexRGB(hex: string, field: string): RGB8 {
  const s = hex.trim().replace(/^#/, "");
  const full = s.length === 3 ? `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}` : s;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`${field} "${hex}" must be #rgb or #rrggbb`);
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function validateSteps(v: number | undefined, fallback: number, name: string): number {
  if (v === undefined) return fallback;
  if (!Number.isInteger(v) || v < 0 || v > SPRITE_ONION_MAX_STEPS)
    throw new Error(`${name} must be an integer from 0 to ${SPRITE_ONION_MAX_STEPS}`);
  return v;
}

function compositeLayer(out: Uint8Array, src: Uint8Array, gAlpha: number, tintRGB: RGB8 | null): void {
  const total = src.length;
  for (let i = 0; i < total; i += 4) {
    const sa = src[i + 3]!;
    if (sa === 0) continue;
    const a = gAlpha === 255 ? sa : div255(sa * gAlpha);
    if (a === 0) continue;
    let r = src[i]!;
    let g = src[i + 1]!;
    let b = src[i + 2]!;
    if (tintRGB) {
      r = Math.floor((r * 90 + tintRGB[0] * 165 + 127) / 255);
      g = Math.floor((g * 90 + tintRGB[1] * 165 + 127) / 255);
      b = Math.floor((b * 90 + tintRGB[2] * 165 + 127) / 255);
    }
    const da = out[i + 3]!;
    if (da === 0) {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    } else {
      const t = div255(da * (255 - a));
      const oa = a + t;
      out[i] = Math.floor((r * a + out[i]! * t + (oa >> 1)) / oa);
      out[i + 1] = Math.floor((g * a + out[i + 1]! * t + (oa >> 1)) / oa);
      out[i + 2] = Math.floor((b * a + out[i + 2]! * t + (oa >> 1)) / oa);
      out[i + 3] = oa;
    }
  }
}

export function spriteOnionRaster(doc: Document, spriteId: string, frame = 0, options?: SpriteOnionOptions): SpriteRaster {
  const sprite = getSprite(doc, spriteId);
  if (!Number.isInteger(frame) || frame < 0 || frame >= sprite.frames.length)
    throw new Error(`frame ${frame} does not exist; sprite "${spriteId}" has ${sprite.frames.length} frame(s)`);
  const before = validateSteps(options?.before, SPRITE_ONION_DEFAULT_BEFORE, "onion.before");
  const after = validateSteps(options?.after, SPRITE_ONION_DEFAULT_AFTER, "onion.after");
  const opacity = options?.opacity ?? SPRITE_ONION_DEFAULT_OPACITY;
  if (!Number.isFinite(opacity) || opacity < 0.05 || opacity > 0.95)
    throw new Error("onion.opacity must be a number from 0.05 to 0.95");
  const tint = options?.tint ?? true;
  const beforeRGB = tint ? parseHexRGB(options?.beforeColor ?? SPRITE_ONION_DEFAULT_BEFORE_COLOR, "onion.beforeColor") : null;
  const afterRGB = tint ? parseHexRGB(options?.afterColor ?? SPRITE_ONION_DEFAULT_AFTER_COLOR, "onion.afterColor") : null;
  const loop = options?.loop ?? false;

  let minF = 0;
  let maxF = sprite.frames.length - 1;
  if (options?.tag) {
    const t = findTag(sprite, options.tag);
    minF = t.from;
    maxF = Math.min(t.to, sprite.frames.length - 1);
  }
  const span = maxF - minF + 1;
  if ((before === 0 && after === 0) || span <= 1 || frame < minF || frame > maxF) {
    return spriteRaster(doc, spriteId, frame);
  }

  const neighbor = (delta: number): number | null => {
    const raw = frame + delta;
    if (raw >= minF && raw <= maxF) return raw;
    if (!loop) return null;
    const wrapped = minF + ((((raw - minF) % span) + span) % span);
    return wrapped === frame ? null : wrapped;
  };

  const cache = new Map<number, SpriteRaster>();
  const rasterOf = (f: number): SpriteRaster => {
    let r = cache.get(f);
    if (!r) {
      r = spriteRaster(doc, spriteId, f);
      cache.set(f, r);
    }
    return r;
  };

  const baseA = Math.floor(opacity * 255 + 0.5);
  const out = new Uint8Array(sprite.gridWidth * sprite.gridHeight * 4);

  for (let d = before; d >= 1; d--) {
    const nf = neighbor(-d);
    if (nf === null) continue;
    const gAlpha = Math.max(1, Math.floor((baseA * (before + 1 - d)) / before));
    compositeLayer(out, rasterOf(nf).data, gAlpha, beforeRGB);
  }
  for (let d = after; d >= 1; d--) {
    const nf = neighbor(d);
    if (nf === null) continue;
    const gAlpha = Math.max(1, Math.floor((baseA * (after + 1 - d)) / after));
    compositeLayer(out, rasterOf(nf).data, gAlpha, afterRGB);
  }
  compositeLayer(out, rasterOf(frame).data, 255, null);

  return { width: sprite.gridWidth, height: sprite.gridHeight, data: out };
}

export function spriteOnionFrameDoc(doc: Document, frame: number, options?: SpriteOnionOptions, spriteId?: string): Document {
  if (!options) return spriteFrameDoc(doc, frame);
  let nodes: Document["nodes"] | undefined;
  for (const n of Object.values(doc.nodes)) {
    if (n.type !== "sprite") continue;
    if (spriteId && n.id !== spriteId) continue;
    const f = Math.max(0, Math.min(frame, n.frames.length - 1));
    const useOpts =
      options.tag && !spriteId && !n.tags.some((t) => t.name === options.tag)
        ? { ...options, tag: undefined }
        : options;
    const r = spriteOnionRaster(doc, n.id, f, useOpts);
    nodes ??= { ...doc.nodes };
    let layerId = `${n.id}-__onion`;
    while (Object.hasOwn(nodes, layerId)) layerId += "_";
    const layer: SpriteLayerNode = {
      id: layerId,
      name: "Onion",
      parentId: n.id,
      type: "sprite_layer",
      opacity: 1,
      visible: true,
      locked: false,
      cels: { "0": { x: 0, y: 0, w: r.width, h: r.height, data: encodeCel(r.data, 4) } },
    };
    const nextSprite: SpriteNode = {
      ...n,
      colorMode: "rgba",
      transparentIndex: null,
      children: [layerId],
    };
    delete nextSprite.rig;
    nodes[n.id] = nextSprite;
    nodes[layerId] = layer;
  }
  return nodes ? { ...doc, nodes } : doc;
}
