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
export const SPRITE_AUDIT_MAX_SINGLE_COLORS = 16;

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
  includeCurrent?: boolean;
}

export type SpriteClippedEdge = "top" | "right" | "bottom" | "left";

export interface SpriteAuditOptions {
  tag?: string;
  playOrder?: boolean;
}

export interface SpriteStaticTransition {
  step: number;
  fromFrame: number;
  toFrame: number;
}

export interface SpriteClippedEdgeEntry {
  frame: number;
  edges: SpriteClippedEdge[];
}

export interface SpritePivotDrift {
  baseYMin: number | null;
  baseYMax: number | null;
  baseYRange: number;
  maxCenterStep: number;
  maxCenterStepIndex: number | null;
}

export interface SpriteAreaStability {
  emptyFrames: number[];
  minArea: number;
  maxArea: number;
  areaRatio: number;
  minHeight: number;
  maxHeight: number;
  heightRatio: number;
}

export interface SpritePaletteFlicker {
  oscillatingPixels: number;
  singleFrameColorCount: number;
  singleFrameColors: string[];
}

export interface SpriteLoopSeam {
  fromFrame: number;
  toFrame: number;
  changedPixels: number;
  changedRatio: number;
  baseYDelta: number;
  centerDelta: number;
}

export interface SpriteAnimationAudit {
  frames: number[];
  staticTransitions: SpriteStaticTransition[];
  clippedEdges: SpriteClippedEdgeEntry[];
  pivotDrift: SpritePivotDrift;
  areaStability: SpriteAreaStability;
  paletteFlicker: SpritePaletteFlicker;
  loopSeam: SpriteLoopSeam | null;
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
  const includeCurrent = options?.includeCurrent ?? true;

