import { resolveLength, type Document, type FrameNode, type GridGeometry, type Layout } from "@paprika/core";

export type Side = "top" | "right" | "bottom" | "left";
export type Axis = "x" | "y";
export type Pad = [number, number, number, number];
export type LocalBox = { x: number; y: number; w: number; h: number };

/** One handle of a frame with auto-layout, in the frame's own coordinates (the origin is its top-left corner, before any rotation). */
export type SpacingHandle = { id: string; kind: "padding" | "gap"; side?: Side; axis: Axis; x: number; y: number; band?: LocalBox };

export type SpacingStart = { padding: Pad; gap: number; columnGap: number; rowGap: number; grid: boolean };

const SIDES: Side[] = ["top", "right", "bottom", "left"];

const clampLen = (n: number) => Math.max(0, Math.min(100_000, Math.round(n)));

export function padTuple(padding: Layout["padding"] | undefined): Pad {
  if (Array.isArray(padding) && padding.length === 4) return padding.map((v) => (typeof v === "number" ? v : 0)) as Pad;
  const n = typeof padding === "number" ? padding : 0;
  return [n, n, n, n];
}

export const packPadding = (p: Pad): number | Pad => (p[0] === p[1] && p[1] === p[2] && p[2] === p[3] ? p[0] : [p[0], p[1], p[2], p[3]]);

/** The four paddings of a frame in pixels (tokens and modes resolved), and its gap. */
export function spacingOf(doc: Document, frame: FrameNode, mode: string | undefined): SpacingStart | null {
  const layout = frame.layout;
  if (!layout || layout.mode === "none") return null;
  const one = (v: number | string) => resolveLength(doc, v, mode) ?? 0;
  const raw = layout.padding;
  const padding = Array.isArray(raw) ? padTuple(raw.map((v) => one(v)) as Layout["padding"]) : padTuple(one(raw));
  const gap = one(layout.gap);
  const grid = layout.mode === "grid";
  return { padding, gap, columnGap: grid && layout.columnGap !== undefined ? one(layout.columnGap) : gap, rowGap: grid && layout.rowGap !== undefined ? one(layout.rowGap) : gap, grid };
}

/** The padding after the handle of `side` moved by `(dx, dy)` along the frame's own axes. `all` (Alt) sets the four sides to the same value. */
export function paddingAfterDrag(start: Pad, side: Side, dx: number, dy: number, all: boolean): number | Pad {
  const i = SIDES.indexOf(side);
  const delta = side === "top" ? dy : side === "bottom" ? -dy : side === "left" ? dx : -dx;
  const next = clampLen(start[i]! + delta);
  if (all) return next;
  const pad: Pad = [start[0], start[1], start[2], start[3]];
  pad[i] = next;
  return packPadding(pad);
}

export const gapAfterDrag = (start: number, axis: Axis, dx: number, dy: number): number => clampLen(start + (axis === "x" ? dx : dy));

/** A move in the world turned into one along the frame's own axes (a frame rotated by `rotationDeg`). */
export function worldDeltaToLocal(dx: number, dy: number, rotationDeg: number): { x: number; y: number } {
  if (!rotationDeg) return { x: dx, y: dy };
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
}

