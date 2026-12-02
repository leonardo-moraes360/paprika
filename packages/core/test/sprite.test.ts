import { describe, expect, it } from "vitest";
import {
  applyOps,
  base64Decode,
  base64Encode,
  createDocument,
  decodeCel,
  duplicateOps,
  encodeCel,
  parseDocument,
  rleDecode,
  rleEncode,
  spriteRaster,
  type Document,
} from "../src/index.js";

const idx = (...v: number[]) => Uint8Array.from(v);
const cel = (x: number, y: number, w: number, h: number, px: Uint8Array, bpp = 1) => ({ x, y, w, h, data: encodeCel(px, bpp) });

function sprite(extra: Record<string, unknown> = {}, layers: Record<string, unknown>[] = []): Document {
  return applyOps(createDocument("t", "d"), [
    {
      op: "create",
      node: {
        type: "sprite",
        id: "s",
        gridWidth: 4,
        gridHeight: 2,
        width: 64,
        height: 32,
        palette: [{ color: "#00000000" }, { color: "#ff0000" }, { color: "#00ff0080" }, { color: "$brand" }],
        frames: [{ duration: 100 }, { duration: 50 }],
        ...extra,
        children: layers,
      },
    },
    { op: "set_tokens", tokens: { brand: "#0000ff" } },
  ]).doc;
}

const pixel = (doc: Document, frame: number, x: number, y: number) => {
  const r = spriteRaster(doc, "s", frame);
  return [...r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4)];
};

describe("cel codec", () => {
  it("round-trips base64 of every length", () => {
    for (let n = 0; n < 7; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97) & 255);
      expect([...base64Decode(base64Encode(bytes))!]).toEqual([...bytes]);
    }
    expect(base64Encode(idx(255, 254, 253, 1))).toBe("//79AQ==");
    expect(base64Decode("ab$=")).toBeUndefined();
    expect(base64Decode("abc")).toBeUndefined();
  });

  it("packs runs of up to 129 pixels and literals of up to 128", () => {
    const run = new Uint8Array(130).fill(7);
    expect([...rleEncode(run, 1)]).toEqual([255, 7, 0, 7]);
    const lit = Uint8Array.from({ length: 129 }, (_, i) => i);
    const packed = rleEncode(lit, 1);
    expect(packed[0]).toBe(127);
    expect(packed[129]).toBe(0);
    expect([...(rleDecode(packed, 1, 129) as Uint8Array)]).toEqual([...lit]);
    const rgba = Uint8Array.from([1, 2, 3, 4, 1, 2, 3, 4, 9, 9, 9, 9]);
    expect([...(rleDecode(rleEncode(rgba, 4), 4, 3) as Uint8Array)]).toEqual([...rgba]);
  });

  it("reports a short, long or cut stream", () => {
    expect(rleDecode(idx(130, 1), 1, 5)).toBe("data holds 4 pixels; it needs 5");
    expect(rleDecode(idx(130, 1), 1, 3)).toBe("data holds more than 3 pixels");
    expect(rleDecode(idx(3, 1), 1, 4)).toBe("data ends inside a run");
    expect(decodeCel({ x: 0, y: 0, w: 1, h: 1, data: "@@@@" }, 1)).toBe("data is not base64");
  });
});

