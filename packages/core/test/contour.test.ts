import { describe, expect, it } from "vitest";
import { applyOps, createDocument, exportSVG, nodeStyle, type Document } from "../src/index.js";

const oval = (extra: Record<string, unknown> = {}): Document =>
  applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: { type: "frame", id: "f", width: 120, height: 60, fill: "#ffcc00", radius: 8, contour: "ellipse", children: [{ type: "text", id: "t", text: "hi" }], ...extra } as never,
    },
  ]).doc;

describe("frame contour", () => {
  it("an ellipse contour paints and clips an oval and ignores radius", () => {
    const doc = oval();
    const css = nodeStyle(doc, doc.nodes.f!);
    expect(css.borderRadius).toBe("50%");
    expect(css.overflow).toBe("hidden");
  });

  it("a rect contour or no contour keeps the radius", () => {
    for (const contour of ["rect", undefined]) {
      const doc = oval({ contour });
      expect(nodeStyle(doc, doc.nodes.f!).borderRadius).toBe("8px");
    }
  });

  it("SVG export draws and clips the frame as an ellipse", () => {
    const doc = oval({ stroke: { color: "#000", width: 2 } });
    const { svg } = exportSVG(doc, { rootId: "f" });
    expect(svg).toContain('<clipPath id="clip-f"><ellipse cx="60" cy="30" rx="60" ry="30"/></clipPath>');
    expect(svg).toContain('<ellipse cx="60" cy="30" rx="59" ry="29" fill="#ffcc00" stroke="#000" stroke-width="2"');
    expect(svg).not.toMatch(/<rect[^>]*fill="#ffcc00"/);
  });

  it("refuses an unknown contour and a contour outside a frame", () => {
    expect(() => oval({ contour: "diamond" })).toThrow(/contour/);
    expect(() => applyOps(createDocument("t", "d"), [{ op: "create", node: { type: "rect", id: "r", contour: "ellipse" } as never }])).toThrow(/contour/);
  });
});
