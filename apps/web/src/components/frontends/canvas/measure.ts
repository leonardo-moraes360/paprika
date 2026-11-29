import { isUnder, pickTarget } from "./target";
import type { Document } from "@paprika/core";
import type { Box } from "./types";

/** A measured distance: a line from (x1, y1) to (x2, y2) in world units (always horizontal or vertical) and its length. */
export type MeasureLine = { axis: "x" | "y"; x1: number; y1: number; x2: number; y2: number; value: number };
/** A dashed guide that carries a line's end to the edge of the other box when the two share no band. */
export type MeasureGuide = { x1: number; y1: number; x2: number; y2: number };
export type Measurement = { lines: MeasureLine[]; guides: MeasureGuide[] };

/** Up to two decimals, no trailing zeros. */
export const measureLabel = (value: number) => String(Math.round(value * 100) / 100);

type Span = { lo: number; hi: number };
const spanX = (b: Box): Span => ({ lo: b.x, hi: b.x + b.width });
const spanY = (b: Box): Span => ({ lo: b.y, hi: b.y + b.height });
const overlaps = (a: Span, b: Span) => a.lo < b.hi && b.lo < a.hi;
const mid = (a: Span, b: Span) => (Math.max(a.lo, b.lo) + Math.min(a.hi, b.hi)) / 2;
const MIN = 0.005;

/**
 * The distances from the selection `a` to the box under the pointer `b`, per axis:
 * - the two share a band on the other axis (aligned, or one over or inside the other): on an axis where they overlap, one line
 *   per pair of matching edges (left with left, right with right), which is the inset when one holds the other; on an axis where
 *   they do not, one line across the gap. The lines sit in the middle of the shared band.
 * - they share no band on either axis (diagonal): one gap line per axis from the middle of `a`, and a guide from its far end to
 *   the nearest edge of `b`.
 * A distance under 0.005 (touching edges) draws nothing.
 */
export function measure(a: Box, b: Box): Measurement {
  const ax = spanX(a), ay = spanY(a), bx = spanX(b), by = spanY(b);
  const lines: MeasureLine[] = [];
  const guides: MeasureGuide[] = [];
  const ox = overlaps(ax, bx), oy = overlaps(ay, by);
  const cx = (ax.lo + ax.hi) / 2, cy = (ay.lo + ay.hi) / 2;
  const h = (x1: number, x2: number, y: number) => {
    const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
    if (hi - lo >= MIN) lines.push({ axis: "x", x1: lo, y1: y, x2: hi, y2: y, value: hi - lo });
  };
  const v = (y1: number, y2: number, x: number) => {
    const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
    if (hi - lo >= MIN) lines.push({ axis: "y", x1: x, y1: lo, x2: x, y2: hi, value: hi - lo });
  };
  const gap = (s: Span, t: Span): [number, number] => (t.lo >= s.hi ? [s.hi, t.lo] : [t.hi, s.lo]);
  const nearest = (s: Span, p: number) => (p < s.lo ? s.lo : s.hi);

  if (!ox && !oy) {
    const [x1, x2] = gap(ax, bx);
    h(x1, x2, cy);
    const gx = bx.lo >= ax.hi ? bx.lo : bx.hi;
    guides.push({ x1: gx, y1: cy, x2: gx, y2: nearest(by, cy) });
    const [y1, y2] = gap(ay, by);
    v(y1, y2, cx);
    const gy = by.lo >= ay.hi ? by.lo : by.hi;
    guides.push({ x1: cx, y1: gy, x2: nearest(bx, cx), y2: gy });
    return { lines, guides };
  }
  if (oy) {
    const y = mid(ay, by);
    if (ox) {
      h(ax.lo, bx.lo, y);
      h(ax.hi, bx.hi, y);
    } else {
      const [x1, x2] = gap(ax, bx);
      h(x1, x2, y);
    }
  }
  if (ox) {
    const x = mid(ax, bx);
    if (oy) {
      v(ay.lo, by.lo, x);
      v(ay.hi, by.hi, x);
    } else {
      const [y1, y2] = gap(ay, by);
      v(y1, y2, x);
    }
  }
  return { lines, guides };
}

/**
 * The node Alt measures to, from the node under the pointer: a plain Alt resolves it like a click (the outermost group or
 * instance the selection is not inside of), Alt+Ctrl keeps the deepest node. The selection itself, or something inside it, means
 * its parent (the parent the selected nodes share; none when they have different parents or sit on the page).
 */
export function measureTarget(doc: Document, hovered: string | null, selection: readonly string[], deep: boolean): string | null {
  if (hovered === null || selection.length === 0 || !doc.nodes[hovered]) return null;
  const target = deep ? hovered : pickTarget(doc, hovered, selection);
  const inside = selection.some((s) => s === target || isUnder(doc, target, s));
  const id = inside ? sharedParent(doc, selection) : target;
  if (id === null) return null;
  const node = doc.nodes[id];
  return node && node.type !== "page" ? id : null;
}

function sharedParent(doc: Document, selection: readonly string[]): string | null {
  const parent = doc.nodes[selection[0]!]?.parentId ?? null;
  return selection.every((s) => (doc.nodes[s]?.parentId ?? null) === parent) ? parent : null;
}
