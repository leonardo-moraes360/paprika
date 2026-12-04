import { bytesPerPixel, decodeCel, encodeCel, spriteOf } from "./sprite.js";
import {
  SPRITE_MAX_FRAMES,
  type Document,
  type SpriteCel,
  type SpriteFramePose,
  type SpriteLayerNode,
  type SpriteNode,
} from "./schema.js";

export interface PaintRun {
  x: number;
  y: number;
  values: number[];
}

export interface CelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PaintInput {
  id: string;
  frame: number;
  runs?: PaintRun[];
  rect?: CelBox & { data: string };
  unlink?: boolean;
  cel?: CelBox | { link: number } | null;
}

export interface SpriteFramesInput {
  id: string;
  action: "insert" | "delete" | "move" | "duplicate";
  at: number;
  count?: number;
  to?: number;
  durations?: number[];
}

type InverseOp = Record<string, unknown>;

interface Grid extends CelBox {
  px: Uint8Array;
}

function fillOf(sprite: SpriteNode): Uint8Array {
  return sprite.colorMode === "indexed"
    ? Uint8Array.of(sprite.transparentIndex ?? 0)
    : new Uint8Array(4);
}

function blank(box: CelBox, fill: Uint8Array): Grid {
  const bpp = fill.length;
  const px = new Uint8Array(box.w * box.h * bpp);
  if (fill.some((v) => v !== 0))
    for (let i = 0; i < box.w * box.h; i++) px.set(fill, i * bpp);
  return { ...box, px };
}

function reframe(g: Grid | null, box: CelBox, fill: Uint8Array): Grid {
  const out = blank(box, fill);
  if (!g) return out;
  const bpp = fill.length;
  const x0 = Math.max(g.x, box.x);
  const x1 = Math.min(g.x + g.w, box.x + box.w);
  for (
    let y = Math.max(g.y, box.y);
    y < Math.min(g.y + g.h, box.y + box.h);
    y++
  ) {
    if (x1 <= x0) break;
    const src = ((y - g.y) * g.w + (x0 - g.x)) * bpp;
    out.px.set(
      g.px.subarray(src, src + (x1 - x0) * bpp),
      ((y - box.y) * box.w + (x0 - box.x)) * bpp,
    );
  }
  return out;
}

function gridOf(cel: SpriteCel | undefined, bpp: number): Grid | null {
  if (!cel || cel.data === undefined) return null;
  const px = decodeCel(cel, bpp);
  if (typeof px === "string") throw new Error(px);
  return { x: cel.x!, y: cel.y!, w: cel.w!, h: cel.h!, px };
}

const sameBox = (a: CelBox, b: CelBox) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const union = (a: CelBox, b: CelBox): CelBox => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

function layerAndSprite(
  doc: Document,
  id: string,
): { layer: SpriteLayerNode; sprite: SpriteNode } {
  const layer = Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
  if (layer?.type !== "sprite_layer")
    throw new Error(`"${id}" is not a sprite layer`);
  const sprite = spriteOf(doc, layer);
  if (!sprite) throw new Error(`sprite layer "${id}" has no sprite`);
  return { layer, sprite };
}

interface Write {
  box: CelBox;
  px: Uint8Array;
}

function collectWrites(
  sprite: SpriteNode,
  op: PaintInput,
  bpp: number,
  allowed: CelBox[],
): Write[] {
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const grid = `${W}×${H} grid`;
  const fits = (b: CelBox) =>
    (b.x + b.w <= W && b.y + b.h <= H) ||
    allowed.some(
      (a) =>
        b.x >= a.x &&
        b.y >= a.y &&
        b.x + b.w <= a.x + a.w &&
        b.y + b.h <= a.y + a.h,
    );
  const writes: Write[] = [];
  (op.runs ?? []).forEach((run, r) => {
    if (run.values.length % bpp !== 0)
      throw new Error(`run ${r}: rgba values come in fours (r, g, b, a)`);
    const n = run.values.length / bpp;
    if (!fits({ x: run.x, y: run.y, w: n, h: 1 }))
      throw new Error(`run ${r} reaches past the ${grid}`);
    writes.push({
      box: { x: run.x, y: run.y, w: n, h: 1 },
      px: Uint8Array.from(run.values),
    });
  });
  if (op.rect) {
    const { x, y, w, h, data } = op.rect;
    if (!fits({ x, y, w, h })) throw new Error(`rect reaches past the ${grid}`);
    const px = decodeCel({ x, y, w, h, data }, bpp);
    if (typeof px === "string") throw new Error(`rect: ${px}`);
    writes.push({ box: { x, y, w, h }, px });
  }
  return writes;
}