export function samePadding(a: Layout["padding"] | undefined, b: Layout["padding"] | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

/**
 * The handles of a frame: one per padding side, one between each two neighbours of a line and, with wrap, one between each
 * two lines. `children` are the boxes of the children that take part in the layout, in order, in the frame's coordinates.
 */
export function spacingHandles(frame: { w: number; h: number }, padding: Pad, children: readonly LocalBox[], mode: "row" | "column"): SpacingHandle[] {
  const [pt, pr, pb, pl] = padding;
  const handles: SpacingHandle[] = [
    { id: "padding-top", kind: "padding", side: "top", axis: "y", x: frame.w / 2, y: pt },
    { id: "padding-right", kind: "padding", side: "right", axis: "x", x: frame.w - pr, y: frame.h / 2 },
    { id: "padding-bottom", kind: "padding", side: "bottom", axis: "y", x: frame.w / 2, y: frame.h - pb },
    { id: "padding-left", kind: "padding", side: "left", axis: "x", x: pl, y: frame.h / 2 },
  ];
  const lines: LocalBox[][] = [];
  for (const child of children) {
    const line = lines.at(-1);
    const prev = line?.at(-1);
    const wrapped = !!prev && (mode === "row" ? child.x < prev.x - 0.5 : child.y < prev.y - 0.5);
    if (!line || wrapped) lines.push([child]);
    else line.push(child);
  }
  let n = 0;
  const pushGap = (x: number, y: number, axis: Axis, band: LocalBox) => void handles.push({ id: `gap-${n++}`, kind: "gap", axis, x, y, band });
  const span = (lo: number, hi: number) => ({ lo: Math.min(lo, hi), size: Math.abs(hi - lo) });
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      if (mode === "row") {
        const top = Math.max(a.y, b.y);
        const bottom = Math.min(a.y + a.h, b.y + b.h);
        const x = span(a.x + a.w, b.x);
        pushGap((a.x + a.w + b.x) / 2, (top + bottom) / 2, "x", { x: x.lo, y: Math.min(top, bottom), w: x.size, h: Math.abs(bottom - top) });
      } else {
        const left = Math.max(a.x, b.x);
        const right = Math.min(a.x + a.w, b.x + b.w);
        const y = span(a.y + a.h, b.y);
        pushGap((left + right) / 2, (a.y + a.h + b.y) / 2, "y", { x: Math.min(left, right), y: y.lo, w: Math.abs(right - left), h: y.size });
      }
    }
  }
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i]!;
    const b = lines[i + 1]!;
    if (mode === "row") {
      const bottom = Math.max(...a.map((c) => c.y + c.h));
      const top = Math.min(...b.map((c) => c.y));
      const left = Math.min(...a.map((c) => c.x), ...b.map((c) => c.x));
      const right = Math.max(...a.map((c) => c.x + c.w), ...b.map((c) => c.x + c.w));
      const y = span(bottom, top);
      pushGap((left + right) / 2, (bottom + top) / 2, "y", { x: left, y: y.lo, w: right - left, h: y.size });
    } else {
      const right = Math.max(...a.map((c) => c.x + c.w));
      const left = Math.min(...b.map((c) => c.x));
      const top = Math.min(...a.map((c) => c.y), ...b.map((c) => c.y));
      const bottom = Math.max(...a.map((c) => c.y + c.h), ...b.map((c) => c.y + c.h));
      const x = span(right, left);
      pushGap((right + left) / 2, (top + bottom) / 2, "x", { x: x.lo, y: top, w: x.size, h: bottom - top });
    }
  }
  return handles;
}

function longestFree(covered: readonly boolean[], tracks: GridGeometry["rows"]): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  let run: { start: number; end: number } | null = null;
  tracks.forEach((track, i) => {
    if (covered[i]) {
      run = null;
      return;
    }
    run = run ? { start: run.start, end: track.start + track.size } : { start: track.start, end: track.start + track.size };
    if (!best || run.end - run.start > best.end - best.start) best = { ...run };
  });
  return best;
}

export function gridGapHandles(geo: GridGeometry): SpacingHandle[] {
  const areas = Object.values(geo.areas);
  const crosses = (lo: number, span: number, i: number) => lo <= i + 1 && lo + span - 1 >= i + 2;
  const within = (lo: number, span: number, r: number) => lo <= r + 1 && lo + span - 1 >= r + 1;
  const out: SpacingHandle[] = [];
  const top = geo.rows[0]?.start ?? 0;
  const bottom = geo.rows.length ? geo.rows.at(-1)!.start + geo.rows.at(-1)!.size : top;
  const left = geo.columns[0]?.start ?? 0;
  const right = geo.columns.length ? geo.columns.at(-1)!.start + geo.columns.at(-1)!.size : left;
  for (let i = 0; i < geo.columns.length - 1; i++) {
    const a = geo.columns[i]!;
    const x0 = a.start + a.size;
    const x1 = geo.columns[i + 1]!.start;
    const covered = geo.rows.map((_, r) => areas.some((ar) => crosses(ar.column, ar.columnSpan, i) && within(ar.row, ar.rowSpan, r)));
    const free = longestFree(covered, geo.rows);
    if (!free) continue;
    out.push({ id: `gap-column-${i}`, kind: "gap", axis: "x", x: (x0 + x1) / 2, y: (free.start + free.end) / 2, band: { x: x0, y: top, w: x1 - x0, h: bottom - top } });
  }
  for (let i = 0; i < geo.rows.length - 1; i++) {
    const a = geo.rows[i]!;
    const y0 = a.start + a.size;
    const y1 = geo.rows[i + 1]!.start;
    const covered = geo.columns.map((_, c) => areas.some((ar) => crosses(ar.row, ar.rowSpan, i) && within(ar.column, ar.columnSpan, c)));
    const free = longestFree(covered, geo.columns);
    if (!free) continue;
    out.push({ id: `gap-row-${i}`, kind: "gap", axis: "y", x: (free.start + free.end) / 2, y: (y0 + y1) / 2, band: { x: left, y: y0, w: right - left, h: y1 - y0 } });
  }
  return out;
}

