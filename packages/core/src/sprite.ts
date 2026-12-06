import { parseColor } from "./lint.js";
import { SPRITE_MAX_LAYER_DATA, SPRITE_MAX_LAYERS, type Document, type Node, type SpriteCel, type SpriteLayerNode, type SpriteNode } from "./schema.js";
import { rigLayerTransforms, rotSpriteSampleReady, scale3xCel, transformedCelBounds } from "./spriteRig.js";
import { modeOf, resolveValue } from "./style.js";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

export function base64Encode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += B64[a >> 2]! + B64[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)]! : "=";
    out += i + 2 < bytes.length ? B64[c & 63]! : "=";
  }
  return out;
}

export function base64Decode(s: string): Uint8Array | undefined {
  if (s.length % 4 !== 0) return undefined;
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const v: number[] = [];
    for (let k = 0; k < 4; k++) {
      const ch = s[i + k]!;
      if (ch === "=" && i + 4 === s.length && k >= 4 - pad) v.push(0);
      else {
        const n = B64_INDEX.get(ch);
        if (n === undefined) return undefined;
        v.push(n);
      }
    }
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function bytesPerPixel(sprite: SpriteNode): number {
  return sprite.colorMode === "indexed" ? 1 : 4;
}

function samePixel(px: Uint8Array, a: number, b: number, bpp: number): boolean {
  for (let k = 0; k < bpp; k++) if (px[a * bpp + k] !== px[b * bpp + k]) return false;
  return true;
}

export function rleEncode(px: Uint8Array, bpp: number): Uint8Array {
  const n = px.length / bpp;
  const out: number[] = [];
  let i = 0;
  while (i < n) {
    let run = 1;
    while (i + run < n && run < 129 && samePixel(px, i, i + run, bpp)) run++;
    if (run >= 2) {
      out.push(run + 126);
      for (let k = 0; k < bpp; k++) out.push(px[i * bpp + k]!);
      i += run;
      continue;
    }
    const start = i;
    while (i < n && i - start < 128) {
      if (i + 1 < n && samePixel(px, i, i + 1, bpp)) break;
      i++;
    }
    out.push(i - start - 1);
    for (let k = start * bpp; k < i * bpp; k++) out.push(px[k]!);
  }
  return Uint8Array.from(out);
}

export function rleDecode(data: Uint8Array, bpp: number, pixels: number): Uint8Array | string {
  const out = new Uint8Array(pixels * bpp);
  let o = 0;
  let i = 0;
  while (i < data.length) {
    const h = data[i++]!;
    const count = h < 128 ? h + 1 : h - 126;
    const literal = h < 128;
    const need = literal ? count * bpp : bpp;
    if (i + need > data.length) return "data ends inside a run";
    if (o + count * bpp > out.length) return `data holds more than ${pixels} pixels`;
    if (literal) {
      out.set(data.subarray(i, i + need), o);
      o += need;
    } else {
      for (let c = 0; c < count; c++) {
        out.set(data.subarray(i, i + bpp), o);
        o += bpp;
      }
    }
    i += need;
  }
  if (o !== out.length) return `data holds ${o / bpp} pixels; it needs ${pixels}`;
  return out;
}

export function encodeCel(px: Uint8Array, bpp: number): string {
  return base64Encode(rleEncode(px, bpp));
}

export function decodeCel(cel: SpriteCel, bpp: number): Uint8Array | string {
  if (cel.data === undefined || cel.w === undefined || cel.h === undefined) return "the cel has no pixels";
  const raw = base64Decode(cel.data);
  if (!raw) return "data is not base64";
  return rleDecode(raw, bpp, cel.w * cel.h);
}

export function spriteOf(doc: Document, layer: SpriteLayerNode): SpriteNode | undefined {
  const p = layer.parentId ? doc.nodes[layer.parentId] : undefined;
  return p?.type === "sprite" ? p : undefined;
}

function celLabel(layer: SpriteLayerNode, key: string): string {
  return `cel ${key} of "${layer.id}"`;
}

function layerShapeError(sprite: SpriteNode, layer: SpriteLayerNode): string | null {
  let size = 0;
  for (const [key, cel] of Object.entries(layer.cels)) {
    if (Number(key) >= sprite.frames.length) return `${celLabel(layer, key)} is past the last frame (the sprite has ${sprite.frames.length} frame(s))`;
    if (cel.link !== undefined) {
      const target = layer.cels[String(cel.link)];
      if (!target || target.link !== undefined) return `${celLabel(layer, key)} links to frame ${cel.link}, which has no pixels in this layer`;
      continue;
    }
    size += cel.data!.length;
    if (cel.x! + cel.w! > 1024 || cel.y! + cel.h! > 1024) return `${celLabel(layer, key)} reaches past 1024 pixels`;
  }
  if (size > SPRITE_MAX_LAYER_DATA) return `sprite layer "${layer.id}" holds ${size} characters of cel data; the cap is ${SPRITE_MAX_LAYER_DATA}`;
  return null;
}

function layerPixelError(sprite: SpriteNode, layer: SpriteLayerNode): string | null {
  const bpp = bytesPerPixel(sprite);
  for (const [key, cel] of Object.entries(layer.cels)) {
    if (cel.link !== undefined) continue;
    const px = decodeCel(cel, bpp);
    if (typeof px === "string") return `${celLabel(layer, key)}: ${px}`;
  }
  return null;
}

function componentHost(doc: Document, n: Node): string | undefined {
  for (let id = n.parentId, depth = 0; id && depth < 1000; depth++) {
    const p: Node | undefined = doc.nodes[id];
    if (!p) return undefined;
    if (p.type === "frame" && (p.component || p.instanceOf !== undefined)) return p.id;
    id = p.parentId;
  }
  return undefined;
}

function spritesUnder(doc: Document, id: string, out: Set<string>) {
  const n = doc.nodes[id];
  if (!n) return;
  if (n.type === "sprite") out.add(id);
  else if (n.type === "frame" || n.type === "group" || n.type === "page") for (const c of n.children) spritesUnder(doc, c, out);
}

export function spriteError(doc: Document, touched: Iterable<string>): string | null {
  const sprites = new Set<string>();
  const layers = new Set<string>();
  for (const id of touched) {
    const n = Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
    if (n?.type === "frame" && (n.component || n.instanceOf !== undefined)) spritesUnder(doc, id, sprites);
    if (n?.type === "sprite") sprites.add(id);
    if (n?.type === "sprite_layer") {
      layers.add(id);
      if (n.parentId) sprites.add(n.parentId);
    }
  }
  for (const id of sprites) {
    const sprite = doc.nodes[id];
    if (sprite?.type !== "sprite") continue;
    if (sprite.children.length > SPRITE_MAX_LAYERS) return `sprite "${id}" has ${sprite.children.length} layers; the limit is ${SPRITE_MAX_LAYERS}`;
    const host = componentHost(doc, sprite);
    if (host) return `sprite "${id}" cannot be inside a component or an instance yet ("${host}")`;
    const boneIds = sprite.rig ? new Set(sprite.rig.bones.map((b) => b.id)) : null;
    for (const lid of sprite.children) {
      const layer = doc.nodes[lid];
      if (layer?.type !== "sprite_layer") return `sprite "${id}" only takes sprite_layer children (got ${layer?.type ?? "nothing"} "${lid}")`;
      if (layer.boneId !== undefined && (!boneIds || !boneIds.has(layer.boneId))) {
        return `sprite layer "${lid}" references unknown bone "${layer.boneId}"`;
      }
      const shape = layerShapeError(sprite, layer);
      if (shape) return shape;
      if (layers.has(lid)) {
        const pixels = layerPixelError(sprite, layer);
        if (pixels) return pixels;
      }
    }
  }
  return null;
}

export function spriteHasPixels(doc: Document, sprite: SpriteNode): boolean {
  return sprite.children.some((id) => {
    const l = doc.nodes[id];
    return l?.type === "sprite_layer" && Object.keys(l.cels).length > 0;
  });
}

type RGBA8 = [number, number, number, number];

const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));