function encode(g: Grid, bpp: number): SpriteCel {
  return { x: g.x, y: g.y, w: g.w, h: g.h, data: encodeCel(g.px, bpp) };
}

function diffRuns(
  before: Grid,
  after: Grid | null,
  fill: Uint8Array,
): number[][] {
  const bpp = fill.length;
  const runs: number[][] = [];
  const valueAfter = (x: number, y: number, k: number) => {
    if (
      !after ||
      x < after.x ||
      y < after.y ||
      x >= after.x + after.w ||
      y >= after.y + after.h
    )
      return fill[k]!;
    return after.px[((y - after.y) * after.w + (x - after.x)) * bpp + k]!;
  };
  for (let y = before.y; y < before.y + before.h; y++) {
    let run: number[] | null = null;
    for (let x = before.x; x < before.x + before.w; x++) {
      const p = ((y - before.y) * before.w + (x - before.x)) * bpp;
      let changed = false;
      for (let k = 0; k < bpp; k++)
        if (before.px[p + k] !== valueAfter(x, y, k)) changed = true;
      if (!changed) {
        run = null;
        continue;
      }
      if (!run) {
        run = [x, y];
        runs.push(run);
      }
      for (let k = 0; k < bpp; k++) run.push(before.px[p + k]!);
    }
  }
  return runs;
}

export function applyPaint(doc: Document, op: PaintInput): InverseOp[] {
  const { layer, sprite } = layerAndSprite(doc, op.id);
  const frames = sprite.frames.length;
  if (op.frame >= frames)
    throw new Error(
      `frame ${op.frame} does not exist; sprite "${sprite.id}" has ${frames} frame(s)`,
    );
  const bpp = bytesPerPixel(sprite);
  const fill = fillOf(sprite);
  const key = String(op.frame);
  const old = layer.cels[key];
  const hasWrites = (op.runs?.length ?? 0) > 0 || op.rect !== undefined;
  if (old?.link !== undefined && !op.unlink && hasWrites)
    throw new Error(
      `cel ${key} of "${layer.id}" links to frame ${old.link}; pass unlink: true to paint it`,
    );
  const before = old?.link !== undefined ? null : gridOf(old, bpp);
  let cur: Grid | null =
    old?.link !== undefined
      ? op.unlink
        ? gridOf(layer.cels[String(old.link)], bpp)
        : null
      : before;
  const allowed: CelBox[] = [];
  if (cur) allowed.push(cur);
  if (op.cel && !("link" in op.cel)) allowed.push(op.cel);
  const writes = collectWrites(sprite, op, bpp, allowed);
  if (writes.length) {
    let box = cur ?? writes[0]!.box;
    for (const w of writes) box = union(box, w.box);
    cur =
      !cur || !sameBox(cur, box)
        ? reframe(cur, box, fill)
        : { ...cur, px: cur.px.slice() };
    for (const w of writes)
      for (let y = 0; y < w.box.h; y++)
        cur.px.set(
          w.px.subarray(y * w.box.w * bpp, (y + 1) * w.box.w * bpp),
          ((w.box.y - cur.y + y) * cur.w + (w.box.x - cur.x)) * bpp,
        );
  }
  let next: SpriteCel | undefined;
  if (op.cel === null) next = undefined;
  else if (op.cel && "link" in op.cel) next = { link: op.cel.link };
  else if (op.cel) next = encode(reframe(cur, op.cel, fill), bpp);
  else if (cur) next = encode(cur, bpp);
  else next = old;
  const cels = { ...layer.cels };
  if (next) cels[key] = next;
  else delete cels[key];
  layer.cels = cels;
  if (!old)
    return next ? [{ op: "paint", id: op.id, frame: op.frame, cel: null }] : [];
  if (old.link !== undefined)
    return next?.link === old.link
      ? []
      : [{ op: "paint", id: op.id, frame: op.frame, cel: { link: old.link } }];
  const after =
    next?.link !== undefined
      ? gridOf(cels[String(next.link)], bpp)
      : gridOf(next, bpp);
  const runs = diffRuns(before!, after, fill);
  const inv: InverseOp = { op: "paint", id: op.id, frame: op.frame };
  if (runs.length)
    inv.runs = runs.map(([x, y, ...values]) => ({ x, y, values }));
  if (next?.link !== undefined) inv.unlink = true;
  if (!after || !sameBox(after, before!))
    inv.cel = { x: before!.x, y: before!.y, w: before!.w, h: before!.h };
  return Object.keys(inv).length > 3 || next?.link !== undefined ? [inv] : [];
}

function spriteAt(doc: Document, id: string): SpriteNode {
  const n = Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
  if (n?.type !== "sprite") throw new Error(`"${id}" is not a sprite`);
  return n;
}