  let minF = 0;
  let maxF = sprite.frames.length - 1;
  if (options?.tag) {
    const t = findTag(sprite, options.tag);
    minF = t.from;
    maxF = Math.min(t.to, sprite.frames.length - 1);
  }
  const span = maxF - minF + 1;
  if ((before === 0 && after === 0) || span <= 1 || frame < minF || frame > maxF) {
    if (!includeCurrent) {
      return { width: sprite.gridWidth, height: sprite.gridHeight, data: new Uint8Array(sprite.gridWidth * sprite.gridHeight * 4) };
    }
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
  if (includeCurrent) {
    compositeLayer(out, rasterOf(frame).data, 255, null);
  }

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

function rgbaKeyHex(key: number): string {
  const r = (key >>> 24) & 255;
  const g = (key >>> 16) & 255;
  const b = (key >>> 8) & 255;
  const a = key & 255;
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return a === 255 ? `#${h(r)}${h(g)}${h(b)}` : `#${h(r)}${h(g)}${h(b)}${h(a)}`;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface FrameStats {
  area: number;
  baseY: number;
  height: number;
  cx: number;
  cy: number;
}

export function spriteAuditAnimation(doc: Document, spriteId: string, options?: SpriteAuditOptions): SpriteAnimationAudit {
  const sprite = getSprite(doc, spriteId);
  const seq = spritePlaySequence(doc, spriteId, options?.tag);
  const playOrder = options?.playOrder ?? true;
  let frames: number[];
  if (playOrder) {
    frames = seq.frames;
  } else if (seq.tag) {
    frames = [];
    for (let i = seq.tag.from; i <= seq.tag.to && i < sprite.frames.length; i++) frames.push(i);
  } else {
    frames = Array.from({ length: sprite.frames.length }, (_, i) => i);
  }

  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const uniqueFrames = [...new Set(frames)].sort((a, b) => a - b);

  const rasters = new Map<number, SpriteRaster>();
  const stats = new Map<number, FrameStats>();
  const clippedEdges: SpriteClippedEdgeEntry[] = [];
  const emptyFrames: number[] = [];

  const colorFrameCount = new Map<number, number>();
  const colorLastFrame = new Map<number, number>();

  let baseYMin: number | null = null;
  let baseYMax: number | null = null;
  let minArea = Infinity;
  let maxArea = 0;
  let minHeight = Infinity;
  let maxHeight = 0;

  for (const f of uniqueFrames) {
    const r = spriteRaster(doc, spriteId, f);
    rasters.set(f, r);
    const data = r.data;
    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = W;
    let maxX = -1;
    let minY = H;
    let maxY = -1;

    for (let y = 0; y < H; y++) {
      const rowOff = y * W * 4;
      for (let x = 0; x < W; x++) {
        const o = rowOff + x * 4;
        const a = data[o + 3]!;
        if (a === 0) continue;
        area++;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        const key = (((data[o]! << 24) >>> 0) | (data[o + 1]! << 16) | (data[o + 2]! << 8) | a) >>> 0;
        if (colorLastFrame.get(key) !== f) {
          colorLastFrame.set(key, f);
          colorFrameCount.set(key, (colorFrameCount.get(key) ?? 0) + 1);
        }
      }
    }

    if (area === 0) {
      emptyFrames.push(f);
      stats.set(f, { area: 0, baseY: 0, height: 0, cx: 0, cy: 0 });
    } else {
      const height = maxY - minY + 1;
      const cx = sumX / area;
      const cy = sumY / area;
      stats.set(f, { area, baseY: maxY, height, cx, cy });
      if (baseYMin === null || maxY < baseYMin) baseYMin = maxY;
      if (baseYMax === null || maxY > baseYMax) baseYMax = maxY;
      if (area < minArea) minArea = area;
      if (area > maxArea) maxArea = area;
      if (height < minHeight) minHeight = height;
      if (height > maxHeight) maxHeight = height;

      const edges: SpriteClippedEdge[] = [];
      if (minY === 0) edges.push("top");
      if (maxX === W - 1) edges.push("right");
      if (maxY === H - 1) edges.push("bottom");
      if (minX === 0) edges.push("left");
      if (edges.length > 0) clippedEdges.push({ frame: f, edges });
    }
  }

  const staticTransitions: SpriteStaticTransition[] = [];
  let maxCenterStep = 0;
  let maxCenterStepIndex: number | null = null;
  for (let i = 1; i < frames.length; i++) {
    const fPrev = frames[i - 1]!;
    const fCur = frames[i]!;
    if (fPrev === fCur || bytesEqual(rasters.get(fPrev)!.data, rasters.get(fCur)!.data)) {
      staticTransitions.push({ step: i, fromFrame: fPrev, toFrame: fCur });
    }
    const sPrev = stats.get(fPrev)!;
    const sCur = stats.get(fCur)!;
    if (sPrev.area > 0 && sCur.area > 0) {
      const dx = sCur.cx - sPrev.cx;
      const dy = sCur.cy - sPrev.cy;
      const dist = round4(Math.sqrt(dx * dx + dy * dy));
      if (dist > maxCenterStep) {
        maxCenterStep = dist;
        maxCenterStepIndex = i;
      }
    }
  }

  let oscillatingPixels = 0;
  if (frames.length >= 3) {
    const totalPixels = W * H;
    const oscillated = new Uint8Array(totalPixels);
    for (let i = 1; i < frames.length - 1; i++) {
      const fPrev = frames[i - 1]!;
      const fCur = frames[i]!;
      const fNext = frames[i + 1]!;
      if (fPrev === fCur || fCur === fNext || fPrev === fNext) continue;
      const dPrev = rasters.get(fPrev)!.data;
      const dCur = rasters.get(fCur)!.data;
      const dNext = rasters.get(fNext)!.data;
      for (let p = 0; p < totalPixels; p++) {
        if (oscillated[p] !== 0) continue;
        const o = p * 4;
        const aPrev = dPrev[o + 3]!;
        const aCur = dCur[o + 3]!;
        const aNext = dNext[o + 3]!;
        if (aPrev === 0 || aCur === 0 || aNext === 0) continue;
        if (
          dPrev[o] === dNext[o] &&
          dPrev[o + 1] === dNext[o + 1] &&
          dPrev[o + 2] === dNext[o + 2] &&
          aPrev === aNext &&
          (dCur[o] !== dPrev[o] || dCur[o + 1] !== dPrev[o + 1] || dCur[o + 2] !== dPrev[o + 2] || aCur !== aPrev)
        ) {
          oscillated[p] = 1;
          oscillatingPixels++;
        }
      }
    }
  }

  const singleHexes: string[] = [];
  if (uniqueFrames.length >= 2) {
    for (const [key, count] of colorFrameCount) {
      if (count === 1) singleHexes.push(rgbaKeyHex(key));
    }
    singleHexes.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  let loopSeam: SpriteLoopSeam | null = null;
  if (seq.loop && frames.length >= 2) {
    const fromFrame = frames[frames.length - 1]!;
    const toFrame = frames[0]!;
    const dFrom = rasters.get(fromFrame)!.data;
    const dTo = rasters.get(toFrame)!.data;
    let unionOpaque = 0;
    let changedPixels = 0;
    for (let o = 0; o < dFrom.length; o += 4) {
      const aFrom = dFrom[o + 3]!;
      const aTo = dTo[o + 3]!;
      if (aFrom === 0 && aTo === 0) continue;
      unionOpaque++;
      if (dFrom[o] !== dTo[o] || dFrom[o + 1] !== dTo[o + 1] || dFrom[o + 2] !== dTo[o + 2] || aFrom !== aTo) {
        changedPixels++;
      }
    }
    const sFrom = stats.get(fromFrame)!;
    const sTo = stats.get(toFrame)!;
    let baseYDelta = 0;
    let centerDelta = 0;
    if (sFrom.area > 0 && sTo.area > 0) {
      baseYDelta = Math.abs(sFrom.baseY - sTo.baseY);
      const dx = sFrom.cx - sTo.cx;
      const dy = sFrom.cy - sTo.cy;
      centerDelta = round4(Math.sqrt(dx * dx + dy * dy));
    }
    loopSeam = {
      fromFrame,
      toFrame,
      changedPixels,
      changedRatio: unionOpaque > 0 ? round4(changedPixels / unionOpaque) : 0,
      baseYDelta,
      centerDelta,
    };
  }

  const hasNonEmpty = maxArea > 0;
  return {
    frames,
    staticTransitions,
    clippedEdges,
    pivotDrift: {
      baseYMin,
      baseYMax,
      baseYRange: baseYMin !== null && baseYMax !== null ? baseYMax - baseYMin : 0,
      maxCenterStep,
      maxCenterStepIndex,
    },
    areaStability: {
      emptyFrames,
      minArea: hasNonEmpty ? minArea : 0,
      maxArea,
      areaRatio: hasNonEmpty ? round4(minArea / maxArea) : 1,
      minHeight: hasNonEmpty ? minHeight : 0,
      maxHeight,
      heightRatio: hasNonEmpty ? round4(minHeight / maxHeight) : 1,
    },
    paletteFlicker: {
      oscillatingPixels,
      singleFrameColorCount: singleHexes.length,
      singleFrameColors: singleHexes.slice(0, SPRITE_AUDIT_MAX_SINGLE_COLORS),
    },
    loopSeam,
  };
}
