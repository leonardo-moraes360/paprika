/**
 * Synthetic scenes for the DOM × GPU parity run: one board per feature the canvas paints, so a divergence points at one
 * feature. Every scene has a root frame `board`; the nodes are written in the document format the server imports
 * (`paprika import`), with only the fields the scene needs (the import fills the defaults).
 */

type Raw = Record<string, unknown> & { id: string; type: string };

export interface Scene {
  name: string;
  /** What the scene checks, for the report. */
  covers: string;
  doc: Record<string, unknown>;
}

function scene(name: string, covers: string, board: Partial<Raw>, nodes: Raw[]): Scene {
  const all: Record<string, Raw & { parentId: string | null; name: string }> = {};
  const root = { id: "board", name: "Board", type: "frame", parentId: null, x: 0, y: 0, width: 560, height: 360, fill: "#f4f1ea", clip: true, children: [] as string[], ...board };
  all.board = root as never;
  for (const n of nodes) {
    const parentId = (n.parentId as string | undefined) ?? "board";
    const node = { name: n.id, ...n, parentId } as Raw & { parentId: string; name: string };
    if (node.type === "frame" && !("children" in node)) (node as Record<string, unknown>).children = [];
    all[n.id] = node;
    (all[parentId] as unknown as { children: string[] }).children.push(n.id);
  }
  return { name, covers, doc: { format: "paprika/1", id: `gpu-${name}`, name: `GPU parity · ${name}`, tokens: {}, rootIds: ["board"], nodes: all } };
}

/** A 2×2 checker PNG (red, green, blue, white), as a data URL: tiny and exact, so scaling shows the filter. */
const CHECKER =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="40" height="40" fill="#e63946"/><rect x="40" width="40" height="40" fill="#2a9d8f"/><rect y="40" width="40" height="40" fill="#1d4e89"/><rect x="40" y="40" width="40" height="40" fill="#ffffff"/></svg>',
  ).toString("base64");

