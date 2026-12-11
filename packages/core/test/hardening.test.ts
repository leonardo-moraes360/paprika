import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  exportSvelte,
  importSVG,
  MAX_NESTING,
  parseDocument,
  renderFrameworkHTML,
  renderHTML,
  renderTailwindHTML,
  safeHref,
  shapeAttrs,
  type Document,
} from "../src/index.js";

describe("wave 1 hardening", () => {
  it("rejects C0 control characters in safeHref and TextRun href", () => {
    expect(safeHref("\x01javascript:alert(1)")).toBe(false);
    expect(safeHref("\x00javascript:alert(1)")).toBe(false);
    expect(safeHref("\x1fjavascript:alert(1)")).toBe(false);
    expect(safeHref("https://example.com/\x07x")).toBe(false);
    expect(safeHref("https://example.com/ok")).toBe(true);
    expect(safeHref("/local/path")).toBe(true);

    expect(() =>
      applyOps(createDocument(), [
        { op: "create", node: { type: "frame", id: "f", width: 10, height: 10, href: "\x01javascript:alert(1)" } },
      ]),
    ).toThrow(/href/);

    expect(() =>
      applyOps(createDocument(), [
        {
          op: "create",
          node: {
            type: "text",
            id: "t",
            text: "click",
            runs: [{ start: 0, end: 5, href: "https://example.com/\x01x" }],
          },
        },
      ]),
    ).toThrow(/href/);
  });

  it("rejects malicious color tokens and neutralizes style breakouts in legacy docs", () => {
    for (const bad of [
      "#fff}</style><script>alert(1)</script>",
      "#fff;background-image:url(https://evil.example/x)",
      "url(https://evil.example/a.png)",
      "image-set('https://evil.example/a.png' 1x)",
    ]) {
      expect(() =>
        applyOps(createDocument(), [
          { op: "set_tokens", tokens: { evil: bad } },
          { op: "create", node: { type: "rect", id: "r", width: 20, height: 20, fill: "$evil" } },
        ]),
      ).toThrow(/expected a color/);
    }

    // Even if a crafted document bypasses applyOps directly, exporters never allow </style> breakout.
    const doc: Document = applyOps(createDocument(), [
      { op: "set_tokens", tokens: { accent: "#ff0000" } },
      { op: "create", node: { type: "frame", id: "card", width: 100, height: 100, fill: "$accent" } },
      {
        op: "create",
        node: {
          type: "shape",
          id: "sh",
          shape: "diamond",
          width: 40,
          height: 40,
          gradient: {
            type: "conic",
            angle: 0,
            cx: 0.5,
            cy: 0.5,
            radius: 0.5,
            stops: [
              { color: "$accent", offset: 0 },
              { color: "#000000", offset: 1 },
            ],
          },
        },
      },
    ]).doc;
    doc.tokens.accent = "#fff}</style><script>alert(1)</script>";

    for (const out of [
      renderHTML(doc, { rootId: "card" }).html,
      renderHTML(doc, { rootId: "card", cssVariables: true }).html,
      renderFrameworkHTML(doc, { rootId: "card" }).html,
      exportSvelte(doc, "card").source,
      renderTailwindHTML(doc, { rootId: "card", cssVariables: true }).html,
    ]) {
      expect(out.toLowerCase()).not.toContain("<script>alert(1)</script>");
    }

    const sh = doc.nodes.sh!;
    if (sh.type !== "shape") throw new Error("expected shape");
    const attrs = shapeAttrs(doc, sh);
    expect(attrs.svgInner).not.toContain("<script>");
    expect(attrs.svgInner).not.toContain(";</style>");
  });

  it("blocks SVG <use> exponential expansion bombs", () => {
    const defs: string[] = ['<g id="g0"><rect width="1" height="1" fill="#000"/></g>'];
    for (let i = 1; i <= 20; i++) {
      defs.push(`<g id="g${i}"><use href="#g${i - 1}"/><use href="#g${i - 1}"/></g>`);
    }
    const bomb = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs>${defs.join("")}</defs><use href="#g20"/></svg>`;
    expect(() => importSVG(bomb)).toThrow(/limit exceeded/);
  });

  it("rejects documents exceeding MAX_NESTING in parseDocument", () => {
    const nodes: Record<string, unknown> = {};
    for (let i = 1; i <= MAX_NESTING + 1; i++) {
      nodes[`n${i}`] = {
        id: `n${i}`,
        type: "frame",
        name: "",
        parentId: i === 1 ? null : `n${i - 1}`,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        radius: 0,
        children: i <= MAX_NESTING ? [`n${i + 1}`] : [],
      };
    }
    expect(() =>
      parseDocument({
        format: "paprika/1",
        id: "deep",
        name: "Deep",
        tokens: {},
        rootIds: ["n1"],
        nodes,
      }),
    ).toThrow(/nested 65 levels deep/);
  });
});
