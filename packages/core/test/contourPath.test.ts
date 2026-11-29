import { describe, expect, it } from "vitest";
import { applyOps, contourPathFromPath, createDocument, exportSVG, nodeStyle, wasmFallbackRule, type Document, type PathNode } from "../src/index.js";

const STAR = "M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z";

const star = (extra: Record<string, unknown> = {}): Document =>
  applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "f",
        width: 200,
        height: 100,
        fill: "#ffcc00",
        radius: 8,
        contour: "path",
        contourPath: { d: STAR, viewBox: [0, 0, 100, 100] },
        children: [{ type: "text", id: "t", text: "hi", x: 80, y: 40 }],
        ...extra,
      } as never,
    },
  ]).doc;

const decode = (url: string | number | undefined) => decodeURIComponent(String(url).replace(/^url\("data:image\/svg\+xml,/, "").replace(/"\)$/, ""));

describe("frame with a path contour", () => {
  it("paints the path stretched over the box and clips the content with it", () => {
    const doc = star();
    const css = nodeStyle(doc, doc.nodes.f!);
    expect(css.background).toBeUndefined();
    expect(css.borderRadius).toBeUndefined();
    expect(css.backgroundSize).toBe("100% 100%");
    expect(decode(css.backgroundImage)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${STAR}" fill="#ffcc00" fill-rule="nonzero"/></svg>`,
    );
    expect(decode(css.maskImage)).toContain(`<path d="${STAR}" fill="#000" fill-rule="nonzero"/>`);
    expect(css.maskSize).toBe("100% 100%");
    expect(css.overflow).toBe("hidden");
  });

  it("strokes inside the path at the stroke width whatever the scale, and skips the mask without clip", () => {
    const doc = star({ stroke: { color: "#111111", width: 3 }, clip: false });
    const css = nodeStyle(doc, doc.nodes.f!);
    const svg = decode(css.backgroundImage);
    expect(svg).toContain('<clipPath id="c">');
    expect(svg).toContain('stroke="#111111" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" clip-path="url(#c)"');
    expect(css.border).toBeUndefined();
    expect(css.maskImage).toBeUndefined();
  });

  it("keeps a center stroke inside the clip mask", () => {
    const doc = star({ stroke: { color: "#111111", width: 4, position: "center", style: "dashed" } });
    const css = nodeStyle(doc, doc.nodes.f!);
    expect(decode(css.backgroundImage)).toContain('stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="12 10" vector-effect="non-scaling-stroke"/>');
    expect(decode(css.maskImage)).toContain('stroke="#000" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"');
  });

  it("SVG export draws the path scaled to the frame and clips the children with it", () => {
    const doc = star();
    const { svg } = exportSVG(doc, { rootId: "f" });
    expect(svg).toContain(`<clipPath id="clip-f"><path d="${STAR}" clip-rule="nonzero" transform="matrix(2 0 0 1 0 0)"/></clipPath>`);
    expect(svg).toContain(`<svg width="200" height="100" viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible"><path d="${STAR}" fill="#ffcc00"`);
    expect(svg).not.toMatch(/<rect[^>]*fill="#ffcc00"/);
  });

  it("falls back to the DOM in the WASM layer, with its clipped content", () => {
    const doc = star();
    expect(wasmFallbackRule(doc, doc.nodes.f!)?.id).toBe("path-contour-frame");
    expect(wasmFallbackRule(doc, doc.nodes.t!)?.id).toBeDefined();
  });

  it("refuses an incomplete or unsupported path contour", () => {
    expect(() => star({ contourPath: undefined })).toThrow(/contour "path" but no contourPath/);
    expect(() => star({ contourPath: { d: STAR } })).toThrow(/viewBox/);
    expect(() => star({ contourPath: { d: "M0 0 Q", viewBox: [0, 0, 10, 10] } })).toThrow(/invalid d/);
    expect(() => star({ shadow: { x: 0, y: 2, blur: 4, color: "#0004" } })).toThrow(/shadow is not supported/);
    expect(() => star({ gradient: { type: "conic", stops: [{ color: "#fff", offset: 0 }, { color: "#000", offset: 1 }] } })).toThrow(/conic/);
  });

  it("keeps the stored contourPath when the contour goes back to rect or ellipse, and paints only the chosen contour", () => {
    const rect = star({ contour: "rect" });
    expect(rect.nodes.f).toMatchObject({ contour: "rect", contourPath: { d: STAR } });
    const css = nodeStyle(rect, rect.nodes.f!);
    expect(css.backgroundImage).toBeUndefined();
    expect(css.maskImage).toBeUndefined();
    expect(css.borderRadius).toBe("8px");
    const oval = applyOps(rect, [{ op: "update", id: "f", props: { contour: "ellipse" } }]).doc;
    expect(nodeStyle(oval, oval.nodes.f!).borderRadius).toBe("50%");
    const back = applyOps(oval, [{ op: "update", id: "f", props: { contour: "path" } }]).doc;
    expect(back.nodes.f).toEqual(star().nodes.f);
  });
});

describe("contourPathFromPath", () => {
  const path = (extra: Partial<PathNode> = {}) => ({ id: "p", type: "path", d: STAR, width: 50, height: 50, fillRule: "evenodd", strokeCap: "butt", strokeJoin: "miter", ...extra }) as PathNode;

  it("takes the d, the rules and the path box as the viewBox", () => {
    expect(contourPathFromPath(path())).toEqual({ d: STAR, viewBox: [0, 0, 50, 50], fillRule: "evenodd", strokeCap: "butt", strokeJoin: "miter" });
    expect(contourPathFromPath(path({ viewBox: [0, 0, 100, 100] })).viewBox).toEqual([0, 0, 100, 100]);
  });

  it("widens the viewBox to the frame proportions, so the path keeps its look centred", () => {
    expect(contourPathFromPath(path({ viewBox: [0, 0, 100, 100] }), { width: 200, height: 100 }).viewBox).toEqual([-50, 0, 200, 100]);
    expect(contourPathFromPath(path(), { width: "hug", height: 100 }).viewBox).toEqual([0, 0, 50, 50]);
  });

  it("refuses a path without a size or a viewBox", () => {
    expect(() => contourPathFromPath(path({ width: "hug" as never }))).toThrow(/width and height in px/);
  });
});
