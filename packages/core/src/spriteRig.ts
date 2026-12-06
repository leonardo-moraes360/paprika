import { round4 } from "./num.js";
import {
  SPRITE_MAX_LAYERS,
  type Document,
  type Node,
  type SpriteBone,
  type SpriteCel,
  type SpriteFramePose,
  type SpriteLayerNode,
  type SpriteNode,
  type SpriteRig,
} from "./schema.js";
import { bytesPerPixel, celFor, decodeCel, encodeCel } from "./sprite.js";

export interface WorldBone {
  id: string;
  name: string;
  parentId: string | null;
  x: number;
  y: number;
  rotation: number;
  length: number;
  tipX: number;
  tipY: number;
}

export interface BoneDeltaTransform {
  rx: number;
  ry: number;
  px: number;
  py: number;
  dRot: number;
  cos: number;
  sin: number;
  identity: boolean;
}

export interface GridBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type RigRotationFilter = "nearest" | "rotsprite";

export interface BakeRigPostOutlineOption {
  color: number[];
  connectivity?: 4 | 8;
}

export interface BakeRigSmearOption {
  boneId: string;
  color: number[];
  thickness?: number;
  frames?: number[];
}

export interface BakeRigOptions {
  frames?: number[];
  keepRig?: boolean;
  rotationFilter?: RigRotationFilter;
  cleanupOrphans?: boolean;
  postOutline?: BakeRigPostOutlineOption;
  smear?: BakeRigSmearOption[];
}

export interface BakeRigPlan {
  ops: Record<string, unknown>[];
  bakedFrames: number[];
  bakedLayers: string[];
  rigCleared: boolean;
  orphansRemoved: number;
  outlineLayerId: string | null;
  smearLayerId: string | null;
}

export type RigEasing = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "overshoot";

export interface InterpolateRigOptions {
  keyframes?: Record<string, SpriteFramePose>;
  tag?: string;
  from?: number;
  to?: number;
  easing?: RigEasing;
  loop?: boolean;
  lockBones?: string[];
  linkCelsFrom?: number;
}

export interface InterpolateRigPlan {
  ops: Record<string, unknown>[];
  keyframeIndices: number[];
  interpolatedFrames: number[];
  touchedFrames: number[];
  linkedCels: number;
}

export function trigDeg(deg: number): { cos: number; sin: number } {
  const norm = ((deg % 360) + 360) % 360;
  if (norm === 0) return { cos: 1, sin: 0 };
  if (norm === 90) return { cos: 0, sin: 1 };
  if (norm === 180) return { cos: -1, sin: 0 };
  if (norm === 270) return { cos: 0, sin: -1 };
  const rad = (norm * Math.PI) / 180;
  return {
    cos: Math.round(Math.cos(rad) * 1e9) / 1e9 + 0,
    sin: Math.round(Math.sin(rad) * 1e9) / 1e9 + 0,
  };
}

export function rigWorldBones(rig: SpriteRig, frame?: number): WorldBone[] {
  const byId = new Map<string, SpriteBone>();
  for (const b of rig.bones) byId.set(b.id, b);
  const framePose: SpriteFramePose | undefined = frame !== undefined ? rig.poses[String(frame)] : undefined;
  const resolved = new Map<string, { x: number; y: number; rotation: number }>();
  const visiting = new Set<string>();

  const solve = (id: string): { x: number; y: number; rotation: number } => {
    const hit = resolved.get(id);
    if (hit) return hit;
    const b = byId.get(id);
    if (!b || visiting.has(id)) return { x: 0, y: 0, rotation: 0 };
    visiting.add(id);
    const p = framePose?.[id];
    const lx = b.x + (p?.dx ?? 0);
    const ly = b.y + (p?.dy ?? 0);
    const lRot = b.rotation + (p?.rotation ?? 0);
    let res: { x: number; y: number; rotation: number };
    if (b.parentId === null || !byId.has(b.parentId)) {
      res = { x: round4(lx), y: round4(ly), rotation: round4(lRot) };
    } else {
      const par = solve(b.parentId);
      const { cos, sin } = trigDeg(par.rotation);
      res = {
        x: round4(par.x + lx * cos - ly * sin),
        y: round4(par.y + lx * sin + ly * cos),
        rotation: round4(par.rotation + lRot),
      };
    }
    visiting.delete(id);
    resolved.set(id, res);
    return res;
  };

  return rig.bones.map((b) => {
    const w = solve(b.id);
    const { cos, sin } = trigDeg(w.rotation);
    return {
      id: b.id,
      name: b.name,
      parentId: b.parentId,
      x: w.x,
      y: w.y,
      rotation: w.rotation,
      length: b.length,
      tipX: round4(w.x + b.length * cos),
      tipY: round4(w.y + b.length * sin),
    };
  });
}

export function rigLayerTransforms(rig: SpriteRig, frame: number): Map<string, BoneDeltaTransform> {
  const rest = rigWorldBones(rig);
  const posed = rigWorldBones(rig, frame);
  const out = new Map<string, BoneDeltaTransform>();
  for (let i = 0; i < rest.length; i++) {
    const r = rest[i]!;
    const p = posed[i]!;
    const dRot = round4(p.rotation - r.rotation);
    const identity = dRot === 0 && p.x === r.x && p.y === r.y;
    const { cos, sin } = identity ? { cos: 1, sin: 0 } : trigDeg(dRot);
    out.set(r.id, { rx: r.x, ry: r.y, px: p.x, py: p.y, dRot, cos, sin, identity });
  }
  return out;
}

