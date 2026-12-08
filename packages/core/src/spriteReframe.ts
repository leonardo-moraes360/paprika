import { round4 } from "./num.js";
import {
  SPRITE_MAX_GRID,
  type Document,
  type Node,
  type SpriteCel,
  type SpriteLayerNode,
  type SpriteNode,
} from "./schema.js";
import { bytesPerPixel, decodeCel, encodeCel } from "./sprite.js";

export type SpriteReframeAnchor =
  | "center"
  | "top"
  | "bottom"
  | "left"
  | "right"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type SpriteReframeFill =
  | { kind: "transparent" }
  | { kind: "edge-extend"; layerId?: string }
  | { kind: "color"; value: number[]; layerId?: string };

export interface ReframeSpriteOptions {
  scale?: number;
  square?: boolean;
  gridWidth?: number;
  gridHeight?: number;
  anchor?: SpriteReframeAnchor;
  fill?: SpriteReframeFill;
  allowCrop?: boolean;
}

export interface ReframeSpritePlan {
  ops: Record<string, unknown>[];
  oldWidth: number;
  oldHeight: number;
  newWidth: number;
  newHeight: number;
  offsetX: number;
  offsetY: number;
  shiftedLayers: string[];
  shiftedRootBones: string[];
  croppedPixels: number;
}

const ANCHORS = new Set<string>([
  "center",
  "top",
  "bottom",
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]);

function isOpaqueRaw(sprite: SpriteNode, px: Uint8Array, offset: number, bpp: number): boolean {
  if (bpp === 1) return px[offset] !== sprite.transparentIndex;
  return px[offset + 3]! > 0;
}

function transparentBytes(sprite: SpriteNode, bpp: number): Uint8Array {
  return bpp === 1 ? Uint8Array.of(sprite.transparentIndex ?? 0) : new Uint8Array(4);
}

function resolveAnchorOffsets(
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  anchor: SpriteReframeAnchor,
): { offsetX: number; offsetY: number } {
  const dx = newW - oldW;
  const dy = newH - oldH;
  let offsetX: number;
  if (anchor === "left" || anchor === "top-left" || anchor === "bottom-left") offsetX = 0;
  else if (anchor === "right" || anchor === "top-right" || anchor === "bottom-right") offsetX = dx;
  else offsetX = Math.floor(dx / 2);

  let offsetY: number;
  if (anchor === "top" || anchor === "top-left" || anchor === "top-right") offsetY = 0;
  else if (anchor === "bottom" || anchor === "bottom-left" || anchor === "bottom-right") offsetY = dy;
  else offsetY = Math.floor(dy / 2);

  return { offsetX, offsetY };
}