export const scenes: Scene[] = [
  scene("shapes", "solid rect, ellipse and path fills, nested frames", {}, [
    { id: "r1", type: "rect", x: 24, y: 24, width: 140, height: 90, fill: "#e63946" },
    { id: "e1", type: "ellipse", x: 190, y: 24, width: 120, height: 90, fill: "#2a9d8f" },
    { id: "e2", type: "ellipse", x: 340, y: 24, width: 90, height: 90, fill: "#264653" },
    { id: "p1", type: "path", x: 450, y: 24, width: 90, height: 90, fill: "#f4a261", d: "M45 0 L90 90 L0 90 Z" },
    { id: "f1", type: "frame", x: 24, y: 140, width: 240, height: 190, fill: "#1d3557", children: [] },
    { id: "f1a", type: "rect", parentId: "f1", x: 16, y: 16, width: 100, height: 70, fill: "#a8dadc" },
    { id: "f1b", type: "ellipse", parentId: "f1", x: 120, y: 90, width: 100, height: 80, fill: "#f1faee" },
    { id: "p2", type: "path", x: 290, y: 140, width: 250, height: 190, fill: "#6d597a", fillRule: "evenodd", d: "M0 0 H250 V190 H0 Z M60 45 H190 V145 H60 Z" },
  ]),
  scene("strokes", "inside solid strokes 1/2/6 px, center and dashed strokes (DOM fallback), path stroke", {}, [
    { id: "s1", type: "rect", x: 24, y: 24, width: 120, height: 80, fill: "#ffffff", stroke: { color: "#1d3557", width: 1 } },
    { id: "s2", type: "rect", x: 164, y: 24, width: 120, height: 80, fill: "#ffffff", stroke: { color: "#1d3557", width: 2 } },
    { id: "s3", type: "rect", x: 304, y: 24, width: 120, height: 80, fill: "#ffffff", stroke: { color: "#e63946", width: 6 } },
    { id: "s4", type: "ellipse", x: 444, y: 24, width: 90, height: 80, fill: "#ffffff", stroke: { color: "#2a9d8f", width: 4 } },
    { id: "s5", type: "rect", x: 24, y: 130, width: 120, height: 80, fill: "#ffffff", stroke: { color: "#264653", width: 4, style: "dashed" } },
    { id: "s6", type: "rect", x: 164, y: 130, width: 120, height: 80, fill: "#ffffff", stroke: { color: "#264653", width: 4, position: "center" } },
    { id: "s7", type: "path", x: 304, y: 130, width: 230, height: 80, stroke: { color: "#6d597a", width: 3 }, d: "M0 70 C60 -20 120 120 230 10" },
    { id: "s8", type: "frame", x: 24, y: 236, width: 510, height: 100, fill: "#e9c46a", stroke: { color: "#9b2226", width: 3 }, radius: 12, children: [] },
    { id: "s8a", type: "rect", parentId: "s8", x: 20, y: 20, width: 140, height: 60, fill: "#ffffff", stroke: { color: "#000000", width: 1 } },
  ]),
  scene("corners", "uniform radius, pill, per-corner radii (DOM fallback) and a rounded frame that clips", {}, [
    { id: "c1", type: "rect", x: 24, y: 24, width: 140, height: 90, fill: "#457b9d", radius: 8 },
    { id: "c2", type: "rect", x: 190, y: 24, width: 160, height: 60, fill: "#e76f51", radius: 30 },
    { id: "c3", type: "rect", x: 376, y: 24, width: 160, height: 90, fill: "#2a9d8f", radius: [0, 24, 8, 40] },
    { id: "c4", type: "frame", x: 24, y: 140, width: 240, height: 190, fill: "#1d3557", radius: 28, clip: true, children: [] },
    { id: "c4a", type: "rect", parentId: "c4", x: -20, y: -20, width: 120, height: 120, fill: "#f4a261" },
    { id: "c4b", type: "ellipse", parentId: "c4", x: 150, y: 110, width: 140, height: 140, fill: "#e9c46a" },
    { id: "c5", type: "rect", x: 300, y: 150, width: 100, height: 100, fill: "#6d597a", radius: 50 },
    { id: "c6", type: "rect", x: 420, y: 150, width: 110, height: 170, fill: "#ffffff", radius: 16, stroke: { color: "#264653", width: 2 } },
  ]),
  scene("shadows", "one outer shadow (WASM), spread, several shadows and inner shadow (DOM fallback)", { fill: "#ffffff" }, [
    { id: "h1", type: "rect", x: 40, y: 40, width: 130, height: 90, fill: "#ffffff", radius: 10, shadow: { x: 0, y: 6, blur: 18, spread: 0, color: "#00000040" } },
    { id: "h2", type: "rect", x: 210, y: 40, width: 130, height: 90, fill: "#e9f5f2", radius: 0, shadow: { x: 8, y: 8, blur: 0, spread: 2, color: "#264653" } },
    { id: "h3", type: "ellipse", x: 380, y: 40, width: 120, height: 90, fill: "#fefae0", shadow: { x: 0, y: 10, blur: 24, spread: -4, color: "#1d355766" } },
    {
      id: "h4",
      type: "rect",
      x: 40,
      y: 190,
      width: 200,
      height: 120,
      fill: "#ffffff",
      radius: 14,
      shadow: [
        { x: 0, y: 1, blur: 2, spread: 0, color: "#0000001f" },
        { x: 0, y: 12, blur: 28, spread: 0, color: "#00000029" },
      ],
    },
    { id: "h5", type: "rect", x: 290, y: 190, width: 210, height: 120, fill: "#f1faee", radius: 14, shadow: { x: 0, y: 4, blur: 12, spread: 0, color: "#00000055", inner: true } },
  ]),
  scene("gradients", "linear, radial and conic gradients (DOM) over and under WASM shapes", {}, [
    { id: "g1", type: "rect", x: 24, y: 24, width: 250, height: 140, radius: 12, fill: "#000000", gradient: { type: "linear", angle: 90, stops: [{ color: "#e63946", offset: 0 }, { color: "#1d3557", offset: 1 }] } },
    { id: "g2", type: "ellipse", x: 300, y: 24, width: 140, height: 140, fill: "#000000", gradient: { type: "radial", stops: [{ color: "#ffffff", offset: 0 }, { color: "#2a9d8f", offset: 1 }] } },
    { id: "g3", type: "rect", x: 460, y: 24, width: 80, height: 140, fill: "#000000", gradient: { type: "conic", stops: [{ color: "#f4a261", offset: 0 }, { color: "#6d597a", offset: 1 }] } },
    { id: "g4", type: "rect", x: 80, y: 120, width: 140, height: 90, fill: "#f1faee" },
    { id: "g5", type: "frame", x: 24, y: 230, width: 516, height: 110, fill: "#000000", gradient: { type: "linear", angle: 180, stops: [{ color: "#a8dadc", offset: 0 }, { color: "#457b9d", offset: 1 }] }, children: [] },
    { id: "g5a", type: "rect", parentId: "g5", x: 24, y: 20, width: 200, height: 70, fill: "#e9c46a", radius: 10 },
  ]),
  scene("opacity", "node opacity, nested opacity, alpha in fill and stroke colours", { fill: "#ffffff" }, [
    { id: "o0", type: "rect", x: 0, y: 160, width: 560, height: 40, fill: "#1d3557" },
    { id: "o1", type: "rect", x: 24, y: 24, width: 140, height: 280, fill: "#e63946", opacity: 0.5 },
    { id: "o2", type: "rect", x: 190, y: 24, width: 140, height: 280, fill: "#2a9d8f80" },
    { id: "o3", type: "frame", x: 356, y: 24, width: 180, height: 280, fill: "#f4a261", opacity: 0.6, children: [] },
    { id: "o3a", type: "ellipse", parentId: "o3", x: 20, y: 40, width: 140, height: 140, fill: "#264653", opacity: 0.5 },
    { id: "o4", type: "rect", x: 60, y: 300, width: 440, height: 40, fill: "#ffffff00", stroke: { color: "#6d597a99", width: 6 } },
  ]),
  scene("rotation", "rotated rect and ellipse (WASM), rotated frame with children (DOM fallback)", {}, [
    { id: "t1", type: "rect", x: 60, y: 60, width: 140, height: 80, fill: "#457b9d", radius: 8, rotation: 20 },
    { id: "t2", type: "ellipse", x: 260, y: 50, width: 120, height: 70, fill: "#e76f51", rotation: -35 },
    { id: "t3", type: "rect", x: 420, y: 40, width: 90, height: 90, fill: "#2a9d8f", stroke: { color: "#1d3557", width: 3 }, rotation: 45 },
    { id: "t4", type: "frame", x: 120, y: 190, width: 220, height: 130, fill: "#1d3557", rotation: 12, clip: true, children: [] },
    { id: "t4a", type: "rect", parentId: "t4", x: 16, y: 16, width: 90, height: 60, fill: "#e9c46a" },
  ]),
  scene("text", "text over WASM shapes and shapes over text (paint order), weights and sizes", {}, [
    { id: "x0", type: "rect", x: 24, y: 24, width: 512, height: 110, fill: "#1d3557", radius: 12 },
    { id: "x1", type: "text", x: 44, y: 44, width: 470, text: "Paprika renders this line in the DOM", color: "#f1faee", fontSize: 28, fontWeight: 700 },
    { id: "x2", type: "text", x: 44, y: 90, width: 470, text: "Body text at 15 px, regular weight, over a WASM rect.", color: "#a8dadc", fontSize: 15 },
    { id: "x3", type: "text", x: 24, y: 160, width: 300, text: "Covered text: the rect after it in paint order must hide its middle.", color: "#264653", fontSize: 20, fontWeight: 500 },
    { id: "x4", type: "rect", x: 120, y: 170, width: 90, height: 60, fill: "#e63946" },
    { id: "x5", type: "frame", x: 360, y: 160, width: 176, height: 176, fill: "#f4a261", radius: 88, layout: { mode: "column", align: "center", justify: "center" }, children: [] },
    { id: "x5a", type: "text", parentId: "x5", text: "Centred", color: "#1d3557", fontSize: 22, fontWeight: 600 },
  ]),
  scene("images", "image fit cover, contain and fill, with radius, between WASM shapes", {}, [
    { id: "i0", type: "rect", x: 10, y: 10, width: 540, height: 160, fill: "#264653" },
    { id: "i1", type: "image", x: 24, y: 24, width: 160, height: 120, src: CHECKER, fit: "cover", alt: "checker" },
    { id: "i2", type: "image", x: 200, y: 24, width: 160, height: 120, src: CHECKER, fit: "contain", alt: "checker", radius: 16 },
    { id: "i3", type: "image", x: 376, y: 24, width: 160, height: 120, src: CHECKER, fit: "fill", alt: "checker" },
    { id: "i4", type: "rect", x: 80, y: 100, width: 120, height: 80, fill: "#e9c46a", radius: 8 },
    { id: "i5", type: "image", x: 24, y: 200, width: 512, height: 130, src: CHECKER, fit: "cover", alt: "checker", radius: 20 },
  ]),
  scene("connectors", "diagram shapes and connectors (DOM) beside WASM shapes", {}, [
    { id: "n0", type: "rect", x: 0, y: 0, width: 560, height: 360, fill: "#fdfcf8" },
    { id: "n1", type: "shape", x: 40, y: 40, width: 150, height: 70, shape: "rect", text: "Agent", fill: "#a8dadc", stroke: { color: "#1d3557", width: 2 } },
    { id: "n2", type: "shape", x: 360, y: 40, width: 150, height: 70, shape: "ellipse", text: "MCP", fill: "#f4a261", stroke: { color: "#1d3557", width: 2 } },
    { id: "n3", type: "shape", x: 200, y: 220, width: 160, height: 100, shape: "diamond", text: "Canvas", fill: "#e9c46a", stroke: { color: "#1d3557", width: 2 } },
    { id: "k1", type: "connector", from: { nodeId: "n1" }, to: { nodeId: "n2" }, route: "straight" },
    { id: "k2", type: "connector", from: { nodeId: "n2" }, to: { nodeId: "n3" }, route: "elbow", radius: 12 },
    { id: "k3", type: "connector", from: { nodeId: "n1" }, to: { nodeId: "n3" }, route: "curve", dashed: true },
  ]),
];