export function transformedCelBounds(
  celX: number,
  celY: number,
  celW: number,
  celH: number,
  t: BoneDeltaTransform,
  gridW: number,
  gridH: number,
): GridBounds | null {
  const corners: [number, number][] = [
    [celX, celY],
    [celX + celW, celY],
    [celX, celY + celH],
    [celX + celW, celY + celH],
  ];
  let minFx = Infinity;
  let maxFx = -Infinity;
  let minFy = Infinity;
  let maxFy = -Infinity;
  for (const [u, v] of corners) {
    const ux = u - t.rx;
    const vy = v - t.ry;
    const fx = t.px + ux * t.cos - vy * t.sin;
    const fy = t.py + ux * t.sin + vy * t.cos;
    if (fx < minFx) minFx = fx;
    if (fx > maxFx) maxFx = fx;
    if (fy < minFy) minFy = fy;
    if (fy > maxFy) maxFy = fy;
  }
  const minX = Math.max(0, Math.floor(minFx) - 1);
  const maxX = Math.min(gridW - 1, Math.ceil(maxFx) + 1);
  const minY = Math.max(0, Math.floor(minFy) - 1);
  const maxY = Math.min(gridH - 1, Math.ceil(maxFy) + 1);
  if (minX > maxX || minY > maxY) return null;
  return { minX, maxX, minY, maxY };
}

export function inverseSampleCoords(x: number, y: number, t: BoneDeltaTransform): [number, number] {
  const dx = x + 0.5 - t.px;
  const dy = y + 0.5 - t.py;
  const sx = Math.floor(t.rx + dx * t.cos + dy * t.sin + 1e-9);
  const sy = Math.floor(t.ry - dx * t.sin + dy * t.cos + 1e-9);
  return [sx, sy];
}

export function rotSpriteSampleReady(t: BoneDeltaTransform): boolean {
  const norm = ((t.dRot % 90) + 90) % 90;
  return norm > 1e-9 && 90 - norm > 1e-9;
}

export function scale3xCel(
  sprite: SpriteNode,
  srcPx: Uint8Array,
  cw: number,
  ch: number,
  bpp: number,
): Uint8Array {
  const uw = cw * 3;
  const uh = ch * 3;
  const out = new Uint8Array(uw * uh * bpp);
  const transpIdx = sprite.colorMode === "indexed" ? sprite.transparentIndex ?? 0 : 0;

  const keyAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= cw || y >= ch) return bpp === 1 ? transpIdx : 0;
    const o = (y * cw + x) * bpp;
    if (bpp === 1) return srcPx[o]!;
    const a = srcPx[o + 3]!;
    if (a === 0) return 0;
    return (((srcPx[o]! << 24) >>> 0) | (srcPx[o + 1]! << 16) | (srcPx[o + 2]! << 8) | a) >>> 0;
  };

  const writeKey = (ox: number, oy: number, k: number) => {
    const o = (oy * uw + ox) * bpp;
    if (bpp === 1) {
      out[o] = k;
    } else {
      out[o] = (k >>> 24) & 255;
      out[o + 1] = (k >>> 16) & 255;
      out[o + 2] = (k >>> 8) & 255;
      out[o + 3] = k & 255;
    }
  };

  for (let y = 0; y < ch; y++) {
    const oy = y * 3;
    for (let x = 0; x < cw; x++) {
      const ox = x * 3;
      const E = keyAt(x, y);
      const B = keyAt(x, y - 1);
      const D = keyAt(x - 1, y);
      const F = keyAt(x + 1, y);
      const H = keyAt(x, y + 1);
      if (B !== H && D !== F) {
        const A = keyAt(x - 1, y - 1);
        const C = keyAt(x + 1, y - 1);
        const G = keyAt(x - 1, y + 1);
        const I = keyAt(x + 1, y + 1);
        writeKey(ox, oy, D === B ? D : E);
        writeKey(ox + 1, oy, (D === B && E !== C) || (B === F && E !== A) ? B : E);
        writeKey(ox + 2, oy, B === F ? F : E);
        writeKey(ox, oy + 1, (D === B && E !== G) || (D === H && E !== A) ? D : E);
        writeKey(ox + 1, oy + 1, E);
        writeKey(ox + 2, oy + 1, (B === F && E !== I) || (H === F && E !== C) ? F : E);
        writeKey(ox, oy + 2, D === H ? D : E);
        writeKey(ox + 1, oy + 2, (D === H && E !== I) || (H === F && E !== G) ? H : E);
        writeKey(ox + 2, oy + 2, H === F ? F : E);
      } else {
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            writeKey(ox + dx, oy + dy, E);
          }
        }
      }
    }
  }
  return out;
}

function isOpaqueRaw(sprite: SpriteNode, px: Uint8Array, offset: number, bpp: number): boolean {
  if (bpp === 1) return px[offset] !== sprite.transparentIndex;
  return px[offset + 3]! > 0;
}

function trimBufferToCel(
  sprite: SpriteNode,
  buf: Uint8Array,
  originX: number,
  originY: number,
  bw: number,
  bh: number,
  bpp: number,
): { x: number; y: number; w: number; h: number; data: string } | null {
  let tightMinX = bw;
  let tightMaxX = -1;
  let tightMinY = bh;
  let tightMaxY = -1;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!isOpaqueRaw(sprite, buf, (y * bw + x) * bpp, bpp)) continue;
      if (x < tightMinX) tightMinX = x;
      if (x > tightMaxX) tightMaxX = x;
      if (y < tightMinY) tightMinY = y;
      if (y > tightMaxY) tightMaxY = y;
    }
  }
  if (tightMaxX < tightMinX || tightMaxY < tightMinY) return null;
  const outW = tightMaxX - tightMinX + 1;
  const outH = tightMaxY - tightMinY + 1;
  const outPx = new Uint8Array(outW * outH * bpp);
  for (let ry = 0; ry < outH; ry++) {
    const srcOff = ((tightMinY + ry) * bw + tightMinX) * bpp;
    outPx.set(buf.subarray(srcOff, srcOff + outW * bpp), ry * outW * bpp);
  }
  return {
    x: originX + tightMinX,
    y: originY + tightMinY,
    w: outW,
    h: outH,
    data: encodeCel(outPx, bpp),
  };
}

