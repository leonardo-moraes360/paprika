import { bytesPerPixel } from "@paprika/core";
import type {
  CanvasRuntime,
  DoubleClickHandler,
  Gesture,
  PixelTool,
} from "../types";
import { readDraft, writeDraft } from "../pixel/draft";
import {
  brushCells,
  cellAt,
  type Cell,
  floodCells,
  layerGrid,
  layerPixel,
  lineCells,
  linkedTo,
  paintOp,
  paletteIndexOf,
  pixelTarget,
  pixelValue,
  rectCells,
  snapLine,
  snapSquare,
  Stroke,
} from "../pixel/stroke";

export const PIXEL_LABELS: Record<Exclude<PixelTool, "eyedropper">, string> = {
  pencil: "history.pencil",
  eraser: "history.eraser",
  bucket: "history.bucket",
  line: "history.line",
  rect: "history.rect",
};

function refuse(
  rt: CanvasRuntime,
  layerName: string,
  frame: number,
  link: number | null,
) {
  if (link === null)
    rt.error(
      `${rt.text("pixel.locked", { name: layerName })}. ${rt.text("pixel.lockedHint")}`,
    );
  else
    rt.error(
      `${rt.text("pixel.linked", { frame: frame + 1, link: link + 1 })}. ${rt.text("pixel.linkedHint", { link: link + 1 })}`,
    );
}

export const pixelPaint: Gesture = {
  id: "pixel-paint",
  accepts: (rt, event) =>
    rt.pixel() !== null && (event.button === 0 || event.button === 2),
  start: (rt, event) => {
    const pixel = rt.pixel();
    const doc = rt.doc();
    const target = pixel && pixelTarget(doc, pixel.spriteId, pixel.layerId);
    const box = pixel && rt.measure(pixel.spriteId);
    if (!pixel || !target || !box) return undefined;
    event.preventDefault();
    const { sprite, layer } = target;
    const W = sprite.gridWidth;
    const H = sprite.gridHeight;
    const at = (e: PointerEvent): Cell =>
      cellAt(box, W, H, rt.toWorld(e.clientX, e.clientY));
    const secondary = event.button === 2;
    const tool: PixelTool =
      event.altKey && pixel.tool !== "eraser" ? "eyedropper" : pixel.tool;
    if (tool === "eyedropper") {
      const value = layerPixel(doc, sprite, layer, pixel.frame, at(event));
      if (value) rt.pixelSample(paletteIndexOf(doc, sprite, value), secondary);
      return undefined;
    }
    if (layer.locked) {
      if (!rt.pixelLocked(layer.id, layer.name))
        refuse(rt, layer.name, pixel.frame, null);
      return undefined;
    }
    const link = linkedTo(layer, pixel.frame);
    const value = pixelValue(
      doc,
      sprite,
      tool === "eraser" ? null : secondary ? pixel.secondary : pixel.primary,
    );
    const brush = (cells: Cell[]) =>
      pixel.brush > 1
        ? cells.flatMap((c) => brushCells(c, pixel.brush))
        : cells;
    const draft = {
      layerId: layer.id,
      frame: pixel.frame,
      stroke: new Stroke(W, H),
    };
    const show = () => writeDraft(rt, { ...draft });
    const start = at(event);
    let last = start;
    if (tool === "bucket")
      draft.stroke.add(
        floodCells(
          layerGrid(doc, sprite, layer, pixel.frame),
          W,
          H,
          bytesPerPixel(sprite),
          start,
        ),
        value,
      );
    else draft.stroke.add(brush([start]), value);
    if (link !== null) {
      const asking = rt.confirmUnlink(pixel.frame, link);
      if (!asking) {
        refuse(rt, layer.name, pixel.frame, link);
        return undefined;
      }
      const runs = draft.stroke.runs();
      void asking.then((ok) => {
        if (ok)
          void rt.apply(
            [paintOp(layer.id, pixel.frame, runs, true)],
            rt.text(PIXEL_LABELS[tool]),
          );
      });
      return undefined;
    }
    show();
    const commit = () => {
      const runs = draft.stroke.runs();
      if (runs.length === 0) {
        writeDraft(rt, null);
        return;
      }
      const mine = draft.stroke;
      void rt
        .apply(
          [paintOp(layer.id, pixel.frame, runs)],
          rt.text(PIXEL_LABELS[tool]),
        )
        .then(() => {
          if (readDraft(rt)?.stroke === mine) writeDraft(rt, null);
        });
    };
    if (tool === "bucket") {
      commit();
      return undefined;
    }
    return {
      move: (e) => {
        const c = at(e);
        if (tool === "line" || tool === "rect") {
          const end = e.shiftKey
            ? tool === "line"
              ? snapLine(start, c)
              : snapSquare(start, c)
            : c;
          draft.stroke = new Stroke(W, H);
          draft.stroke.add(
            brush(
              tool === "line" ? lineCells(start, end) : rectCells(start, end),
            ),
            value,
          );
          show();
          return;
        }
        if (c.x === last.x && c.y === last.y) return;
        if (draft.stroke.add(brush(lineCells(last, c)), value)) show();
        last = c;
      },
      up: commit,
      cancel: () => writeDraft(rt, null),
    };
  },
};

export const editSprite: DoubleClickHandler = (rt, event) => {
  if (rt.pixel()) return true;
  const id = rt.nodeAt(event.target);
  const node = id ? rt.doc().nodes[id] : undefined;
  if (node?.type === "sprite") {
    rt.editSprite(node.id, null);
    return true;
  }
  if (node?.type === "sprite_layer" && node.parentId) {
    rt.editSprite(node.parentId, node.id);
    return true;
  }
  return false;
};
