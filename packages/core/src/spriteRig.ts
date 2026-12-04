import { round4 } from "./num.js";
import {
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

export interface BakeRigOptions {
  frames?: number[];
  keepRig?: boolean;
}

export interface BakeRigPlan {
  ops: Record<string, unknown>[];
  bakedFrames: number[];
  bakedLayers: string[];
  rigCleared: boolean;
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

function isOpaqueRaw(sprite: SpriteNode, px: Uint8Array, offset: number, bpp: number): boolean {
  if (bpp === 1) return px[offset] !== sprite.transparentIndex;
  return px[offset + 3]! > 0;
}

export function transformLayerCel(
  sprite: SpriteNode,
  cel: SpriteCel,
  t: BoneDeltaTransform,
): { x: number; y: number; w: number; h: number; data: string } | null {
  if (cel.data === undefined || cel.x === undefined || cel.y === undefined || cel.w === undefined || cel.h === undefined) return null;
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const bpp = bytesPerPixel(sprite);
  const srcPx = decodeCel(cel, bpp);
  if (typeof srcPx === "string") return null;
  const bounds = transformedCelBounds(cel.x, cel.y, cel.w, cel.h, t, W, H);
  if (!bounds) return null;

  const bw = bounds.maxX - bounds.minX + 1;
  const bh = bounds.maxY - bounds.minY + 1;
  const fill = sprite.colorMode === "indexed" ? sprite.transparentIndex ?? 0 : 0;
  const tmp = new Uint8Array(bw * bh * bpp);
  if (bpp === 1 && fill !== 0) tmp.fill(fill);

  let tightMinX = bw;
  let tightMaxX = -1;
  let tightMinY = bh;
  let tightMaxY = -1;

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
      const lx = x - bounds.minX;
      const ly = y - bounds.minY;
      const dp = (ly * bw + lx) * bpp;
      for (let k = 0; k < bpp; k++) tmp[dp + k] = srcPx[sp + k]!;
      if (lx < tightMinX) tightMinX = lx;
      if (lx > tightMaxX) tightMaxX = lx;
      if (ly < tightMinY) tightMinY = ly;
      if (ly > tightMaxY) tightMaxY = ly;
    }
  }

  if (tightMaxX < tightMinX || tightMaxY < tightMinY) return null;
  const outW = tightMaxX - tightMinX + 1;
  const outH = tightMaxY - tightMinY + 1;
  const outPx = new Uint8Array(outW * outH * bpp);
  for (let ry = 0; ry < outH; ry++) {
    const srcOff = ((tightMinY + ry) * bw + tightMinX) * bpp;
    outPx.set(tmp.subarray(srcOff, srcOff + outW * bpp), ry * outW * bpp);
  }
  return {
    x: bounds.minX + tightMinX,
    y: bounds.minY + tightMinY,
    w: outW,
    h: outH,
    data: encodeCel(outPx, bpp),
  };
}

export function bakeRigOps(doc: Document, spriteId: string, opts: BakeRigOptions = {}): BakeRigPlan {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);
  if (!sprite.rig) throw new Error(`sprite "${spriteId}" has no rig`);

  const nFrames = sprite.frames.length;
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

  const allFrames = frames.length === nFrames;
  const keepRig = opts.keepRig ?? !allFrames;
  const frameSet = new Set(frames);
  const frameTransforms = new Map<number, Map<string, BoneDeltaTransform>>();
  for (const f of frames) frameTransforms.set(f, rigLayerTransforms(sprite.rig, f));

  const ops: Record<string, unknown>[] = [];
  const bakedLayerSet = new Set<string>();

  for (const lid of sprite.children) {
    const layer = doc.nodes[lid];
    if (layer?.type !== "sprite_layer" || !layer.boneId) continue;

    const planned = new Map<number, { x: number; y: number; w: number; h: number; data: string } | null>();
    for (const f of frames) {
      const t = frameTransforms.get(f)!.get(layer.boneId);
      if (!t || t.identity) continue;
      const cel = celFor(layer, f);
      if (!cel || cel.data === undefined) continue;
      planned.set(f, transformLayerCel(sprite, cel, t));
    }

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
      ops.push({ op: "update", id: spriteId, props: { rig: { bones: sprite.rig.bones, poses: nextPoses } } });
    }
  }

  return {
    ops,
    bakedFrames: frames,
    bakedLayers: [...bakedLayerSet],
    rigCleared: !keepRig,
  };
}