function layersOf(doc: Document, sprite: SpriteNode): SpriteLayerNode[] {
  return sprite.children
    .map((id) => doc.nodes[id])
    .filter((l): l is SpriteLayerNode => l?.type === "sprite_layer");
}

function sortedCels(entries: [number, SpriteCel][]): Record<string, SpriteCel> {
  const out: Record<string, SpriteCel> = {};
  for (const [k, c] of entries.sort((a, b) => a[0] - b[0])) out[String(k)] = c;
  return out;
}

function sortedPoses(
  entries: [number, SpriteFramePose][],
): Record<string, SpriteFramePose> {
  const out: Record<string, SpriteFramePose> = {};
  for (const [k, p] of entries.sort((a, b) => a[0] - b[0])) out[String(k)] = p;
  return out;
}

function remap(doc: Document, sprite: SpriteNode, map: (k: number) => number) {
  for (const layer of layersOf(doc, sprite)) {
    const entries = Object.entries(layer.cels).map(
      ([k, c]): [number, SpriteCel] => [
        map(Number(k)),
        c.link !== undefined ? { link: map(c.link) } : c,
      ],
    );
    layer.cels = sortedCels(entries);
  }
  if (sprite.rig) {
    const entries = Object.entries(sprite.rig.poses).map(
      ([k, p]): [number, SpriteFramePose] => [map(Number(k)), p],
    );
    sprite.rig = { ...sprite.rig, poses: sortedPoses(entries) };
  }
}

function checkCount(sprite: SpriteNode, n: number) {
  if (n > SPRITE_MAX_FRAMES)
    throw new Error(
      `sprite "${sprite.id}" would have ${n} frames; the limit is ${SPRITE_MAX_FRAMES}`,
    );
}

function checkRange(sprite: SpriteNode, at: number, count: number) {
  const n = sprite.frames.length;
  if (at + count > n)
    throw new Error(
      `frames ${at}..${at + count - 1} do not exist; sprite "${sprite.id}" has ${n} frame(s)`,
    );
}

function insertFrames(
  doc: Document,
  sprite: SpriteNode,
  at: number,
  durations: number[],
) {
  const count = durations.length;
  sprite.frames = [
    ...sprite.frames.slice(0, at),
    ...durations.map((duration) => ({ duration })),
    ...sprite.frames.slice(at),
  ];
  sprite.tags = sprite.tags.map((t) => ({
    ...t,
    from: t.from >= at ? t.from + count : t.from,
    to: t.to >= at ? t.to + count : t.to,
  }));
  remap(doc, sprite, (k) => (k >= at ? k + count : k));
}

