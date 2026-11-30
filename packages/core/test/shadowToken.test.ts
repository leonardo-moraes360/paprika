import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  exportSVG,
  nodeStyle,
  parseShadowToken,
  renderHTML,
  tokenStylesheet,
  type Document,
  type Op,
} from "../src/index.js";

function docWith(ops: Op[]): Document {
  return applyOps(createDocument("t", "d"), ops).doc;
}

describe("shadow tokens", () => {
  it("reads a CSS shadow list with tokens inside", () => {
    expect(parseShadowToken("0 4px 12px #0003, inset 0 1px 0 $hi")).toEqual({
      shadows: [
        { x: 0, y: 4, blur: 12, spread: 0, color: "#0003" },
        { x: 0, y: 1, blur: 0, spread: 0, color: "$hi", inner: true },
      ],
    });
    expect(parseShadowToken("rgba(0, 0, 0, 0.2) -2 3 4 5")).toEqual({
      shadows: [
        { x: -2, y: 3, blur: 4, spread: 5, color: "rgba(0, 0, 0, 0.2)" },
      ],
    });
    expect(parseShadowToken("0 4px")).toEqual({
      error: 'a shadow needs a color in "0 4px"',
    });
    expect(parseShadowToken("0 4px 2em #000")).toMatchObject({
      error: expect.stringContaining('"2em"'),
    });
    expect(parseShadowToken("0 4px -1 #000")).toMatchObject({
      error: expect.stringContaining("blur"),
    });
  });

  it("tells a length token from a color token by its type or value", () => {
    const doc = docWith([
      { op: "set_tokens", tokens: { "e.y": 6 }, type: "length" },
      { op: "set_tokens", tokens: { ink: "#112233" }, type: "color" },
    ]);
    expect(parseShadowToken("0 $e.y 10 $ink", doc)).toEqual({
      shadows: [{ x: 0, y: "$e.y", blur: 10, spread: 0, color: "$ink" }],
    });
  });

  it("checks the value of a shadow token, also in a mode", () => {
    expect(() =>
      docWith([{ op: "set_tokens", tokens: { e1: 4 }, type: "shadow" }]),
    ).toThrow("type shadow expects a shadow");
    expect(() =>
      docWith([{ op: "set_tokens", tokens: { e1: "0 1px" }, type: "shadow" }]),
    ).toThrow("type shadow: a shadow needs a color");
    expect(() =>
      docWith([
        { op: "set_tokens", tokens: { e1: "0 1px 2px #0002" }, type: "shadow" },
        { op: "set_tokens", mode: "dark", tokens: { e1: "nope" } },
      ]),
    ).toThrow("type shadow");
  });

  const elevated = (): Document =>
    docWith([
      { op: "set_tokens", tokens: { ink: "#10182880" }, type: "color" },
      {
        op: "set_tokens",
        tokens: { "elev.2": "0 4px 12px $ink, 0 1px 2px #0000001a" },
        type: "shadow",
      },
      {
        op: "set_tokens",
        mode: "dark",
        tokens: { "elev.2": "0 6px 16px #000000cc" },
      },
      {
        op: "create",
        node: {
          type: "frame",
          id: "f",
          x: 0,
          y: 0,
          width: 200,
          height: 120,
          fill: "#ffffff",
          children: [],
        },
      },
      {
        op: "create",
        parentId: "f",
        node: {
          type: "rect",
          id: "card",
          x: 20,
          y: 20,
          width: 100,
          height: 60,
          fill: "#ffffff",
          shadow: "$elev.2",
        },
      },
    ]);

  it("draws a node whose shadow is a token, and follows the mode", () => {
    const doc = elevated();
    expect(nodeStyle(doc, doc.nodes.card!).boxShadow).toBe(
      "0px 4px 12px 0px #10182880, 0px 1px 2px 0px #0000001a",
    );
    const dark = applyOps(doc, [
      { op: "update", id: "f", props: { mode: "dark" } },
    ]).doc;
    expect(nodeStyle(dark, dark.nodes.card!).boxShadow).toBe(
      "0px 6px 16px 0px #000000cc",
    );
  });

  it("exports the token as one CSS variable and the node uses it", () => {
    const doc = elevated();
    const css = tokenStylesheet(doc);
    expect(css).toContain(
      "--elev\\.2:0px 4px 12px 0px var(--ink), 0px 1px 2px 0px #0000001a",
    );
    expect(css).toContain(
      '[data-paprika-mode="dark"]{--elev\\.2:0px 6px 16px 0px #000000cc}',
    );
    expect(nodeStyle(doc, doc.nodes.card!, { vars: true }).boxShadow).toBe(
      "var(--elev\\.2)",
    );
    expect(renderHTML(doc, { cssVariables: true }).html).toContain(
      "box-shadow:var(--elev\\.2)",
    );
  });

  it("draws the shadow in the SVG export", () => {
    const svg = exportSVG(elevated(), { rootId: "f" }).svg;
    expect(svg).toContain('id="bso-card"');
    expect(svg).toContain('fill="#10182880"');
  });

  it("refuses a node shadow that points at a token of another type", () => {
    expect(() =>
      docWith([
        { op: "set_tokens", tokens: { ink: "#112233" }, type: "color" },
        {
          op: "create",
          node: {
            type: "rect",
            id: "r",
            width: 10,
            height: 10,
            shadow: "$ink",
          },
        },
      ]),
    ).toThrow('node "r" shadow: token "$ink" has type color, expected shadow');
    expect(() =>
      docWith([
        { op: "set_tokens", tokens: { odd: "big" } },
        {
          op: "create",
          node: {
            type: "rect",
            id: "r",
            width: 10,
            height: 10,
            shadow: "$odd",
          },
        },
      ]),
    ).toThrow('node "r" shadow: token "$odd"');
  });

  it("detaches a shadow token into plain values", () => {
    const doc = applyOps(elevated(), [
      { op: "detach_tokens", ids: ["card"], fields: ["shadow"] },
    ]).doc;
    expect(doc.nodes.card).toMatchObject({
      shadow: [
        { x: 0, y: 4, blur: 12, spread: 0, color: "#10182880" },
        { x: 0, y: 1, blur: 2, spread: 0, color: "#0000001a" },
      ],
    });
  });
});
