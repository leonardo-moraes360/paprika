import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  exportTailwind,
  gridGeometry,
  layout,
  lintDocument,
  nodeStyle,
  renderHTML,
  type Document,
  type NodeInput,
} from "../src/index.js";

const rect = (
  id: string,
  width: number | "fill" | "hug",
  height: number | "fill" | "hug",
  extra: Record<string, unknown> = {},
): NodeInput =>
  ({ type: "rect", id, width, height, fill: "#c43d27", ...extra }) as NodeInput;

const grid = (
  layoutProps: Record<string, unknown>,
  children: NodeInput[],
  width: number | "hug" = 600,
  height: number | "hug" = "hug",
): Document =>
  applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "g",
        x: 0,
        y: 0,
        width,
        height,
        layout: { mode: "grid", ...layoutProps },
        children,
      } as NodeInput,
    },
  ]).doc;

const box = (doc: Document, id: string) => {
  const b = layout(doc)[id]!;
  return { x: b.x, y: b.y, w: b.width, h: b.height };
};

describe("grid layout", () => {
  it("checks the grid fields", () => {
    const make = (node: Record<string, unknown>) => () =>
      applyOps(createDocument("t", "d"), [
        { op: "create", node: node as NodeInput },
      ]);
    expect(make({ type: "frame", id: "f", layout: { mode: "grid" } })).toThrow(
      'layout.mode "grid" needs layout.columns',
    );
    expect(
      make({
        type: "frame",
        id: "f",
        layout: { mode: "grid", columns: ["1px"] },
      }),
    ).toThrow("a grid track is a number (px)");
    expect(
      make({
        type: "frame",
        id: "f",
        layout: { mode: "grid", columns: ["0fr"] },
      }),
    ).toThrow("a grid track");
    expect(
      make({ type: "frame", id: "f", layout: { mode: "grid", columns: [] } }),
    ).toThrow("layout.columns");
    expect(make({ type: "rect", id: "r", gridColumn: { start: 0 } })).toThrow(
      "gridColumn.start",
    );
    expect(make({ type: "rect", id: "r", gridRow: { span: 1.5 } })).toThrow(
      "gridRow.span",
    );
    const ok = grid(
      { columns: ["1fr", 120, "hug", "0.5fr"], rows: ["hug"], columnGap: 4 },
      [rect("a", 10, 10, { gridColumn: { start: 2, span: 2 } })],
    );
    expect(ok.nodes.g).toMatchObject({
      layout: {
        mode: "grid",
        columns: ["1fr", 120, "hug", "0.5fr"],
        rows: ["hug"],
        columnGap: 4,
      },
    });
    expect(ok.nodes.a).toMatchObject({ gridColumn: { start: 2, span: 2 } });
  });

  it("lays out a bento board as Chromium does", () => {
    const doc = grid({ columns: ["1fr", "1fr", "1fr"], gap: 12, padding: 16 }, [
      rect("b1", "fill", 200, {
        gridColumn: { span: 2 },
        gridRow: { span: 2 },
      }),
      rect("b2", "fill", 90),
      rect("b3", "fill", 98),
      rect("b4", "fill", 120),
      rect("b5", "fill", "fill", { gridColumn: { span: 2 } }),
    ]);
    expect(box(doc, "g")).toEqual({ x: 0, y: 0, w: 600, h: 364 });
    expect(box(doc, "b1")).toEqual({ x: 16, y: 16, w: 374.6667, h: 200 });
    expect(box(doc, "b2")).toEqual({ x: 402.6667, y: 16, w: 181.3333, h: 90 });
    expect(box(doc, "b3")).toEqual({ x: 402.6667, y: 118, w: 181.3333, h: 98 });
    expect(box(doc, "b4")).toEqual({ x: 16, y: 228, w: 181.3333, h: 120 });
    expect(box(doc, "b5")).toEqual({
      x: 209.3333,
      y: 228,
      w: 374.6667,
      h: 120,
    });
  });

  it("gives the tracks, gaps and areas of a grid frame", () => {
    const doc = grid({ columns: ["1fr", "1fr", 160], rows: [120, 120], gap: 12, padding: 16 }, [
      rect("a", "fill", "fill", { gridColumn: { span: 2 }, gridRow: { span: 2 } }),
      rect("b", "fill", "fill"),
      rect("c", "fill", "fill"),
      rect("d", "fill", 40),
    ]);
    const geo = gridGeometry(doc, "g", { width: 600, height: box(doc, "g").h })!;
    expect(geo.columns).toEqual([
      { start: 16, size: 192, label: "1fr", explicit: true },
      { start: 220, size: 192, label: "1fr", explicit: true },
      { start: 424, size: 160, label: "160", explicit: true },
    ]);
    expect(geo.rows.map((r) => [r.start, r.size, r.label, r.explicit])).toEqual([
      [16, 120, "120", true],
      [148, 120, "120", true],
      [280, 40, "hug", false],
    ]);
    expect(geo.columnGap).toBe(12);
    expect(geo.areas.a).toEqual({ column: 1, row: 1, columnSpan: 2, rowSpan: 2 });
    expect(geo.areas.d).toEqual({ column: 1, row: 3, columnSpan: 1, rowSpan: 1 });
    expect(box(doc, "b").x).toBe(geo.columns[2]!.start);
    expect(gridGeometry(doc, "a", { width: 1, height: 1 })).toBeNull();
  });

  it("mixes px, fr and hug tracks, and a spanning item fills the empty hug track", () => {
    const fixed = grid({ columns: [240, "1fr", "2fr"], gap: 10 }, [
      rect("f1", "fill", 50),
      rect("f2", "fill", 60),
      rect("f3", "fill", 40),
    ]);
    expect(box(fixed, "f2")).toEqual({ x: 250, y: 0, w: 113.3333, h: 60 });
    expect(box(fixed, "f3")).toEqual({ x: 373.3333, y: 0, w: 226.6667, h: 40 });
    const hug = grid(
      { columns: ["hug", "hug", "hug"], gap: 10 },
      [
        rect("s1", 50, 20),
        rect("s2", 200, 20, { gridColumn: { start: 1, span: 2 } }),
        rect("s3", 30, 20, { gridColumn: { start: 3 } }),
      ],
      "hug",
    );
    expect(box(hug, "g")).toEqual({ x: 0, y: 0, w: 240, h: 50 });
    expect(box(hug, "s3")).toEqual({ x: 210, y: 30, w: 30, h: 20 });
  });

  it("places items row by row, skipping taken cells", () => {
    const doc = grid({ columns: ["1fr", "1fr", "1fr", "1fr"], gap: 6 }, [
      rect("p1", "fill", 40, { gridColumn: { start: 3 } }),
      rect("p2", "fill", 40),
      rect("p3", "fill", 40, { gridRow: { start: 2 } }),
      rect("p4", "fill", 40, {
        gridColumn: { start: 2, span: 2 },
        gridRow: { start: 3 },
      }),
      rect("p5", "fill", 40, { gridColumn: { span: 3 } }),
      rect("p6", "fill", 40),
      rect("p7", "fill", 40, { gridColumn: { start: 1 } }),
    ]);
    const at = (id: string) => ({ x: box(doc, id).x, y: box(doc, id).y });
    expect(at("p1")).toEqual({ x: 303, y: 0 });
    expect(at("p2")).toEqual({ x: 454.5, y: 0 });
    expect(at("p3")).toEqual({ x: 0, y: 46 });
    expect(at("p4")).toEqual({ x: 151.5, y: 92 });
    expect(at("p5")).toEqual({ x: 151.5, y: 46 });
    expect(at("p6")).toEqual({ x: 0, y: 92 });
    expect(at("p7")).toEqual({ x: 0, y: 138 });
  });

  it("aligns items in their cells and the grid in the frame", () => {
    const doc = grid(
      {
        columns: [100, 100],
        rows: [80, 80],
        gap: 10,
        align: "center",
        justify: "center",
      },
      [
        rect("a1", 40, 30),
        rect("a2", "fill", 20),
        rect("a3", 60, "fill"),
        rect("a4", 120, 100),
      ],
      400,
      300,
    );
    expect(box(doc, "a1")).toEqual({ x: 125, y: 25, w: 40, h: 30 });
    expect(box(doc, "a2")).toEqual({ x: 205, y: 30, w: 100, h: 20 });
    expect(box(doc, "a3")).toEqual({ x: 115, y: 90, w: 60, h: 80 });
    expect(box(doc, "a4")).toEqual({ x: 195, y: 80, w: 120, h: 100 });
  });

  it("sizes a fill grid inside a row and wraps text in its column", () => {
    const doc = applyOps(createDocument("t", "d"), [
      {
        op: "create",
        node: {
          type: "frame",
          id: "row",
          x: 0,
          y: 0,
          width: 500,
          height: "hug",
          layout: { mode: "row", gap: 10 },
          children: [
            rect("r0", 100, 60),
            {
              type: "frame",
              id: "inner",
              width: "fill",
              height: "hug",
              layout: { mode: "grid", columns: ["1fr", 50], gap: 8 },
              children: [
                {
                  type: "text",
                  id: "t",
                  text: "Wrapping words in a grid inside a row, long enough to need a second line",
                  width: "fill",
                  height: "hug",
                  fontSize: 14,
                },
                rect("r1", "fill", 50),
              ],
            },
          ],
        } as NodeInput,
      },
    ]).doc;
    expect(box(doc, "inner")).toMatchObject({ x: 110, w: 390 });
    expect(box(doc, "t").w).toBe(332);
    expect(box(doc, "t").h).toBeGreaterThan(19.6);
    expect(box(doc, "row").h).toBe(Math.max(60, box(doc, "inner").h));
  });

  it("writes CSS grid for the frame and its children", () => {
    const doc = grid(
      {
        columns: [240, "1fr", "hug"],
        rows: ["hug", 80],
        gap: 8,
        rowGap: 12,
        align: "center",
        justify: "between",
        padding: 4,
      },
      [
        rect("c1", "fill", "fill", {
          gridColumn: { start: 2, span: 2 },
          gridRow: { start: 1 },
        }),
        rect("c2", 40, "hug", { gridColumn: { span: 2 } }),
      ],
    );
    expect(nodeStyle(doc, doc.nodes.g!)).toMatchObject({
      display: "grid",
      gridTemplateColumns: "240px minmax(0, 1fr) auto",
      gridTemplateRows: "auto 80px",
      gap: "8px",
      rowGap: "12px",
      justifyItems: "center",
      alignItems: "center",
      justifyContent: "space-between",
      alignContent: "start",
    });
    const c1 = nodeStyle(doc, doc.nodes.c1!);
    expect(c1).toMatchObject({
      position: "relative",
      justifySelf: "stretch",
      alignSelf: "stretch",
      gridColumn: "2 / span 2",
      gridRow: "1",
    });
    expect(c1.width).toBeUndefined();
    expect(nodeStyle(doc, doc.nodes.c2!)).toMatchObject({
      width: "40px",
      height: "max-content",
      gridColumn: "span 2",
    });
    expect(renderHTML(doc).html).toContain("display:grid");
  });

  it("exports grid classes to Tailwind", () => {
    const doc = grid({ columns: [240, "1fr"], columnGap: 6 }, [
      rect("c1", "fill", 20, { gridColumn: { start: 1, span: 2 } }),
    ]);
    const out = exportTailwind(doc, "g");
    expect(out).toContain("grid-cols-[240px_minmax(0,_1fr)]");
    expect(out).toContain("gap-x-[6px]");
    expect(out).toContain("col-start-1 col-span-2");
    expect(out).toContain("justify-self-stretch");
  });

  it("ignores the grid fields of a child when the parent is not a grid", () => {
    const doc = applyOps(createDocument("t", "d"), [
      {
        op: "create",
        node: {
          type: "frame",
          id: "f",
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          layout: { mode: "row" },
          children: [rect("k", 50, 50, { gridColumn: { span: 2 } })],
        } as NodeInput,
      },
    ]).doc;
    expect(nodeStyle(doc, doc.nodes.k!).gridColumn).toBeUndefined();
    expect(box(doc, "k")).toEqual({ x: 0, y: 0, w: 50, h: 50 });
  });

  it("warns when a span reaches past the declared tracks", () => {
    const doc = grid({ columns: ["1fr", "1fr", "1fr"], rows: [40, 40] }, [
      rect("ok", "fill", "fill", {
        gridColumn: { start: 2, span: 2 },
        gridRow: { span: 2 },
      }),
      rect("wide", "fill", "fill", { gridColumn: { start: 3, span: 2 } }),
      rect("tall", "fill", "fill", {
        name: "Tall",
        gridRow: { start: 2, span: 2 },
      }),
      rect("free", 10, 10, {
        layoutPositioning: "absolute",
        gridColumn: { span: 9 },
      }),
    ]);
    const issues = lintDocument(doc).filter(
      (i) => i.rule === "grid-span-overflow",
    );
    expect(issues).toEqual([
      {
        rule: "grid-span-overflow",
        severity: "warning",
        nodeId: "wide",
        message:
          '"wide" reaches column 4 but "g" declares 3 columns; the grid adds "hug" columns past the last one',
      },
      {
        rule: "grid-span-overflow",
        severity: "warning",
        nodeId: "tall",
        message:
          '"Tall" reaches row 3 but "g" declares 2 rows; the grid adds "hug" rows past the last one',
      },
    ]);
  });
});