export function applySpriteFrames(
  doc: Document,
  op: SpriteFramesInput,
): InverseOp[] {
  const sprite = spriteAt(doc, op.id);
  const n = sprite.frames.length;
  const count = op.count ?? 1;
  if (op.to !== undefined && op.action !== "move")
    throw new Error("to is only for move");
  if (op.durations !== undefined && op.action !== "insert")
    throw new Error("durations is only for insert");
  switch (op.action) {
    case "insert": {
      if (op.at > n)
        throw new Error(
          `insert at ${op.at}: sprite "${sprite.id}" has ${n} frame(s)`,
        );
      if (op.durations && op.durations.length !== count)
        throw new Error(
          `durations has ${op.durations.length} entries; count is ${count}`,
        );
      checkCount(sprite, n + count);
      insertFrames(
        doc,
        sprite,
        op.at,
        op.durations ?? Array.from({ length: count }, () => 100),
      );
      return [
        { op: "sprite_frames", id: op.id, action: "delete", at: op.at, count },
      ];
    }
    case "duplicate": {
      checkRange(sprite, op.at, count);
      checkCount(sprite, n + count);
      const end = op.at + count;
      const poseCopies: [number, SpriteFramePose][] = [];
      if (sprite.rig) {
        for (let s = op.at; s < end; s++) {
          const p = sprite.rig.poses[String(s)];
          if (p) poseCopies.push([s + count, structuredClone(p)]);
        }
      }
      const copies = layersOf(doc, sprite).map((l) => {
        const out: [number, SpriteCel][] = [];
        for (let s = op.at; s < end; s++) {
          const c = l.cels[String(s)];
          if (!c) continue;
          if (c.link === undefined) out.push([s + count, c]);
          else
            out.push([
              s + count,
              { link: c.link >= op.at ? c.link + count : c.link },
            ]);
        }
        return out;
      });
      insertFrames(
        doc,
        sprite,
        end,
        sprite.frames.slice(op.at, end).map((f) => f.duration),
      );
      if (sprite.rig && poseCopies.length) {
        sprite.rig = {
          ...sprite.rig,
          poses: sortedPoses([
            ...Object.entries(sprite.rig.poses).map(
              ([k, p]): [number, SpriteFramePose] => [Number(k), p],
            ),
            ...poseCopies,
          ]),
        };
      }
      layersOf(doc, sprite).forEach((l, i) => {
        if (copies[i]!.length)
          l.cels = sortedCels([
            ...Object.entries(l.cels).map(([k, c]): [number, SpriteCel] => [
              Number(k),
              c,
            ]),
            ...copies[i]!,
          ]);
      });
      return [
        { op: "sprite_frames", id: op.id, action: "delete", at: end, count },
      ];
    }
    case "move": {
      if (op.to === undefined)
        throw new Error(
          "move needs to (the first index of the frames after the move)",
        );
      checkRange(sprite, op.at, count);
      if (op.to > n - count)
        throw new Error(
          `move to ${op.to}: with ${count} frame(s) moved, the last start is ${n - count}`,
        );
      if (op.to === op.at) return [];
      const order = Array.from({ length: n }, (_, i) => i);
      const block = order.splice(op.at, count);
      order.splice(op.to, 0, ...block);
      const index = new Array<number>(n);
      order.forEach((old, i) => (index[old] = i));
      sprite.frames = order.map((old) => sprite.frames[old]!);
      remap(doc, sprite, (k) => index[k]!);
      return [
        {
          op: "sprite_frames",
          id: op.id,
          action: "move",
          at: op.to,
          count,
          to: op.at,
        },
      ];
    }
    case "delete": {
      checkRange(sprite, op.at, count);
      if (count >= n)
        throw new Error(`sprite "${sprite.id}" needs at least one frame`);
      const end = op.at + count;
      const gone = (k: number) => k >= op.at && k < end;
      const shift = (k: number) => (k >= end ? k - count : k);
      const inverse: InverseOp[] = [
        {
          op: "sprite_frames",
          id: op.id,
          action: "insert",
          at: op.at,
          count,
          durations: sprite.frames.slice(op.at, end).map((f) => f.duration),
        },
      ];
      const prevTags = sprite.tags;
      const tags = prevTags
        .map((t) => ({
          ...t,
          from:
            t.from >= end ? t.from - count : t.from >= op.at ? op.at : t.from,
          to: t.to >= end ? t.to - count : t.to >= op.at ? op.at - 1 : t.to,
        }))
        .filter((t) => t.from <= t.to);
      if (JSON.stringify(tags) !== JSON.stringify(prevTags))
        inverse.push({ op: "update", id: op.id, props: { tags: prevTags } });
      if (sprite.rig) {
        const prevRig = sprite.rig;
        const nextEntries: [number, SpriteFramePose][] = [];
        let hadDeletedPose = false;
        for (const [kStr, p] of Object.entries(prevRig.poses)) {
          const k = Number(kStr);
          if (gone(k)) hadDeletedPose = true;
          else nextEntries.push([shift(k), p]);
        }
        if (hadDeletedPose) {
          inverse.push({
            op: "update",
            id: op.id,
            props: { rig: structuredClone(prevRig) },
          });
        }
        sprite.rig = { ...prevRig, poses: sortedPoses(nextEntries) };
      }
      const layerInverse: InverseOp[] = [];
      for (const layer of layersOf(doc, sprite)) {
        const restore: Record<string, SpriteCel> = {};
        const owner = new Map<number, number>();
        const entries: [number, SpriteCel][] = [];
        for (const [k, c] of Object.entries(layer.cels).map(
          ([k, c]): [number, SpriteCel] => [Number(k), c],
        )) {
          if (gone(k)) {
            restore[String(k)] = c;
            continue;
          }
          if (c.link === undefined) {
            entries.push([shift(k), c]);
            continue;
          }
          if (!gone(c.link)) {
            entries.push([shift(k), { link: shift(c.link) }]);
            continue;
          }
          restore[String(k)] = c;
          const first = owner.get(c.link);
          if (first === undefined) {
            owner.set(c.link, k);
            entries.push([shift(k), layer.cels[String(c.link)]!]);
          } else entries.push([shift(k), { link: shift(first) }]);
        }
        layer.cels = sortedCels(entries);
        if (Object.keys(restore).length)
          layerInverse.push({
            op: "update",
            id: layer.id,
            props: Object.fromEntries(
              Object.entries(restore).map(([k, c]) => [`cels.${k}`, c]),
            ),
          });
      }
      sprite.frames = [
        ...sprite.frames.slice(0, op.at),
        ...sprite.frames.slice(end),
      ];
      sprite.tags = tags;
      return [...inverse, ...layerInverse];
    }
  }
}
