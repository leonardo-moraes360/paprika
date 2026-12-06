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