function cleanupOrphanPixelsInPlace(
  sprite: SpriteNode,
  buf: Uint8Array,
  bw: number,
  bh: number,
  bpp: number,
): number {
  let opaqueCount = 0;
  for (let i = 0; i < bw * bh; i++) {
    if (isOpaqueRaw(sprite, buf, i * bpp, bpp)) opaqueCount++;
  }
  if (opaqueCount < 2) return 0;

  const fillByte = sprite.colorMode === "indexed" ? sprite.transparentIndex ?? 0 : 0;
  const toClear: number[] = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = y * bw + x;
      if (!isOpaqueRaw(sprite, buf, idx * bpp, bpp)) continue;
      const hasNeighbor =
        (x > 0 && isOpaqueRaw(sprite, buf, (idx - 1) * bpp, bpp)) ||
        (x + 1 < bw && isOpaqueRaw(sprite, buf, (idx + 1) * bpp, bpp)) ||
        (y > 0 && isOpaqueRaw(sprite, buf, (idx - bw) * bpp, bpp)) ||
        (y + 1 < bh && isOpaqueRaw(sprite, buf, (idx + bw) * bpp, bpp));
      if (!hasNeighbor) toClear.push(idx);
    }
  }
  for (const idx of toClear) {
    const o = idx * bpp;
    if (bpp === 1) buf[o] = fillByte;
    else {
      buf[o] = 0;
      buf[o + 1] = 0;
      buf[o + 2] = 0;
      buf[o + 3] = 0;
    }
  }
  return toClear.length;
}

export function transformLayerCel(
  sprite: SpriteNode,
  cel: SpriteCel,
  t: BoneDeltaTransform,
  filter: RigRotationFilter = "nearest",
): { x: number; y: number; w: number; h: number; data: string } | null {
  return transformLayerCelEx(sprite, cel, t, filter, false).cel;
}

function transformLayerCelEx(
  sprite: SpriteNode,
  cel: SpriteCel,
  t: BoneDeltaTransform,
  filter: RigRotationFilter,
  cleanupOrphans: boolean,
): { cel: { x: number; y: number; w: number; h: number; data: string } | null; orphansRemoved: number } {
  if (cel.data === undefined || cel.x === undefined || cel.y === undefined || cel.w === undefined || cel.h === undefined) {
    return { cel: null, orphansRemoved: 0 };
  }
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const bpp = bytesPerPixel(sprite);
  const srcPx = decodeCel(cel, bpp);
  if (typeof srcPx === "string") return { cel: null, orphansRemoved: 0 };
  const bounds = transformedCelBounds(cel.x, cel.y, cel.w, cel.h, t, W, H);
  if (!bounds) return { cel: null, orphansRemoved: 0 };

  const bw = bounds.maxX - bounds.minX + 1;
  const bh = bounds.maxY - bounds.minY + 1;
  const fill = sprite.colorMode === "indexed" ? sprite.transparentIndex ?? 0 : 0;
  const tmp = new Uint8Array(bw * bh * bpp);
  if (bpp === 1 && fill !== 0) tmp.fill(fill);

  if (filter === "rotsprite" && rotSpriteSampleReady(t)) {
    const up = scale3xCel(sprite, srcPx, cel.w, cel.h, bpp);
    const uw = cel.w * 3;
    const uh = cel.h * 3;
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      const dy = y + 0.5 - t.py;
      const dySin = dy * t.sin;
      const dyCos = dy * t.cos;
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const dx = x + 0.5 - t.px;
        const fx = t.rx + dx * t.cos + dySin;
        const fy = t.ry - dx * t.sin + dyCos;
        const ux = Math.floor((fx - cel.x) * 3 + 1e-9);
        const uy = Math.floor((fy - cel.y) * 3 + 1e-9);
        if (ux < 0 || uy < 0 || ux >= uw || uy >= uh) continue;
        const sp = (uy * uw + ux) * bpp;
        if (!isOpaqueRaw(sprite, up, sp, bpp)) continue;
        const dp = ((y - bounds.minY) * bw + (x - bounds.minX)) * bpp;
        for (let k = 0; k < bpp; k++) tmp[dp + k] = up[sp + k]!;
      }
    }
  } else {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      const dy = y + 0.5 - t.py;
      const dySin = dy * t.sin;
      const dyCos = dy * t.cos;
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const dx = x + 0.5 - t.px;
        const sx = Math.floor(t.rx + dx * t.cos + dySin + 1e-9);
        const sy = Math.floor(t.ry - dx * t.sin + dyCos + 1e-9);
        if (sx < cel.x || sy < cel.y || sx >= cel.x + cel.w || sy >= cel.y + cel.h) continue;
        const sp = ((sy - cel.y) * cel.w + (sx - cel.x)) * bpp;
        if (!isOpaqueRaw(sprite, srcPx, sp, bpp)) continue;
        const dp = ((y - bounds.minY) * bw + (x - bounds.minX)) * bpp;
        for (let k = 0; k < bpp; k++) tmp[dp + k] = srcPx[sp + k]!;
      }
    }
  }

  const orphansRemoved = cleanupOrphans ? cleanupOrphanPixelsInPlace(sprite, tmp, bw, bh, bpp) : 0;
  return {
    cel: trimBufferToCel(sprite, tmp, bounds.minX, bounds.minY, bw, bh, bpp),
    orphansRemoved,
  };
}

