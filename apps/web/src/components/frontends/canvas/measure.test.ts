import { describe, expect, it } from "vitest";
import type { Document } from "@paprika/core";
import { measure, measureLabel, measureTarget } from "./measure";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const values = (m: ReturnType<typeof measure>) => m.lines.map((l) => `${l.axis}${measureLabel(l.value)}`);

describe("measure", () => {
  it("measures the four insets to a box that holds the selection", () => {
    const m = measure(box(34, 14, 59, 17), box(0, 0, 380, 44));
    expect(values(m)).toEqual(["x34", "x287", "y14", "y13"]);
    expect(m.lines[0]).toMatchObject({ x1: 0, x2: 34, y1: 22.5 });
    expect(m.lines[2]).toMatchObject({ y1: 0, y2: 14, x1: 63.5 });
    expect(m.guides).toEqual([]);
  });

  it("measures one gap to an aligned sibling, in the middle of the shared band", () => {
    const m = measure(box(34, 14, 59, 17), box(346, 12, 20, 20));
    expect(values(m)).toEqual(["x253"]);
    expect(m.lines[0]).toMatchObject({ x1: 93, x2: 346, y1: 22.5 });
  });

  it("measures a gap below to a box under the selection", () => {
    const m = measure(box(0, 0, 100, 20), box(10, 50, 40, 10));
    expect(values(m)).toEqual(["y30"]);
    expect(m.lines[0]).toMatchObject({ x1: 30, y1: 20, y2: 50 });
  });

  it("measures one gap per axis to a diagonal box, with guides to its nearest edges", () => {
    const m = measure(box(0, 0, 10, 10), box(30, 40, 20, 20));
    expect(values(m)).toEqual(["x20", "y30"]);
    expect(m.guides).toEqual([
      { x1: 30, y1: 5, x2: 30, y2: 40 },
      { x1: 5, y1: 40, x2: 30, y2: 40 },
    ]);
  });

  it("measures matching edges of an overlapping box and skips touching edges", () => {
    const m = measure(box(0, 0, 100, 20), box(40, 0, 100, 20));
    expect(values(m)).toEqual(["x40", "x40"]);
  });

  it("measures a box to the left and above", () => {
    const m = measure(box(100, 100, 10, 10), box(0, 0, 20, 20));
    expect(values(m)).toEqual(["x80", "y80"]);
    expect(m.guides[0]).toEqual({ x1: 20, y1: 105, x2: 20, y2: 20 });
  });

  it("writes up to two decimals", () => {
    expect(measureLabel(12.3456)).toBe("12.35");
    expect(measureLabel(4)).toBe("4");
  });
});

const doc = (nodes: Record<string, { type: string; parentId: string | null }>) => ({ nodes: Object.fromEntries(Object.entries(nodes).map(([id, n]) => [id, { id, ...n }])) }) as unknown as Document;

describe("measureTarget", () => {
  const d = doc({
    page: { type: "page", parentId: null },
    card: { type: "frame", parentId: "page" },
    head: { type: "frame", parentId: "card" },
    label: { type: "text", parentId: "head" },
    plus: { type: "path", parentId: "head" },
    group: { type: "group", parentId: "head" },
    inner: { type: "rect", parentId: "group" },
  });

  it("measures to the hovered node", () => {
    expect(measureTarget(d, "plus", ["label"], false)).toBe("plus");
    expect(measureTarget(d, "card", ["label"], false)).toBe("card");
  });

  it("measures to the parent over the selection itself", () => {
    expect(measureTarget(d, "label", ["label"], false)).toBe("head");
    expect(measureTarget(d, "head", ["card"], false)).toBeNull();
  });

  it("resolves a group like a click, and Ctrl keeps the deepest node", () => {
    expect(measureTarget(d, "inner", ["label"], false)).toBe("group");
    expect(measureTarget(d, "inner", ["label"], true)).toBe("inner");
  });

  it("measures nothing without a hover, a selection or a shared parent", () => {
    expect(measureTarget(d, null, ["label"], false)).toBeNull();
    expect(measureTarget(d, "plus", [], false)).toBeNull();
    expect(measureTarget(d, "label", ["label", "inner"], true)).toBeNull();
  });
});
