import { describe, expect, it } from "vitest";
import {
  applyOps,
  createDocument,
  exportSVG,
  type Document,
} from "../src/index.js";

function board(): Document {
  return applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: {
        type: "frame",
        id: "tile",
        x: 0,
        y: 0,
        width: 300,
        height: 200,
        fill: "#2563eb",
        clip: true,
      },
    },
    {
      op: "create",
      parentId: "tile",
      node: {
        type: "ellipse",
        id: "blob",
        x: 150,
        y: -40,
        width: 160,
        height: 160,
        fill: "#22d3ee",
      },
    },
    {
      op: "create",
      parentId: "tile",
      node: {
        type: "rect",
        id: "card",
        x: 40,
        y: 30,
        width: 200,
        height: 120,
        radius: 16,
        fill: "rgba(255,255,255,0.2)",
        stroke: { color: "#ffffff", width: 2 },
        shadow: [
          { x: 0, y: 8, blur: 32, spread: 4, color: "rgba(0,0,0,0.2)" },
          { x: 3, y: 3, blur: 6, spread: 2, color: "#a3b1c6", inner: true },
        ],
        filter: { saturate: 1.2, brightness: 1.1 },
        backdropFilter: { blur: 18, saturate: 1.6 },
      },
    },
  ]).doc;
}

describe("SVG export of box effects", () => {
  const { svg, warnings } = exportSVG(board(), { rootId: "tile" });
  const card = svg.slice(svg.indexOf('data-paprika-id="card"'));

  it("draws an outer shadow grown by its spread and clipped outside the box", () => {
    expect(card).toContain(
      '<clipPath id="bso-card"><path d="M-78 -78 V198 H278 V-78 Z M16 0',
    );
    expect(card).toContain('<path d="M16 -4 L184 -4 A20 20 0 0 1 204 16');
    expect(card).toMatch(
      /fill="rgba\(0,0,0,0.2\)" transform="translate\(0 8\)" filter="url\(#bs-card-0\)"/,
    );
    expect(card).toContain('<feGaussianBlur stdDeviation="16"/>');
  });

  it("draws an inner shadow as a hole shrunk by its spread, clipped to the padding box", () => {
    expect(card).toContain(
      '<clipPath id="bsi-card"><path d="M16 2 L184 2 A14 14 0 0 1 198 16',
    );
    expect(card).toMatch(
      /<g clip-path="url\(#bsi-card\)"><path d="M-\d+ -\d+ V\d+ H\d+ V-\d+ Z M16 4 L184 4 A12 12 0 0 1 196 16/,
    );
    expect(card).toContain(
      'fill-rule="evenodd" fill="#a3b1c6" transform="translate(3 3)"',
    );
  });

  it("wraps the node in its filter and keeps the shadow and spread warnings away", () => {
    expect(card).toContain('<filter id="fx-card"');
    expect(card).toContain(
      '<feColorMatrix type="saturate" values="1.2"/><feComponentTransfer><feFuncR type="linear" slope="1.1"/>',
    );
    expect(card).toMatch(/<\/defs><g filter="url\(#fx-card\)">/);
    expect(warnings.join(" ")).not.toMatch(/inner shadow|spread/);
  });

  it("paints a blurred copy of what lies behind the node, clipped to it", () => {
    const backdrop = card.slice(card.indexOf('<g clip-path="url(#bdc-card)">'));
    expect(backdrop).toContain(
      '<g filter="url(#bd-card)"><g transform="translate(-40 -30)">',
    );
    expect(backdrop).toContain('fill="#2563eb"');
    expect(backdrop).toContain('fill="#22d3ee"');
    expect(backdrop.slice(0, backdrop.indexOf("</g></g>"))).not.toContain(
      "data-paprika-id",
    );
    expect(card).toContain(
      '<feGaussianBlur stdDeviation="18"/><feColorMatrix type="saturate" values="1.6"/>',
    );
  });
});