function uniqueSpriteLayerId(doc: Document, base: string, used: Set<string>): string {
  if (!Object.hasOwn(doc.nodes, base) && !used.has(base)) {
    used.add(base);
    return base;
  }
  let n = 2;
  while (Object.hasOwn(doc.nodes, `${base}-${n}`) || used.has(`${base}-${n}`)) n++;
  const id = `${base}-${n}`;
  used.add(id);
  return id;
}

function stampLine(
  buf: Uint8Array,
  w: number,
  h: number,
  bpp: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  color: readonly number[],
): void {
  const start = -Math.floor((thickness - 1) / 2);
  const put = (cx: number, cy: number) => {
    for (let dy = 0; dy < thickness; dy++) {
      const py = cy + start + dy;
      if (py < 0 || py >= h) continue;
      for (let dx = 0; dx < thickness; dx++) {
        const px = cx + start + dx;
        if (px < 0 || px >= w) continue;
        const o = (py * w + px) * bpp;
        for (let k = 0; k < bpp; k++) buf[o + k] = color[k]!;
      }
    }
  };
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    put(x, y);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

export function bakeRigOps(doc: Document, spriteId: string, opts: BakeRigOptions = {}): BakeRigPlan {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);
  if (!sprite.rig) throw new Error(`sprite "${spriteId}" has no rig`);

  const nFrames = sprite.frames.length;
  const bpp = bytesPerPixel(sprite);
  let frames: number[];
  if (opts.frames !== undefined) {
    if (opts.frames.length === 0) throw new Error("frames cannot be empty");
    const seen = new Set<number>();
    for (const f of opts.frames) {
      if (!Number.isInteger(f) || f < 0 || f >= nFrames) {
        throw new Error(`frame ${f} does not exist; sprite "${spriteId}" has ${nFrames} frame(s)`);
      }
      seen.add(f);
    }
    frames = [...seen].sort((a, b) => a - b);
  } else {
    frames = Array.from({ length: nFrames }, (_, i) => i);
  }

  const filter: RigRotationFilter = opts.rotationFilter ?? sprite.rig.rotationFilter ?? "nearest";
  if (filter !== "nearest" && filter !== "rotsprite") {
    throw new Error(`unknown rotationFilter "${filter}"`);
  }
  const cleanupOrphans = opts.cleanupOrphans ?? false;

  if (opts.postOutline) {
    if (opts.postOutline.color.length !== bpp) {
      throw new Error(`postOutline.color expects ${bpp} byte(s) for ${sprite.colorMode} sprite`);
    }
    if (bpp === 1 && (opts.postOutline.color[0]! < 0 || opts.postOutline.color[0]! >= sprite.palette.length)) {
      throw new Error(`postOutline palette index ${opts.postOutline.color[0]} is out of range`);
    }
    const conn = opts.postOutline.connectivity ?? 4;
    if (conn !== 4 && conn !== 8) {
      throw new Error("postOutline.connectivity must be 4 or 8");
    }
  }

  const boneById = new Map<string, SpriteBone>();
  for (const b of sprite.rig.bones) boneById.set(b.id, b);
  if (opts.smear) {
    for (const sm of opts.smear) {
      if (!boneById.has(sm.boneId)) {
        throw new Error(`smear references unknown bone "${sm.boneId}"`);
      }
      if (sm.color.length !== bpp) {
        throw new Error(`smear.color expects ${bpp} byte(s) for ${sprite.colorMode} sprite`);
      }
      if (bpp === 1 && (sm.color[0]! < 0 || sm.color[0]! >= sprite.palette.length)) {
        throw new Error(`smear palette index ${sm.color[0]} is out of range`);
      }
      const th = sm.thickness ?? 1;
      if (!Number.isInteger(th) || th < 1 || th > 8) {
        throw new Error("smear.thickness must be an integer from 1 to 8");
      }
      if (sm.frames) {
        for (const f of sm.frames) {
          if (!Number.isInteger(f) || f < 0 || f >= nFrames) {
            throw new Error(`smear frame ${f} does not exist; sprite "${spriteId}" has ${nFrames} frame(s)`);
          }
        }
      }
    }
  }

  const allFrames = frames.length === nFrames;
  const keepRig = opts.keepRig ?? !allFrames;
  const frameSet = new Set(frames);
  const frameTransforms = new Map<number, Map<string, BoneDeltaTransform>>();
  for (const f of frames) frameTransforms.set(f, rigLayerTransforms(sprite.rig, f));

  const ops: Record<string, unknown>[] = [];
  const bakedLayerSet = new Set<string>();
  const plannedByLayer = new Map<string, Map<number, { x: number; y: number; w: number; h: number; data: string } | null>>();
  let orphansRemoved = 0;

  for (const lid of sprite.children) {
    const layer = doc.nodes[lid];
    if (layer?.type !== "sprite_layer" || !layer.boneId) continue;

    const planned = new Map<number, { x: number; y: number; w: number; h: number; data: string } | null>();
    for (const f of frames) {
      const t = frameTransforms.get(f)!.get(layer.boneId);
      if (!t || t.identity) continue;
      const cel = celFor(layer, f);
      if (!cel || cel.data === undefined) continue;
      const res = transformLayerCelEx(sprite, cel, t, filter, cleanupOrphans);
      planned.set(f, res.cel);
      orphansRemoved += res.orphansRemoved;
    }
    plannedByLayer.set(lid, planned);

    // If a non-planned frame links to a frame whose cel is about to change, unlink it first with its original pixels.
    const preserveLinks: { frame: number; cel: { x: number; y: number; w: number; h: number; data: string } }[] = [];
    for (const [k, rawCel] of Object.entries(layer.cels)) {
      const f = Number(k);
      if (rawCel.link === undefined || planned.has(f)) continue;
      if (!planned.has(rawCel.link)) continue;
      const src = layer.cels[String(rawCel.link)];
      if (src && src.data !== undefined) {
        preserveLinks.push({ frame: f, cel: { x: src.x!, y: src.y!, w: src.w!, h: src.h!, data: src.data } });
      }
    }

    // Emit linked cels first so their link targets remain untouched while applyPaint reads them.
    const linkedPlanned: number[] = [];
    const directPlanned: number[] = [];
    for (const f of [...planned.keys()].sort((a, b) => a - b)) {
      if (layer.cels[String(f)]?.link !== undefined) linkedPlanned.push(f);
      else directPlanned.push(f);
    }

    const emitPaint = (frame: number, next: { x: number; y: number; w: number; h: number; data: string } | null, unlink: boolean) => {
      if (next === null) {
        ops.push({ op: "paint", id: lid, frame, cel: null });
      } else {
        const op: Record<string, unknown> = {
          op: "paint",
          id: lid,
          frame,
          cel: { x: next.x, y: next.y, w: next.w, h: next.h },
          rect: next,
        };
        if (unlink) op.unlink = true;
        ops.push(op);
      }
    };

    for (const p of preserveLinks.sort((a, b) => a.frame - b.frame)) {
      emitPaint(p.frame, p.cel, true);
    }
    for (const f of linkedPlanned) {
      emitPaint(f, planned.get(f)!, true);
      bakedLayerSet.add(lid);
    }
    for (const f of directPlanned) {
      emitPaint(f, planned.get(f)!, false);
      bakedLayerSet.add(lid);
    }
  }

  const usedNewIds = new Set<string>();
  let extraLayers = 0;
  let outlineLayerId: string | null = null;
  let smearLayerId: string | null = null;
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const fillByte = sprite.colorMode === "indexed" ? sprite.transparentIndex ?? 0 : 0;

  // Post-composition exterior silhouette outline on a dedicated "Outline" sprite_layer.
  if (opts.postOutline) {
    const conn = opts.postOutline.connectivity ?? 4;
    const outlineCels: Record<string, SpriteCel> = {};
    for (const f of frames) {
      const mask = new Uint8Array(W * H);
      for (const lid of sprite.children) {
        const layer = doc.nodes[lid];
        if (layer?.type !== "sprite_layer" || !layer.visible || layer.reference) continue;
        const planned = plannedByLayer.get(lid);
        let cel: { x?: number; y?: number; w?: number; h?: number; data?: string } | null | undefined;
        if (planned && planned.has(f)) cel = planned.get(f);
        else cel = celFor(layer, f);
        if (!cel || cel.data === undefined || cel.x === undefined || cel.y === undefined || cel.w === undefined || cel.h === undefined) {
          continue;
        }
        const px = decodeCel(cel as SpriteCel, bpp);
        if (typeof px === "string") continue;
        for (let sy = 0; sy < cel.h; sy++) {
          const gy = cel.y + sy;
          if (gy < 0 || gy >= H) continue;
          for (let sx = 0; sx < cel.w; sx++) {
            const gx = cel.x + sx;
            if (gx < 0 || gx >= W) continue;
            if (isOpaqueRaw(sprite, px, (sy * cel.w + sx) * bpp, bpp)) {
              mask[gy * W + gx] = 1;
            }
          }
        }
      }
      const outBuf = new Uint8Array(W * H * bpp);
      if (bpp === 1 && fillByte !== 0) outBuf.fill(fillByte);
      let any = false;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const idx = y * W + x;
          if (mask[idx] !== 0) continue;
          let touches =
            (x > 0 && mask[idx - 1] !== 0) ||
            (x + 1 < W && mask[idx + 1] !== 0) ||
            (y > 0 && mask[idx - W] !== 0) ||
            (y + 1 < H && mask[idx + W] !== 0);
          if (!touches && conn === 8) {
            touches =
              (x > 0 && y > 0 && mask[idx - W - 1] !== 0) ||
              (x + 1 < W && y > 0 && mask[idx - W + 1] !== 0) ||
              (x > 0 && y + 1 < H && mask[idx + W - 1] !== 0) ||
              (x + 1 < W && y + 1 < H && mask[idx + W + 1] !== 0);
          }
          if (!touches) continue;
          any = true;
          const o = idx * bpp;
          for (let k = 0; k < bpp; k++) outBuf[o + k] = opts.postOutline.color[k]!;
        }
      }
      if (any) {
        const trimmed = trimBufferToCel(sprite, outBuf, 0, 0, W, H, bpp);
        if (trimmed) outlineCels[String(f)] = trimmed;
      }
    }
    if (Object.keys(outlineCels).length > 0) {
      if (sprite.children.length + extraLayers + 1 > SPRITE_MAX_LAYERS) {
        throw new Error(`sprite "${spriteId}" cannot add Outline layer (limit is ${SPRITE_MAX_LAYERS} layers)`);
      }
      outlineLayerId = uniqueSpriteLayerId(doc, `${spriteId}-outline`, usedNewIds);
      extraLayers++;
      ops.push({
        op: "create",
        parentId: spriteId,
        index: 0,
        node: {
          type: "sprite_layer",
          id: outlineLayerId,
          name: "Outline",
          cels: outlineCels,
        },
      });
    }
  }

  // Motion smear arcs on a dedicated "Smear" sprite_layer.
  if (opts.smear && opts.smear.length > 0) {
    const worldCache = new Map<number, Map<string, WorldBone>>();
    const worldOf = (f: number): Map<string, WorldBone> => {
      let m = worldCache.get(f);
      if (!m) {
        m = new Map();
        for (const wb of rigWorldBones(sprite.rig!, f)) m.set(wb.id, wb);
        worldCache.set(f, m);
      }
      return m;
    };
    const smearBuffers = new Map<number, Uint8Array>();
    const bufFor = (f: number): Uint8Array => {
      let b = smearBuffers.get(f);
      if (!b) {
        b = new Uint8Array(W * H * bpp);
        if (bpp === 1 && fillByte !== 0) b.fill(fillByte);
        smearBuffers.set(f, b);
      }
      return b;
    };
    for (const sm of opts.smear) {
      const targetFrames = sm.frames ? [...new Set(sm.frames)].sort((a, b) => a - b) : frames;
      const thickness = sm.thickness ?? 1;
      for (const f of targetFrames) {
        if (f <= 0) continue;
        const prev = worldOf(f - 1).get(sm.boneId);
        const cur = worldOf(f).get(sm.boneId);
        if (!prev || !cur) continue;
        const x0 = Math.floor(prev.tipX + 0.5);
        const y0 = Math.floor(prev.tipY + 0.5);
        const x1 = Math.floor(cur.tipX + 0.5);
        const y1 = Math.floor(cur.tipY + 0.5);
        if (x0 === x1 && y0 === y1) continue;
        const buf = bufFor(f);
        const da = shortestAngleDelta(prev.rotation, cur.rotation);
        if (cur.length > 0 && Math.abs(da) > 1) {
          const steps = Math.max(4, Math.min(36, Math.ceil(Math.abs(da) / 10)));
          let lx = x0;
          let ly = y0;
          for (let s = 1; s <= steps; s++) {
            const u = s / steps;
            const jx = prev.x + (cur.x - prev.x) * u;
            const jy = prev.y + (cur.y - prev.y) * u;
            const { cos, sin } = trigDeg(prev.rotation + da * u);
            const nx = Math.floor(jx + cur.length * cos + 0.5);
            const ny = Math.floor(jy + cur.length * sin + 0.5);
            stampLine(buf, W, H, bpp, lx, ly, nx, ny, thickness, sm.color);
            lx = nx;
            ly = ny;
          }
        } else {
          stampLine(buf, W, H, bpp, x0, y0, x1, y1, thickness, sm.color);
        }
      }
    }
    const smearCels: Record<string, SpriteCel> = {};
    for (const f of [...smearBuffers.keys()].sort((a, b) => a - b)) {
      const trimmed = trimBufferToCel(sprite, smearBuffers.get(f)!, 0, 0, W, H, bpp);
      if (trimmed) smearCels[String(f)] = trimmed;
    }
    if (Object.keys(smearCels).length > 0) {
      if (sprite.children.length + extraLayers + 1 > SPRITE_MAX_LAYERS) {
        throw new Error(`sprite "${spriteId}" cannot add Smear layer (limit is ${SPRITE_MAX_LAYERS} layers)`);
      }
      smearLayerId = uniqueSpriteLayerId(doc, `${spriteId}-smear`, usedNewIds);
      extraLayers++;
      ops.push({
        op: "create",
        parentId: spriteId,
        node: {
          type: "sprite_layer",
          id: smearLayerId,
          name: "Smear",
          cels: smearCels,
        },
      });
    }
  }

  if (!keepRig) {
    for (const lid of sprite.children) {
      const layer = doc.nodes[lid];
      if (layer?.type === "sprite_layer" && layer.boneId !== undefined) {
        ops.push({ op: "update", id: lid, props: { boneId: null } });
      }
    }
    ops.push({ op: "update", id: spriteId, props: { rig: null } });
  } else {
    const nextPoses: Record<string, SpriteFramePose> = {};
    let changed = false;
    for (const [k, v] of Object.entries(sprite.rig.poses)) {
      if (frameSet.has(Number(k))) changed = true;
      else nextPoses[k] = v;
    }
    if (changed) {
      ops.push({
        op: "update",
        id: spriteId,
        props: {
          rig: {
            bones: sprite.rig.bones,
            poses: nextPoses,
            ...(sprite.rig.rotationFilter ? { rotationFilter: sprite.rig.rotationFilter } : {}),
          },
        },
      });
    }
  }

  return {
    ops,
    bakedFrames: frames,
    bakedLayers: [...bakedLayerSet],
    rigCleared: !keepRig,
    orphansRemoved,
    outlineLayerId,
    smearLayerId,
  };
}