export function paletteRGBA(doc: Document, sprite: SpriteNode): (RGBA8 | null)[] {
  const mode = modeOf(doc, sprite);
  return sprite.palette.map((entry) => {
    const value = entry.color.startsWith("$") ? String(resolveValue(doc, entry.color, mode)) : entry.color;
    const c = parseColor(value);
    return c ? [byte(c.r), byte(c.g), byte(c.b), byte(c.a * 255)] : null;
  });
}

const div255 = (x: number) => Math.floor((x + 127) / 255);

export interface SpriteRaster {
  width: number;
  height: number;
  data: Uint8Array;
}

export function celFor(layer: SpriteLayerNode, frame: number): SpriteCel | undefined {
  const cel = layer.cels[String(frame)];
  if (cel?.link !== undefined) return layer.cels[String(cel.link)];
  return cel;
}

export function spriteRasterInputs(doc: Document, spriteId: string): readonly unknown[] {
  const s = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (s?.type !== "sprite") return [s];
  return [s.gridWidth, s.gridHeight, s.colorMode, s.transparentIndex, JSON.stringify(paletteRGBA(doc, s)), s.frames.length, s.rig, s.children.join("\u0000"), ...s.children.map((c) => doc.nodes[c])];
}

export const sameInputs = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function spriteRaster(doc: Document, spriteId: string, frame = 0): SpriteRaster {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);
  if (!Number.isInteger(frame) || frame < 0 || frame >= sprite.frames.length)
    throw new Error(`frame ${frame} does not exist; sprite "${spriteId}" has ${sprite.frames.length} frame(s)`);
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const out = new Uint8Array(W * H * 4);
  const bpp = bytesPerPixel(sprite);
  const palette = sprite.colorMode === "indexed" ? paletteRGBA(doc, sprite) : [];
  const transforms = sprite.rig && sprite.rig.bones.length > 0 ? rigLayerTransforms(sprite.rig, frame) : null;
  const useRotSprite = sprite.rig?.rotationFilter === "rotsprite";
  const src: RGBA8 = [0, 0, 0, 0];
  const blendAt = (x: number, y: number, px: Uint8Array, p: number, op: number) => {
    if (bpp === 1) {
      const v = px[p]!;
      if (v === sprite.transparentIndex) return;
      const c = palette[v];
      if (!c) return;
      src[0] = c[0];
      src[1] = c[1];
      src[2] = c[2];
      src[3] = c[3];
    } else {
      src[0] = px[p]!;
      src[1] = px[p + 1]!;
      src[2] = px[p + 2]!;
      src[3] = px[p + 3]!;
    }
    const a = div255(src[3] * op);
    if (a === 0) return;
    const d = (y * W + x) * 4;
    const t = div255(out[d + 3]! * (255 - a));
    const oa = a + t;
    for (let k = 0; k < 3; k++) out[d + k] = Math.floor((src[k]! * a + out[d + k]! * t + (oa >> 1)) / oa);
    out[d + 3] = oa;
  };
  for (const lid of sprite.children) {
    const layer = doc.nodes[lid];
    if (layer?.type !== "sprite_layer" || !layer.visible || layer.reference) continue;
    const cel = celFor(layer, frame);
    if (!cel || cel.data === undefined) continue;
    const px = decodeCel(cel, bpp);
    if (typeof px === "string") continue;
    const op = byte(layer.opacity * 255);
    const t = layer.boneId && transforms ? transforms.get(layer.boneId) : undefined;
    if (t && !t.identity) {
      const bounds = transformedCelBounds(cel.x!, cel.y!, cel.w!, cel.h!, t, W, H);
      if (!bounds) continue;
      const cx0 = cel.x!;
      const cy0 = cel.y!;
      const cw = cel.w!;
      const ch = cel.h!;
      if (useRotSprite && rotSpriteSampleReady(t)) {
        const up = scale3xCel(sprite, px, cw, ch, bpp);
        const uw = cw * 3;
        const uh = ch * 3;
        for (let y = bounds.minY; y <= bounds.maxY; y++) {
          const dy = y + 0.5 - t.py;
          const dySin = dy * t.sin;
          const dyCos = dy * t.cos;
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            const dx = x + 0.5 - t.px;
            const fx = t.rx + dx * t.cos + dySin;
            const fy = t.ry - dx * t.sin + dyCos;
            const ux = Math.floor((fx - cx0) * 3 + 1e-9);
            const uy = Math.floor((fy - cy0) * 3 + 1e-9);
            if (ux < 0 || uy < 0 || ux >= uw || uy >= uh) continue;
            blendAt(x, y, up, (uy * uw + ux) * bpp, op);
          }
        }
        continue;
      }
      for (let y = bounds.minY; y <= bounds.maxY; y++) {
        const dy = y + 0.5 - t.py;
        const dySin = dy * t.sin;
        const dyCos = dy * t.cos;
        for (let x = bounds.minX; x <= bounds.maxX; x++) {
          const dx = x + 0.5 - t.px;
          const sx = Math.floor(t.rx + dx * t.cos + dySin + 1e-9);
          const sy = Math.floor(t.ry - dx * t.sin + dyCos + 1e-9);
          if (sx < cx0 || sy < cy0 || sx >= cx0 + cw || sy >= cy0 + ch) continue;
          blendAt(x, y, px, ((sy - cy0) * cw + (sx - cx0)) * bpp, op);
        }
      }
      continue;
    }
    for (let cy = 0; cy < cel.h!; cy++) {
      const y = cel.y! + cy;
      if (y >= H) break;
      for (let cx = 0; cx < cel.w!; cx++) {
        const x = cel.x! + cx;
        if (x >= W) break;
        blendAt(x, y, px, (cy * cel.w! + cx) * bpp, op);
      }
    }
  }
  return { width: W, height: H, data: out };
}