function trimGrid(
  sprite: SpriteNode,
  buf: Uint8Array,
  w: number,
  h: number,
  bpp: number,
): { x: number; y: number; w: number; h: number; data: string } | null {
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * bpp;
      if (!isOpaqueRaw(sprite, buf, o, bpp)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;
  const outPx = new Uint8Array(outW * outH * bpp);
  for (let ry = 0; ry < outH; ry++) {
    const srcOff = ((minY + ry) * w + minX) * bpp;
    outPx.set(buf.subarray(srcOff, srcOff + outW * bpp), ry * outW * bpp);
  }
  return { x: minX, y: minY, w: outW, h: outH, data: encodeCel(outPx, bpp) };
}

function makeFullGrid(
  sprite: SpriteNode,
  cel: SpriteCel | undefined,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  offsetX: number,
  offsetY: number,
  bpp: number,
  fill: SpriteReframeFill,
): { x: number; y: number; w: number; h: number; data: string } | null {
  const blank = transparentBytes(sprite, bpp);
  const dst = new Uint8Array(newW * newH * bpp);
  if (bpp === 1 && blank[0] !== 0) dst.fill(blank[0]!);

  let oldGrid: Uint8Array | null = null;
  if (cel && cel.data !== undefined && cel.x !== undefined && cel.y !== undefined && cel.w !== undefined && cel.h !== undefined) {
    const srcPx = decodeCel(cel, bpp);
    if (typeof srcPx === "string") throw new Error(srcPx);
    if (fill.kind === "edge-extend") {
      oldGrid = new Uint8Array(oldW * oldH * bpp);
      if (bpp === 1 && blank[0] !== 0) oldGrid.fill(blank[0]!);
      for (let sy = 0; sy < cel.h; sy++) {
        const oy = cel.y + sy;
        if (oy < 0 || oy >= oldH) continue;
        for (let sx = 0; sx < cel.w; sx++) {
          const ox = cel.x + sx;
          if (ox < 0 || ox >= oldW) continue;
          const sp = (sy * cel.w + sx) * bpp;
          const op = (oy * oldW + ox) * bpp;
          for (let k = 0; k < bpp; k++) oldGrid[op + k] = srcPx[sp + k]!;
        }
      }
    }
    for (let sy = 0; sy < cel.h; sy++) {
      const ny = cel.y + sy + offsetY;
      if (ny < 0 || ny >= newH) continue;
      for (let sx = 0; sx < cel.w; sx++) {
        const nx = cel.x + sx + offsetX;
        if (nx < 0 || nx >= newW) continue;
        const sp = (sy * cel.w + sx) * bpp;
        const dp = (ny * newW + nx) * bpp;
        for (let k = 0; k < bpp; k++) dst[dp + k] = srcPx[sp + k]!;
      }
    }
  }

  if (fill.kind === "color") {
    for (let y = 0; y < newH; y++) {
      const inOldY = y >= offsetY && y < offsetY + oldH;
      for (let x = 0; x < newW; x++) {
        if (inOldY && x >= offsetX && x < offsetX + oldW) continue;
        const dp = (y * newW + x) * bpp;
        for (let k = 0; k < bpp; k++) dst[dp + k] = fill.value[k]!;
      }
    }
  } else if (fill.kind === "edge-extend" && oldGrid !== null) {
    for (let y = 0; y < newH; y++) {
      const inOldY = y >= offsetY && y < offsetY + oldH;
      const cy = Math.min(oldH - 1, Math.max(0, y - offsetY));
      for (let x = 0; x < newW; x++) {
        if (inOldY && x >= offsetX && x < offsetX + oldW) continue;
        const cx = Math.min(oldW - 1, Math.max(0, x - offsetX));
        const op = (cy * oldW + cx) * bpp;
        const dp = (y * newW + x) * bpp;
        for (let k = 0; k < bpp; k++) dst[dp + k] = oldGrid[op + k]!;
      }
    }
  }

  return trimGrid(sprite, dst, newW, newH, bpp);
}

export function reframeSpriteOps(
  doc: Document,
  spriteId: string,
  options: ReframeSpriteOptions,
): ReframeSpritePlan {
  const sprite: Node | undefined = Object.hasOwn(doc.nodes, spriteId) ? doc.nodes[spriteId] : undefined;
  if (sprite?.type !== "sprite") throw new Error(`"${spriteId}" is not a sprite`);

  const oldW = sprite.gridWidth;
  const oldH = sprite.gridHeight;
  const hasScale = options.scale !== undefined;
  const hasExplicit = options.gridWidth !== undefined || options.gridHeight !== undefined;
  if (hasScale && hasExplicit) throw new Error("pass scale or gridWidth/gridHeight, not both");
  if (!hasScale && !hasExplicit) throw new Error("pass scale or gridWidth/gridHeight");

  let newW: number;
  let newH: number;
  if (hasScale) {
    const scale = options.scale!;
    if (!Number.isFinite(scale) || scale < 1 || scale > 3) {
      throw new Error("scale must be a number from 1 to 3");
    }
    const square = options.square ?? true;
    if (square) {
      const side = Math.min(SPRITE_MAX_GRID, Math.max(1, Math.floor(Math.max(oldW, oldH) * scale + 0.5)));
      newW = side;
      newH = side;
    } else {
      newW = Math.min(SPRITE_MAX_GRID, Math.max(1, Math.floor(oldW * scale + 0.5)));
      newH = Math.min(SPRITE_MAX_GRID, Math.max(1, Math.floor(oldH * scale + 0.5)));
    }
  } else {
    newW = options.gridWidth ?? oldW;
    newH = options.gridHeight ?? oldH;
    if (!Number.isInteger(newW) || newW < 1 || newW > SPRITE_MAX_GRID) {
      throw new Error(`gridWidth must be an integer from 1 to ${SPRITE_MAX_GRID}`);
    }
    if (!Number.isInteger(newH) || newH < 1 || newH > SPRITE_MAX_GRID) {
      throw new Error(`gridHeight must be an integer from 1 to ${SPRITE_MAX_GRID}`);
    }
  }

  const anchor: SpriteReframeAnchor = options.anchor ?? "center";
  if (!ANCHORS.has(anchor)) {
    throw new Error(`unknown anchor "${anchor}"`);
  }

  const fill: SpriteReframeFill = options.fill ?? { kind: "transparent" };
  const bpp = bytesPerPixel(sprite);
  if (fill.kind === "color") {
    if (fill.value.length !== bpp) {
      throw new Error(`fill color expects ${bpp} byte(s) for ${sprite.colorMode} sprite`);
    }
    if (bpp === 1 && (fill.value[0]! < 0 || fill.value[0]! >= sprite.palette.length)) {
      throw new Error(`fill palette index ${fill.value[0]} is out of range (palette has ${sprite.palette.length} entries)`);
    }
  }

  const allowCrop = options.allowCrop ?? false;
  const { offsetX, offsetY } = resolveAnchorOffsets(oldW, oldH, newW, newH, anchor);

  if (newW === oldW && newH === oldH && offsetX === 0 && offsetY === 0) {
    return {
      ops: [],
      oldWidth: oldW,
      oldHeight: oldH,
      newWidth: newW,
      newHeight: newH,
      offsetX: 0,
      offsetY: 0,
      shiftedLayers: [],
      shiftedRootBones: [],
      croppedPixels: 0,
    };
  }

  const layers: SpriteLayerNode[] = [];
  for (const lid of sprite.children) {
    const l = doc.nodes[lid];
    if (l?.type === "sprite_layer") layers.push(l);
  }

  let fillLayerId: string | null = null;
  if (fill.kind !== "transparent") {
    if (fill.layerId !== undefined) {
      const target = layers.find((l) => l.id === fill.layerId);
      if (!target) throw new Error(`fillLayerId "${fill.layerId}" is not a layer of sprite "${spriteId}"`);
      fillLayerId = target.id;
    } else {
      const bottom = layers.find((l) => !l.reference) ?? layers[0];
      if (!bottom) throw new Error(`sprite "${spriteId}" has no layers to apply fill "${fill.kind}"`);
      fillLayerId = bottom.id;
    }
  }

  // Check for cropped opaque pixels whenever the old canvas does not sit completely inside the new canvas.
  const canCrop = offsetX < 0 || offsetY < 0 || oldW + offsetX > newW || oldH + offsetY > newH;
  let croppedPixels = 0;
  let occMinX = oldW;
  let occMaxX = -1;
  let occMinY = oldH;
  let occMaxY = -1;

  if (canCrop) {
    for (const layer of layers) {
      for (const cel of Object.values(layer.cels)) {
        if (cel.link !== undefined || cel.data === undefined || cel.x === undefined || cel.y === undefined || cel.w === undefined || cel.h === undefined) {
          continue;
        }
        const px = decodeCel(cel, bpp);
        if (typeof px === "string") throw new Error(px);
        for (let sy = 0; sy < cel.h; sy++) {
          const oy = cel.y + sy;
          const ny = oy + offsetY;
          for (let sx = 0; sx < cel.w; sx++) {
            const o = (sy * cel.w + sx) * bpp;
            if (!isOpaqueRaw(sprite, px, o, bpp)) continue;
            const ox = cel.x + sx;
            const nx = ox + offsetX;
            if (ox < occMinX) occMinX = ox;
            if (ox > occMaxX) occMaxX = ox;
            if (oy < occMinY) occMinY = oy;
            if (oy > occMaxY) occMaxY = oy;
            if (nx < 0 || ny < 0 || nx >= newW || ny >= newH) croppedPixels++;
          }
        }
      }
    }
    if (croppedPixels > 0 && !allowCrop) {
      throw new Error(
        `reframe to ${newW}×${newH} (anchor "${anchor}", offset ${offsetX},${offsetY}) would crop ${croppedPixels} opaque pixel(s) (occupied bounds x:${occMinX}..${occMaxX}, y:${occMinY}..${occMaxY}); pass allowCrop: true to crop`,
      );
    }
  }

  const ops: Record<string, unknown>[] = [];
  const shiftedLayers: string[] = [];

  // Sprite node update: gridWidth, gridHeight, on-page width/height preserving pixelScale, x/y anchor compensation, and root FK bones.
  const spriteProps: Record<string, unknown> = {
    gridWidth: newW,
    gridHeight: newH,
  };
  if (typeof sprite.width === "number") {
    const scaleX = sprite.width / oldW;
    spriteProps.width = round4(newW * scaleX);
    spriteProps.x = round4(sprite.x - offsetX * scaleX);
  }
  if (typeof sprite.height === "number") {
    const scaleY = sprite.height / oldH;
    spriteProps.height = round4(newH * scaleY);
    spriteProps.y = round4(sprite.y - offsetY * scaleY);
  }

  const shiftedRootBones: string[] = [];
  if (sprite.rig && sprite.rig.bones.length > 0 && (offsetX !== 0 || offsetY !== 0)) {
    const nextBones = sprite.rig.bones.map((b) => {
      if (b.parentId !== null) return b;
      shiftedRootBones.push(b.id);
      return {
        ...b,
        x: round4(b.x + offsetX),
        y: round4(b.y + offsetY),
      };
    });
    if (shiftedRootBones.length > 0) {
      spriteProps.rig = {
        bones: nextBones,
        poses: sprite.rig.poses,
        ...(sprite.rig.rotationFilter ? { rotationFilter: sprite.rig.rotationFilter } : {}),
      };
    }
  }
  ops.push({ op: "update", id: spriteId, props: spriteProps });

  // Layer cels updates.
  const hasBorderToFill =
    fill.kind !== "transparent" &&
    (offsetX > 0 || offsetY > 0 || offsetX + oldW < newW || offsetY + oldH < newH);

  for (const layer of layers) {
    const isFillTarget = hasBorderToFill && layer.id === fillLayerId;
    const keys = Object.keys(layer.cels).sort((a, b) => Number(a) - Number(b));
    if (keys.length === 0 && !(isFillTarget && fill.kind === "color")) continue;

    const nextCels: Record<string, SpriteCel> = {};
    const droppedDirect = new Set<number>();
    let changed = false;

    for (const k of keys) {
      const cel = layer.cels[k]!;
      if (cel.link !== undefined) continue;
      if (cel.data === undefined || cel.x === undefined || cel.y === undefined || cel.w === undefined || cel.h === undefined) {
        continue;
      }
      const fitsCleanly =
        cel.x + offsetX >= 0 &&
        cel.y + offsetY >= 0 &&
        cel.x + cel.w + offsetX <= newW &&
        cel.y + cel.h + offsetY <= newH;

      if (fitsCleanly && !isFillTarget) {
        nextCels[k] = { x: cel.x + offsetX, y: cel.y + offsetY, w: cel.w, h: cel.h, data: cel.data };
        if (offsetX !== 0 || offsetY !== 0) changed = true;
      } else {
        const rebuilt = makeFullGrid(
          sprite,
          cel,
          oldW,
          oldH,
          newW,
          newH,
          offsetX,
          offsetY,
          bpp,
          isFillTarget ? fill : { kind: "transparent" },
        );
        if (rebuilt === null) {
          droppedDirect.add(Number(k));
        } else {
          nextCels[k] = rebuilt;
        }
        changed = true;
      }
    }

    // Re-attach linked cels whose targets still exist.
    for (const k of keys) {
      const cel = layer.cels[k]!;
      if (cel.link === undefined) continue;
      if (droppedDirect.has(cel.link) || !Object.hasOwn(nextCels, String(cel.link))) {
        changed = true;
        continue;
      }
      nextCels[k] = { link: cel.link };
    }

    // For solid color fill on the target layer, also fill any frames that previously had no cel.
    if (isFillTarget && fill.kind === "color") {
      let emptyFillFrame: number | null = null;
      for (let f = 0; f < sprite.frames.length; f++) {
        const fk = String(f);
        if (Object.hasOwn(nextCels, fk)) continue;
        if (emptyFillFrame === null) {
          const rebuilt = makeFullGrid(sprite, undefined, oldW, oldH, newW, newH, offsetX, offsetY, bpp, fill);
          if (rebuilt !== null) {
            nextCels[fk] = rebuilt;
            emptyFillFrame = f;
            changed = true;
          }
        } else {
          nextCels[fk] = { link: emptyFillFrame };
          changed = true;
        }
      }
    }

    if (changed) {
      shiftedLayers.push(layer.id);
      ops.push({ op: "update", id: layer.id, props: { cels: nextCels } });
    }
  }

  return {
    ops,
    oldWidth: oldW,
    oldHeight: oldH,
    newWidth: newW,
    newHeight: newH,
    offsetX,
    offsetY,
    shiftedLayers,
    shiftedRootBones,
    croppedPixels,
  };
}