const RIG_EASINGS = new Set<string>(["linear", "ease-in", "ease-out", "ease-in-out", "overshoot"]);

function evalRigEasing(easing: RigEasing, t: number): number {
  switch (easing) {
    case "ease-in":
      return t * t;
    case "ease-out": {
      const u = 1 - t;
      return 1 - u * u;
    }
    case "ease-in-out":
      if (t < 0.5) return 2 * t * t;
      return 1 - ((-2 * t + 2) * (-2 * t + 2)) / 2;
    case "overshoot": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const u = t - 1;
      return 1 + c3 * u * u * u + c1 * u * u;
    }
    default:
      return t;
  }
}

function shortestAngleDelta(a: number, b: number): number {
  const diff = (b - a) % 360;
  let d = ((diff + 540) % 360) - 180;
  if (d === -180 && b > a) d = 180;
  return d;
}

function topoBoneOrder(bones: readonly SpriteBone[]): SpriteBone[] {
  const byId = new Map<string, SpriteBone>();
  for (const b of bones) byId.set(b.id, b);
  const visited = new Set<string>();
  const out: SpriteBone[] = [];
  const visit = (b: SpriteBone) => {
    if (visited.has(b.id)) return;
    if (b.parentId !== null) {
      const par = byId.get(b.parentId);
      if (par) visit(par);
    }
    visited.add(b.id);
    out.push(b);
  };
  for (const b of bones) visit(b);
  return out;
}