export interface FrameComposer {
  width: number;
  height: number;
  data: Uint8Array;
  pixel(x: number, y: number, layerId: string, value: ArrayLike<number> | null, out: Uint8Array | Uint8ClampedArray): void;
}

export function frameComposer(doc: Document, spriteId: string, frame: number, raster?: SpriteRaster): FrameComposer {
  const base = raster ?? spriteRaster(doc, spriteId, frame);
  const sprite = doc.nodes[spriteId] as SpriteNode;
  const W = sprite.gridWidth;
  const H = sprite.gridHeight;
  const bpp = bytesPerPixel(sprite);
  const palette = sprite.colorMode === "indexed" ? paletteRGBA(doc, sprite) : [];
  const transforms = sprite.rig && sprite.rig.bones.length > 0 ? rigLayerTransforms(sprite.rig, frame) : null;
  const useRotSprite = sprite.rig?.rotationFilter === "rotsprite";
  const layers: { id: string; op: number; px: Uint8Array | null; has: Uint8Array | null }[] = [];
  for (const lid of sprite.children) {
    const layer = doc.nodes[lid];
    if (layer?.type !== "sprite_layer" || !layer.visible || layer.reference) continue;
    const entry = { id: lid, op: byte(layer.opacity * 255), px: null as Uint8Array | null, has: null as Uint8Array | null };
    layers.push(entry);
    const cel = celFor(layer, frame);
    if (!cel || cel.data === undefined) continue;
    const px = decodeCel(cel, bpp);
    if (typeof px === "string") continue;
    entry.px = new Uint8Array(W * H * bpp);
    entry.has = new Uint8Array(W * H);
    const t = layer.boneId && transforms ? transforms.get(layer.boneId) : undefined;
    if (t && !t.identity) {
      const bounds = transformedCelBounds(cel.x!, cel.y!, cel.w!, cel.h!, t, W, H);
      if (!bounds) continue;
      const cx0 = cel.x!;
      const cy0 = cel.y!;
      const cw = cel.w!;
      const ch = cel.h!;
      if (useRotSprite && rotSpriteSampleReady(t)) {
        const up = scale3xCel(sprite, px, cw, ch, bpp);
        const uw = cw * 3;
        const uh = ch * 3;
        for (let y = bounds.minY; y <= bounds.maxY; y++) {
          const dy = y + 0.5 - t.py;
          const dySin = dy * t.sin;
          const dyCos = dy * t.cos;
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            const dx = x + 0.5 - t.px;
            const fx = t.rx + dx * t.cos + dySin;
            const fy = t.ry - dx * t.sin + dyCos;
            const ux = Math.floor((fx - cx0) * 3 + 1e-9);
            const uy = Math.floor((fy - cy0) * 3 + 1e-9);
            if (ux < 0 || uy < 0 || ux >= uw || uy >= uh) continue;
            const sp = (uy * uw + ux) * bpp;
            const di = y * W + x;
            entry.px.set(up.subarray(sp, sp + bpp), di * bpp);
            entry.has[di] = 1;
          }
        }
        continue;
      }
      for (let y = bounds.minY; y <= bounds.maxY; y++) {
        const dy = y + 0.5 - t.py;
        const dySin = dy * t.sin;
        const dyCos = dy * t.cos;
        for (let x = bounds.minX; x <= bounds.maxX; x++) {
          const dx = x + 0.5 - t.px;
          const sx = Math.floor(t.rx + dx * t.cos + dySin + 1e-9);
          const sy = Math.floor(t.ry - dx * t.sin + dyCos + 1e-9);
          if (sx < cx0 || sy < cy0 || sx >= cx0 + cw || sy >= cy0 + ch) continue;
          const sp = ((sy - cy0) * cw + (sx - cx0)) * bpp;
          const di = y * W + x;
          entry.px.set(px.subarray(sp, sp + bpp), di * bpp);
          entry.has[di] = 1;
        }
      }
      continue;
    }
    for (let cy = 0; cy < cel.h!; cy++) {
      const y = cel.y! + cy;
      if (y >= H) break;
      const w = Math.min(cel.w!, W - cel.x!);
      if (w <= 0) break;
      entry.px.set(px.subarray(cy * cel.w! * bpp, (cy * cel.w! + w) * bpp), (y * W + cel.x!) * bpp);
      entry.has.fill(1, y * W + cel.x!, y * W + cel.x! + w);
    }
  }
  const src: RGBA8 = [0, 0, 0, 0];
  return {
    width: W,
    height: H,
    data: base.data,
    pixel(x, y, layerId, value, out) {
      const d = (y * W + x) * 4;
      out[d] = out[d + 1] = out[d + 2] = out[d + 3] = 0;
      const i = y * W + x;
      for (const layer of layers) {
        let v: ArrayLike<number>;
        let p = 0;
        if (layer.id === layerId && value) v = value;
        else if (layer.px && layer.has![i]) {
          v = layer.px;
          p = i * bpp;
        } else continue;
        if (bpp === 1) {
          const k = v[p]!;
          if (k === sprite.transparentIndex) continue;
          const c = palette[k];
          if (!c) continue;
          src[0] = c[0];
          src[1] = c[1];
          src[2] = c[2];
          src[3] = c[3];
        } else {
          src[0] = v[p]!;
          src[1] = v[p + 1]!;
          src[2] = v[p + 2]!;
          src[3] = v[p + 3]!;
        }
        const a = div255(src[3] * layer.op);
        if (a === 0) continue;
        const t = div255(out[d + 3]! * (255 - a));
        const oa = a + t;
        for (let k = 0; k < 3; k++) out[d + k] = Math.floor((src[k]! * a + out[d + k]! * t + (oa >> 1)) / oa);
        out[d + 3] = oa;
      }
    },
  };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function encodePNG(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const row = width * 4 + 1;
  const raw = row * height;
  const blocks = Math.max(1, Math.ceil(raw / 65535));
  const idat = 2 + raw + blocks * 5 + 4;
  const out = new Uint8Array(8 + 25 + 12 + idat + 12);
  const view = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let p = 8;
  const chunk = (type: string, length: number, fill: () => void) => {
    view.setUint32(p, length);
    for (let i = 0; i < 4; i++) out[p + 4 + i] = type.charCodeAt(i);
    const start = p + 4;
    p += 8;
    fill();
    view.setUint32(p, crc32(out, start, p));
    p += 4;
  };
  chunk("IHDR", 13, () => {
    view.setUint32(p, width);
    view.setUint32(p + 4, height);
    out.set([8, 6, 0, 0, 0], p + 8);
    p += 13;
  });
  chunk("IDAT", idat, () => {
    out[p++] = 0x78;
    out[p++] = 0x01;
    let a = 1;
    let b = 0;
    let left = raw;
    let i = 0;
    for (let k = 0; k < blocks; k++) {
      const len = Math.min(65535, left);
      left -= len;
      out[p] = left === 0 ? 1 : 0;
      view.setUint16(p + 1, len, true);
      view.setUint16(p + 3, len ^ 0xffff, true);
      p += 5;
      for (let j = 0; j < len; j++, i++) {
        const x = i % row;
        const y = (i - x) / row;
        const v = x === 0 ? 0 : rgba[y * width * 4 + x - 1]!;
        out[p++] = v;
        a = (a + v) % 65521;
        b = (b + a) % 65521;
      }
    }
    view.setUint32(p, ((b << 16) | a) >>> 0);
    p += 4;
  });
  chunk("IEND", 0, () => {});
  return out;
}