describe("sprite nodes", () => {
  const base = () =>
    sprite({}, [
      { type: "sprite_layer", id: "l0", name: "base", cels: { "0": cel(0, 0, 4, 2, idx(0, 1, 1, 1, 2, 0, 0, 3)), "1": { link: 0 } } },
      { type: "sprite_layer", id: "l1", opacity: 0.5, cels: { "0": cel(0, 0, 1, 1, idx(3)) } },
    ]);

  it("composes visible layers bottom to top through the palette", () => {
    const doc = base();
    expect(pixel(doc, 0, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(doc, 0, 0, 1)).toEqual([0, 255, 0, 128]);
    expect(pixel(doc, 0, 3, 1)).toEqual([0, 0, 255, 255]);
    expect(pixel(doc, 0, 0, 0)).toEqual([0, 0, 255, 128]);
    expect(pixel(doc, 1, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(doc, 1, 3, 1)).toEqual([0, 0, 255, 255]);
  });

  it("blends a half-transparent layer over an opaque one", () => {
    const doc = applyOps(base(), [{ op: "update", id: "l1", props: { cels: { "0": cel(1, 0, 1, 1, idx(3)) } } }]).doc;
    expect(pixel(doc, 0, 1, 0)).toEqual([127, 0, 128, 255]);
  });

  it("leaves out hidden and reference layers, and a theme mode swaps token colors", () => {
    let doc = applyOps(base(), [{ op: "update", id: "l0", props: { reference: true } }]).doc;
    expect(pixel(doc, 0, 1, 0)).toEqual([0, 0, 0, 0]);
    doc = applyOps(base(), [{ op: "update", id: "l0", props: { visible: false } }]).doc;
    expect(pixel(doc, 0, 3, 1)).toEqual([0, 0, 0, 0]);
    doc = applyOps(base(), [
      { op: "set_tokens", mode: "night", tokens: { brand: "#112233" } },
      { op: "update", id: "s", props: { gridWidth: 4 } },
    ]).doc;
    doc = applyOps(doc, [{ op: "create", node: { type: "frame", id: "f", mode: "night" } }, { op: "move", id: "s", parentId: "f" }]).doc;
    expect(pixel(doc, 0, 3, 1)).toEqual([17, 34, 51, 255]);
  });

  it("reads rgba cels and clips them to the grid", () => {
    const doc = sprite({ colorMode: "rgba", gridWidth: 1, gridHeight: 1 }, [
      { type: "sprite_layer", id: "l0", cels: { "0": cel(0, 0, 2, 1, idx(10, 20, 30, 255, 1, 2, 3, 4), 4) } },
    ]);
    const r = spriteRaster(doc, "s", 0);
    expect([r.width, r.height, ...r.data]).toEqual([1, 1, 10, 20, 30, 255]);
    expect(() => spriteRaster(doc, "s", 2)).toThrow('frame 2 does not exist; sprite "s" has 2 frame(s)');
    expect(() => spriteRaster(doc, "l0")).toThrow('"l0" is not a sprite');
  });

  it("keeps layers inside their sprite", () => {
    const doc = base();
    expect(() => applyOps(doc, [{ op: "create", parentId: "s", node: { type: "rect", id: "x" } }])).toThrow("a sprite only takes sprite_layer children (got rect)");
    expect(() => applyOps(doc, [{ op: "create", node: { type: "sprite_layer", id: "x" } }])).toThrow("a sprite_layer can only be a child of a sprite");
    expect(() => applyOps(doc, [{ op: "move", id: "l0", parentId: null }])).toThrow("a sprite_layer can only be a child of a sprite");
    const other = applyOps(doc, [{ op: "create", node: { type: "sprite", id: "s2" } }]).doc;
    expect(() => applyOps(other, [{ op: "move", id: "l0", parentId: "s2" }])).toThrow('a sprite_layer cannot leave its sprite "s"');
    expect(applyOps(doc, [{ op: "move", id: "l0", parentId: "s", index: 1 }]).doc.nodes.s).toMatchObject({ children: ["l1", "l0"] });
  });

  it("checks cels against frames, links and the color mode", () => {
    const doc = base();
    const layer = (cels: unknown) => [{ op: "create" as const, parentId: "s", node: { type: "sprite_layer" as const, id: "x", cels } }];
    expect(() => applyOps(doc, layer({ "5": cel(0, 0, 1, 1, idx(1)) }))).toThrow('cel 5 of "x" is past the last frame (the sprite has 2 frame(s))');
    expect(() => applyOps(doc, layer({ "0": cel(0, 0, 2, 1, idx(1)) }))).toThrow('cel 0 of "x": data holds 1 pixels; it needs 2');
    expect(() => applyOps(doc, layer({ "0": { link: 1 } }))).toThrow('cel 0 of "x" links to frame 1, which has no pixels in this layer');
    expect(() => applyOps(doc, layer({ "0": { x: 0, link: 1 } }))).toThrow("a cel is {x, y, w, h, data} or {link: frame}");
    expect(() => applyOps(doc, layer({ "01": { link: 1 } }))).toThrow("cels.01: Invalid key in record");
    expect(() => applyOps(doc, [{ op: "update", id: "s", props: { colorMode: "rgba" } }])).toThrow('sprite "s" has pixels; colorMode can change only while its layers are empty');
    expect(() => applyOps(doc, [{ op: "update", id: "s", props: { frames: [{ duration: 1 }] } }])).toThrow('cel 1 of "l0" is past the last frame (the sprite has 1 frame(s))');
    expect(() => applyOps(doc, [{ op: "update", id: "s", props: { tags: [{ name: "walk", from: 1, to: 2 }] } }])).toThrow('tag "walk" ends at frame 2; the sprite has 2 frame(s)');
    expect(() => applyOps(doc, [{ op: "update", id: "s", props: { tags: [{ name: "walk", from: 1, to: 0 }] } }])).toThrow('tag "walk" starts after it ends (from 1, to 0)');
    const empty = sprite();
    expect(applyOps(empty, [{ op: "update", id: "s", props: { colorMode: "rgba" } }]).doc.nodes.s).toMatchObject({ colorMode: "rgba" });
  });

  it("caps the layers of a sprite", () => {
    const layers = Array.from({ length: 65 }, (_, i) => ({ type: "sprite_layer", id: `l${i}` }));
    expect(() => sprite({}, layers)).toThrow('sprite "s" has 65 layers; the limit is 64');
  });

  it("undoes a delete and duplicates a sprite or a layer with its cels", () => {
    const doc = base();
    const del = applyOps(doc, [{ op: "delete", id: "s" }]);
    expect(Object.keys(del.doc.nodes)).toEqual([]);
    expect(applyOps(del.doc, del.inverse).doc.nodes).toEqual(doc.nodes);
    const copy = applyOps(doc, duplicateOps(doc, ["s"]).ops).doc;
    const twin = Object.values(copy.nodes).find((n) => n.type === "sprite" && n.id !== "s")!;
    expect(twin.type === "sprite" && twin.children.map((c) => copy.nodes[c]?.type)).toEqual(["sprite_layer", "sprite_layer"]);
    const layer = applyOps(doc, duplicateOps(doc, ["l0"]).ops).doc;
    const kids = layer.nodes.s?.type === "sprite" ? layer.nodes.s.children : [];
    expect(kids).toHaveLength(3);
    expect(kids[0]).toBe("l0");
    expect(layer.nodes[kids[1]!]).toMatchObject({ type: "sprite_layer", cels: doc.nodes.l0?.type === "sprite_layer" ? doc.nodes.l0.cels : {} });
  });

  it("stays out of components and instances for now", () => {
    const doc = base();
    expect(() => applyOps(doc, [{ op: "create", node: { type: "frame", id: "f", component: true } }, { op: "move", id: "s", parentId: "f" }])).toThrow(
      'sprite "s" cannot be inside a component or an instance yet ("f")',
    );
    const framed = applyOps(doc, [{ op: "create", node: { type: "frame", id: "f" } }, { op: "move", id: "s", parentId: "f" }]).doc;
    expect(() => applyOps(framed, [{ op: "update", id: "f", props: { component: true } }])).toThrow('sprite "s" cannot be inside a component');
  });

  it("refuses a document with a loose layer", () => {
    const doc = structuredClone(base()) as unknown as { rootIds: string[]; nodes: Record<string, { parentId: string | null }> };
    doc.rootIds.push("l1");
    doc.nodes.l1!.parentId = null;
    const s = doc.nodes.s as unknown as { children: string[] };
    s.children = ["l0"];
    expect(() => parseDocument(doc)).toThrow('inconsistent document: a sprite_layer can only be a child of a sprite ("l1")');
  });
});