function cleanBonePose(dx: number, dy: number, rotation: number): { dx?: number; dy?: number; rotation?: number } | null {
  const rdx = round4(dx);
  const rdy = round4(dy);
  const rrot = round4(rotation);
  const entry: { dx?: number; dy?: number; rotation?: number } = {};
  if (rdx !== 0) entry.dx = rdx;
  if (rdy !== 0) entry.dy = rdy;
  if (rrot !== 0) entry.rotation = rrot;
  return Object.keys(entry).length > 0 ? entry : null;
}

function cloneFramePose(pose: SpriteFramePose | undefined): SpriteFramePose {
  const out: SpriteFramePose = {};
  if (!pose) return out;
  for (const [bid, p] of Object.entries(pose)) {
    const cleaned = cleanBonePose(p.dx ?? 0, p.dy ?? 0, p.rotation ?? 0);
    if (cleaned) out[bid] = cleaned;
  }
  return out;
}

function validateBonePoseEntry(frame: number, bid: string, p: { dx?: number; dy?: number; rotation?: number }): void {
  if (p.dx !== undefined && (!Number.isFinite(p.dx) || p.dx < -10_000 || p.dx > 10_000)) {
    throw new Error(`frame ${frame} bone "${bid}" dx must be between -10000 and 10000`);
  }
  if (p.dy !== undefined && (!Number.isFinite(p.dy) || p.dy < -10_000 || p.dy > 10_000)) {
    throw new Error(`frame ${frame} bone "${bid}" dy must be between -10000 and 10000`);
  }
  if (p.rotation !== undefined && (!Number.isFinite(p.rotation) || p.rotation < -3600 || p.rotation > 3600)) {
    throw new Error(`frame ${frame} bone "${bid}" rotation must be between -3600 and 3600`);
  }
}