export function paddingBand(frame: { w: number; h: number }, padding: Pad, side: Side): LocalBox {
  const [pt, pr, pb, pl] = padding;
  if (side === "top") return { x: 0, y: 0, w: frame.w, h: pt };
  if (side === "right") return { x: frame.w - pr, y: 0, w: pr, h: frame.h };
  if (side === "bottom") return { x: 0, y: frame.h - pb, w: frame.w, h: pb };
  return { x: 0, y: 0, w: pl, h: frame.h };
}

export function paddingHandles(frame: { w: number; h: number }, padding: Pad): SpacingHandle[] {
  return spacingHandles(frame, padding, [], "row");
}

function withGap(base: Layout, start: SpacingStart, axis: Axis, next: number, all: boolean): Layout {
  if (!start.grid) return { ...base, gap: next };
  const linked = base.columnGap === undefined && base.rowGap === undefined;
  if (linked) return { ...base, gap: next };
  if (all) return { ...base, columnGap: next, rowGap: next };
  return axis === "x" ? { ...base, columnGap: next } : { ...base, rowGap: next };
}

const gapStart = (start: SpacingStart, axis: Axis) => (!start.grid ? start.gap : axis === "x" ? start.columnGap : start.rowGap);

/** The layout after a handle moved by a world delta. */
export function layoutAfterDrag(base: Layout, start: SpacingStart, handle: Pick<SpacingHandle, "kind" | "side" | "axis">, world: { dx: number; dy: number }, rotation: number, all: boolean): Layout | null {
  const local = worldDeltaToLocal(world.dx, world.dy, rotation);
  if (handle.kind === "gap") return withGap(base, start, handle.axis, gapAfterDrag(gapStart(start, handle.axis), handle.axis, local.x, local.y), all);
  if (!handle.side) return null;
  return { ...base, padding: paddingAfterDrag(start.padding, handle.side, local.x, local.y, all) };
}

/** True when a layout's gap (for a gap handle) or paddings (for a padding one) are those the drag began with. */
export function unchangedSpacing(kind: "padding" | "gap", layout: Layout, start: SpacingStart): boolean {
  if (kind === "gap") {
    const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);
    if (!start.grid) return num(layout.gap, start.gap) === start.gap;
    return num(layout.gap, start.gap) === start.gap && num(layout.columnGap, start.columnGap) === start.columnGap && num(layout.rowGap, start.rowGap) === start.rowGap;
  }
  const now = Array.isArray(layout.padding) ? padTuple(layout.padding as Layout["padding"]) : padTuple(typeof layout.padding === "number" ? layout.padding : 0);
  return now.every((v, i) => v === start.padding[i]);
}

/** The layout after the arrow keys changed one handle's value by `delta` px (a gap, or the padding of one side; `all` sets the four paddings). */
export function layoutAfterStep(base: Layout, start: SpacingStart, handle: Pick<SpacingHandle, "kind" | "side"> & { axis?: Axis }, delta: number, all: boolean): Layout | null {
  const axis = handle.axis ?? "x";
  if (handle.kind === "gap") return withGap(base, start, axis, clampLen(gapStart(start, axis) + delta), all);
  if (!handle.side) return null;
  const i = SIDES.indexOf(handle.side);
  const next = clampLen(start.padding[i]! + delta);
  if (all) return { ...base, padding: next };
  const pad: Pad = [start.padding[0], start.padding[1], start.padding[2], start.padding[3]];
  pad[i] = next;
  return { ...base, padding: packPadding(pad) };
}
