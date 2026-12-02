import {
  bytesPerPixel,
  celFor,
  decodeCel,
  paletteRGBA,
  type Document,
  type Op,
  type PaintRun,
  type SpriteLayerNode,
  type SpriteNode,
} from "@paprika/core";
import type { NodeBox, Pt } from "../types";

export type Cell = { x: number; y: number };

export type PixelTarget = { sprite: SpriteNode; layer: SpriteLayerNode };

export function pixelTarget(
  doc: Document,
  spriteId: string,
  layerId: string,
): PixelTarget | null {
  const sprite = doc.nodes[spriteId];
  const layer = doc.nodes[layerId];
  if (
    sprite?.type !== "sprite" ||
    layer?.type !== "sprite_layer" ||
    !sprite.children.includes(layerId)
  )
    return null;
  return { sprite, layer };
}

export function cellAt(
  box: NodeBox,
  gridWidth: number,
  gridHeight: number,
  p: Pt,
): Cell {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const a = (-box.rotation * Math.PI) / 180;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a) + box.width / 2;
  const ly = dx * Math.sin(a) + dy * Math.cos(a) + box.height / 2;
  return {
    x: Math.floor((lx / box.width) * gridWidth),
    y: Math.floor((ly / box.height) * gridHeight),
  };
}

export function lineCells(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [];
  const dx = Math.abs(b.x - a.x);
  const dy = -Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx + dy;
  let { x, y } = a;
  for (;;) {
    out.push({ x, y });
    if (x === b.x && y === b.y) return out;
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

export function brushCells(c: Cell, size: number): Cell[] {
  const n = Math.max(1, Math.floor(size));
  const start = -Math.floor((n - 1) / 2);
  const out: Cell[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      out.push({ x: c.x + start + x, y: c.y + start + y });
  return out;
}

export function pixelValue(
  doc: Document,
  sprite: SpriteNode,
  index: number | null,
): number[] {
  if (sprite.colorMode === "indexed")
    return [index ?? sprite.transparentIndex ?? 0];
  if (index === null) return [0, 0, 0, 0];
  return [...(paletteRGBA(doc, sprite)[index] ?? [0, 0, 0, 255])];
}

export class Stroke {
  readonly cells = new Map<number, number[]>();
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  add(cells: Iterable<Cell>, value: number[]): boolean {
    let changed = false;
    for (const { x, y } of cells) {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
      const key = y * this.width + x;
      const have = this.cells.get(key);
      if (have && have.every((v, i) => v === value[i])) continue;
      this.cells.set(key, value);
      changed = true;
    }
    return changed;
  }

  runs(): PaintRun[] {
    const keys = [...this.cells.keys()].sort((a, b) => a - b);
    const runs: PaintRun[] = [];
    let run: PaintRun | null = null;
    let next = -1;
    for (const key of keys) {
      const x = key % this.width;
      const y = (key - x) / this.width;
      if (!run || key !== next || x === 0) {
        run = { x, y, values: [] };
        runs.push(run);
      }
      run.values.push(...this.cells.get(key)!);
      next = key + 1;
    }
    return runs;
  }
}

export function paintOp(
  layerId: string,
  frame: number,
  runs: PaintRun[],
  unlink = false,
): Op {
  return {
    op: "paint",
    id: layerId,
    frame,
    runs,
    ...(unlink ? { unlink: true } : {}),
  } as Op;
}

export function linkedTo(layer: SpriteLayerNode, frame: number): number | null {
  return layer.cels[String(frame)]?.link ?? null;
}

export function layerPixel(
  doc: Document,
  sprite: SpriteNode,
  layer: SpriteLayerNode,
  frame: number,
  c: Cell,
): number[] | null {
  if (c.x < 0 || c.y < 0 || c.x >= sprite.gridWidth || c.y >= sprite.gridHeight)
    return null;
  const bpp = bytesPerPixel(sprite);
  const cel = celFor(layer, frame);
  const inside =
    cel &&
    cel.data !== undefined &&
    c.x >= cel.x! &&
    c.y >= cel.y! &&
    c.x < cel.x! + cel.w! &&
    c.y < cel.y! + cel.h!;
  if (!inside) return pixelValue(doc, sprite, null);
  const px = decodeCel(cel, bpp);
  if (typeof px === "string") return null;
  const p = ((c.y - cel.y!) * cel.w! + (c.x - cel.x!)) * bpp;
  return [...px.subarray(p, p + bpp)];
}

export function paletteIndexOf(
  doc: Document,
  sprite: SpriteNode,
  value: number[],
): number | null {
  if (sprite.colorMode === "indexed") return value[0] ?? null;
  if (value[3] === 0) return null;
  const i = paletteRGBA(doc, sprite).findIndex(
    (c) => c !== null && c.every((v, k) => v === value[k]),
  );
  return i < 0 ? null : i;
}

export function defaultLayer(doc: Document, sprite: SpriteNode): string | null {
  for (let i = sprite.children.length - 1; i >= 0; i--) {
    const layer = doc.nodes[sprite.children[i]!];
    if (
      layer?.type === "sprite_layer" &&
      layer.visible &&
      !layer.locked &&
      !layer.reference
    )
      return layer.id;
  }
  const any = sprite.children.find(
    (id) => doc.nodes[id]?.type === "sprite_layer",
  );
  return any ?? null;
}

export function layerGrid(
  doc: Document,
  sprite: SpriteNode,
  layer: SpriteLayerNode,
  frame: number,
): Uint8Array {
  const bpp = bytesPerPixel(sprite);
  const W = sprite.gridWidth;
  const out = new Uint8Array(W * sprite.gridHeight * bpp);
  const fill = pixelValue(doc, sprite, null);
  if (fill.some((v) => v !== 0))
    for (let i = 0; i < W * sprite.gridHeight; i++) out.set(fill, i * bpp);
  const cel = celFor(layer, frame);
  if (!cel || cel.data === undefined) return out;
  const px = decodeCel(cel, bpp);
  if (typeof px === "string") return out;
  for (let y = 0; y < cel.h!; y++) {
    const gy = cel.y! + y;
    if (gy >= sprite.gridHeight) break;
    const w = Math.min(cel.w!, W - cel.x!);
    if (w <= 0) break;
    out.set(
      px.subarray(y * cel.w! * bpp, (y * cel.w! + w) * bpp),
      (gy * W + cel.x!) * bpp,
    );
  }
  return out;
}

export function floodCells(
  grid: Uint8Array,
  width: number,
  height: number,
  bpp: number,
  start: Cell,
): Cell[] {
  if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height)
    return [];
  const at = (i: number) => grid.subarray(i * bpp, i * bpp + bpp);
  const target = at(start.y * width + start.x).slice();
  const same = (i: number) => {
    const v = at(i);
    for (let k = 0; k < bpp; k++) if (v[k] !== target[k]) return false;
    return true;
  };
  const seen = new Uint8Array(width * height);
  const out: Cell[] = [];
  const stack = [start.y * width + start.x];
  seen[stack[0]!] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    out.push({ x, y });
    const next = [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ];
    for (const n of next) {
      if (n < 0 || seen[n] || !same(n)) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return out;
}

export function snapLine(a: Cell, b: Cell): Cell {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > 2 * ay) return { x: b.x, y: a.y };
  if (ay > 2 * ax) return { x: a.x, y: b.y };
  const d = Math.max(ax, ay);
  return { x: a.x + Math.sign(dx) * d, y: a.y + Math.sign(dy) * d };
}

export function snapSquare(a: Cell, b: Cell): Cell {
  const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return { x: a.x + (b.x < a.x ? -d : d), y: a.y + (b.y < a.y ? -d : d) };
}

export function rectCells(a: Cell, b: Cell): Cell[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const out: Cell[] = [];
  for (let x = x0; x <= x1; x++) {
    out.push({ x, y: y0 });
    if (y1 !== y0) out.push({ x, y: y1 });
  }
  for (let y = y0 + 1; y < y1; y++) {
    out.push({ x: x0, y });
    if (x1 !== x0) out.push({ x: x1, y });
  }
  return out;
}