export function interpolateRigOps(
  doc: Document,
  spriteId: string,
  options: InterpolateRigOptions = {},
): InterpolateRigPlan {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);
  if (!sprite.rig || sprite.rig.bones.length === 0) throw new Error(`sprite "${spriteId}" has no rig`);

  const nFrames = sprite.frames.length;
  if (options.tag !== undefined && (options.from !== undefined || options.to !== undefined)) {
    throw new Error("pass tag or from/to, not both");
  }

  let startFrame = 0;
  let endFrame = nFrames - 1;
  if (options.tag !== undefined) {
    const found = sprite.tags.find((t) => t.name === options.tag);
    if (!found) {
      const names = sprite.tags.map((t) => t.name).join(", ");
      throw new Error(`sprite "${spriteId}" has no tag "${options.tag}" (tags: ${names})`);
    }
    startFrame = found.from;
    endFrame = Math.min(found.to, nFrames - 1);
  } else {
    if (options.from !== undefined) startFrame = options.from;
    if (options.to !== undefined) endFrame = options.to;
  }
  if (!Number.isInteger(startFrame) || startFrame < 0 || startFrame >= nFrames) {
    throw new Error(`from frame ${startFrame} does not exist; sprite "${spriteId}" has ${nFrames} frame(s)`);
  }
  if (!Number.isInteger(endFrame) || endFrame < startFrame || endFrame >= nFrames) {
    throw new Error(`to frame ${endFrame} must be an integer from ${startFrame} to ${nFrames - 1}`);
  }

  const easing: RigEasing = options.easing ?? "linear";
  if (!RIG_EASINGS.has(easing)) {
    throw new Error(`unknown easing "${easing}"`);
  }

  const boneOrder = topoBoneOrder(sprite.rig.bones);
  const boneSet = new Set(boneOrder.map((b) => b.id));
  const lockSet = new Set<string>();
  if (options.lockBones) {
    for (const bid of options.lockBones) {
      if (!boneSet.has(bid)) {
        throw new Error(`lockBones references unknown bone "${bid}"`);
      }
      lockSet.add(bid);
    }
  }

  if (options.linkCelsFrom !== undefined) {
    if (!Number.isInteger(options.linkCelsFrom) || options.linkCelsFrom < 0 || options.linkCelsFrom >= nFrames) {
      throw new Error(`linkCelsFrom frame ${options.linkCelsFrom} does not exist; sprite "${spriteId}" has ${nFrames} frame(s)`);
    }
  }

  const kfMap = new Map<number, SpriteFramePose>();
  if (options.keyframes !== undefined) {
    for (const [k, rawPose] of Object.entries(options.keyframes)) {
      const f = Number(k);
      if (!/^\d+$/.test(k) || !Number.isInteger(f) || f < startFrame || f > endFrame) {
        throw new Error(`keyframe ${k} is outside range ${startFrame}..${endFrame}`);
      }
      for (const [bid, p] of Object.entries(rawPose)) {
        if (!boneSet.has(bid)) {
          throw new Error(`frame ${f} references unknown bone "${bid}"`);
        }
        validateBonePoseEntry(f, bid, p);
      }
      kfMap.set(f, cloneFramePose(rawPose));
    }
  } else {
    for (const [k, rawPose] of Object.entries(sprite.rig.poses)) {
      const f = Number(k);
      if (!Number.isInteger(f) || f < startFrame || f > endFrame) continue;
      if (Object.keys(rawPose).length === 0) continue;
      kfMap.set(f, cloneFramePose(rawPose));
    }
    if (kfMap.size === 1 && !kfMap.has(startFrame)) {
      kfMap.set(startFrame, {});
    }
  }

  const keyframeIndices = [...kfMap.keys()].sort((a, b) => a - b);
  if (keyframeIndices.length < 2) {
    throw new Error(`interpolate_rig needs at least 2 keyframes in range ${startFrame}..${endFrame} (found ${keyframeIndices.length})`);
  }

  const loop = options.loop ?? false;
  const generated = new Map<number, SpriteFramePose>();
  const interpolatedFrames: number[] = [];

  for (const kf of keyframeIndices) {
    generated.set(kf, cloneFramePose(kfMap.get(kf)));
  }

  const fillSegment = (fA: number, fB: number, steps: number, wrap: boolean) => {
    const poseA = kfMap.get(fA)!;
    const poseB = kfMap.get(fB)!;
    const span = endFrame - startFrame + 1;
    for (let s = 1; s < steps; s++) {
      const targetFrame = wrap ? startFrame + ((fA - startFrame + s) % span) : fA + s;
      const t = s / steps;
      const e = evalRigEasing(easing, t);
      const framePose: SpriteFramePose = {};
      for (const b of boneOrder) {
        const a = poseA[b.id];
        const bPose = poseB[b.id];
        if (!a && !bPose) continue;
        const dxA = a?.dx ?? 0;
        const dyA = a?.dy ?? 0;
        const rotA = a?.rotation ?? 0;
        const dxB = bPose?.dx ?? 0;
        const dyB = bPose?.dy ?? 0;
        const rotB = bPose?.rotation ?? 0;
        const dx = dxA + (dxB - dxA) * e;
        const dy = dyA + (dyB - dyA) * e;
        const rot = rotA + shortestAngleDelta(rotA, rotB) * e;
        const cleaned = cleanBonePose(dx, dy, rot);
        if (cleaned) framePose[b.id] = cleaned;
      }
      generated.set(targetFrame, framePose);
      interpolatedFrames.push(targetFrame);
    }
  };

  for (let i = 0; i < keyframeIndices.length - 1; i++) {
    const fA = keyframeIndices[i]!;
    const fB = keyframeIndices[i + 1]!;
    fillSegment(fA, fB, fB - fA, false);
  }
  if (loop) {
    const firstKf = keyframeIndices[0]!;
    const lastKf = keyframeIndices[keyframeIndices.length - 1]!;
    const span = endFrame - startFrame + 1;
    const wrapSteps = firstKf + span - lastKf;
    if (wrapSteps > 1) {
      fillSegment(lastKf, firstKf, wrapSteps, true);
    }
  }

  interpolatedFrames.sort((a, b) => a - b);
  const touchedFrames = [...generated.keys()].sort((a, b) => a - b);

  // Apply world-space rotation stabilization for lockBones in topological parent-before-child order.
  if (lockSet.size > 0) {
    for (const f of touchedFrames) {
      const pose = generated.get(f)!;
      const worldDeltaRot = new Map<string, number>();
      for (const b of boneOrder) {
        const parentDelta = b.parentId !== null ? (worldDeltaRot.get(b.parentId) ?? 0) : 0;
        const cur = pose[b.id];
        if (lockSet.has(b.id)) {
          const desiredWorld = cur?.rotation ?? 0;
          const localRot = round4(desiredWorld - parentDelta);
          const cleaned = cleanBonePose(cur?.dx ?? 0, cur?.dy ?? 0, localRot);
          if (cleaned) pose[b.id] = cleaned;
          else delete pose[b.id];
          worldDeltaRot.set(b.id, round4(parentDelta + (cleaned?.rotation ?? 0)));
        } else {
          worldDeltaRot.set(b.id, round4(parentDelta + (cur?.rotation ?? 0)));
        }
      }
    }
  }

  // Merge generated frames with untouched frames outside touchedFrames, ordered by frame index ascending.
  const mergedMap = new Map<number, SpriteFramePose>();
  for (const [k, v] of Object.entries(sprite.rig.poses)) {
    const f = Number(k);
    if (!generated.has(f) && Object.keys(v).length > 0) {
      mergedMap.set(f, v);
    }
  }
  for (const f of touchedFrames) {
    const p = generated.get(f)!;
    if (Object.keys(p).length > 0) {
      // Order bone keys deterministically by rig bone order.
      const ordered: SpriteFramePose = {};
      for (const b of sprite.rig.bones) {
        if (p[b.id]) ordered[b.id] = p[b.id]!;
      }
      mergedMap.set(f, ordered);
    }
  }
  const nextPoses: Record<string, SpriteFramePose> = {};
  for (const f of [...mergedMap.keys()].sort((a, b) => a - b)) {
    nextPoses[String(f)] = mergedMap.get(f)!;
  }

  const ops: Record<string, unknown>[] = [
    {
      op: "update",
      id: spriteId,
      props: {
        rig: {
          bones: sprite.rig.bones,
          poses: nextPoses,
          ...(sprite.rig.rotationFilter ? { rotationFilter: sprite.rig.rotationFilter } : {}),
        },
      },
    },
  ];

  let linkedCels = 0;
  if (options.linkCelsFrom !== undefined) {
    const srcFrame = options.linkCelsFrom;
    const srcKey = String(srcFrame);
    for (const lid of sprite.children) {
      const layer = doc.nodes[lid];
      if (layer?.type !== "sprite_layer" || !layer.boneId) continue;
      const srcCel = layer.cels[srcKey];
      if (!srcCel) continue;
      const linkTarget = srcCel.link !== undefined ? srcCel.link : srcFrame;
      for (const f of touchedFrames) {
        if (f === srcFrame || layer.cels[String(f)] !== undefined) continue;
        ops.push({ op: "paint", id: lid, frame: f, cel: { link: linkTarget } });
        linkedCels++;
      }
    }
  }

  return {
    ops,
    keyframeIndices,
    interpolatedFrames,
    touchedFrames,
    linkedCels,
  };
}