export function spritePNG(doc: Document, spriteId: string, frame = 0): Uint8Array {
  const r = spriteRaster(doc, spriteId, frame);
  return encodePNG(r.width, r.height, r.data);
}

export function spriteDataURL(doc: Document, spriteId: string, frame = 0): string {
  return `data:image/png;base64,${base64Encode(spritePNG(doc, spriteId, frame))}`;
}

export function spriteFrameDoc(doc: Document, frame: number): Document {
  if (frame <= 0) return doc;
  let nodes: Document["nodes"] | undefined;
  for (const n of Object.values(doc.nodes)) {
    if (n.type !== "sprite") continue;
    const f = Math.min(frame, n.frames.length - 1);
    if (f <= 0) continue;
    nodes ??= { ...doc.nodes };
    if (n.rig) {
      const pose = n.rig.poses[String(f)];
      nodes[n.id] = { ...n, rig: { ...n.rig, poses: pose ? { "0": pose } : {} } };
    }
    for (const lid of n.children) {
      const layer = doc.nodes[lid];
      if (layer?.type !== "sprite_layer") continue;
      const cel = celFor(layer, f);
      nodes[lid] = { ...layer, cels: cel ? { "0": cel } : {} };
    }
  }
  return nodes ? { ...doc, nodes } : doc;
}
