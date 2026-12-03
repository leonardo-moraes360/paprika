import {
  frameComposer,
  spriteRaster,
  type Document,
  type FrameComposer,
  type SpriteRaster,
} from "@paprika/core";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { useOverlayValue } from "../overlay-bus";
import { UI_PIXEL, type PixelDraft } from "../pixel/draft";
import { useCanvasState } from "../region";
import { useCanvasRuntime } from "../runtime";
import { placeBox } from "./place";
import { ring } from "./stroke";
import { useDocVersion } from "./use-doc-version";

const LAYER_CSS: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  imageRendering: "pixelated",
};

type Live = {
  doc: Document;
  spriteId: string;
  frame: number;
  composer: FrameComposer;
  image: ImageData;
  drawn: Set<number>;
};

function paintDraft(
  canvas: HTMLCanvasElement | null,
  live: Live,
  draft: PixelDraft,
) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return;
  const { composer, image, drawn } = live;
  const W = composer.width;
  let x0 = W;
  let y0 = composer.height;
  let x1 = -1;
  let y1 = -1;
  const touch = (key: number) => {
    const x = key % W;
    const y = (key - x) / W;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    return { x, y };
  };
  for (const key of drawn) {
    if (draft.stroke.cells.has(key)) continue;
    touch(key);
    image.data.set(composer.data.subarray(key * 4, key * 4 + 4), key * 4);
  }
  drawn.clear();
  for (const [key, value] of draft.stroke.cells) {
    const { x, y } = touch(key);
    composer.pixel(x, y, draft.layerId, value, image.data);
    drawn.add(key);
  }
  if (x1 < 0) return;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== composer.height) canvas.height = composer.height;
  ctx.putImageData(image, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

type Drawn = {
  doc: Document;
  spriteId: string;
  frame: number;
  raster: SpriteRaster;
};

function draw(
  canvas: HTMLCanvasElement | null,
  doc: Document,
  spriteId: string,
  frame: number | null,
): Drawn | null {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return null;
  if (frame === null) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return null;
  }
  let raster: SpriteRaster;
  try {
    raster = spriteRaster(doc, spriteId, frame);
  } catch {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return null;
  }
  if (canvas.width !== raster.width) canvas.width = raster.width;
  if (canvas.height !== raster.height) canvas.height = raster.height;
  ctx.putImageData(
    new ImageData(
      new Uint8ClampedArray(raster.data),
      raster.width,
      raster.height,
    ),
    0,
    0,
  );
  return { doc, spriteId, frame, raster };
}

export function PixelEditOverlay() {
  const rt = useCanvasRuntime();
  const pixel = useCanvasState((s) => s.pixel);
  const draft = useOverlayValue<PixelDraft>(UI_PIXEL);
  const version = useDocVersion();
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLCanvasElement>(null);
  const onion = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live | null>(null);
  const shown = useRef<Drawn | null>(null);
  const doc = rt.doc();
  const sprite = pixel ? doc.nodes[pixel.spriteId] : undefined;
  const grid =
    sprite?.type === "sprite"
      ? { w: sprite.gridWidth, h: sprite.gridHeight }
      : null;

  useLayoutEffect(() => {
    placeBox(box.current, pixel ? rt.measure(pixel.spriteId) : null);
  }, [rt, pixel, version]);

  useLayoutEffect(() => {
    if (!pixel || !grid) return;
    const mine =
      draft && draft.layerId === pixel.layerId && draft.frame === pixel.frame
        ? draft
        : null;
    if (!mine) {
      live.current = null;
      shown.current = draw(main.current, doc, pixel.spriteId, pixel.frame);
      return;
    }
    let state = live.current;
    if (
      !state ||
      state.doc !== doc ||
      state.spriteId !== pixel.spriteId ||
      state.frame !== pixel.frame
    ) {
      try {
        const last = shown.current;
        const raster =
          last &&
          last.doc === doc &&
          last.spriteId === pixel.spriteId &&
          last.frame === pixel.frame
            ? last.raster
            : undefined;
        const composer = frameComposer(
          doc,
          pixel.spriteId,
          pixel.frame,
          raster,
        );
        state = {
          doc,
          spriteId: pixel.spriteId,
          frame: pixel.frame,
          composer,
          image: new ImageData(
            new Uint8ClampedArray(composer.data),
            composer.width,
            composer.height,
          ),
          drawn: new Set(),
        };
      } catch {
        return;
      }
      live.current = state;
    }
    paintDraft(main.current, state, mine);
  }, [doc, pixel, draft, grid]);

  useLayoutEffect(() => {
    if (!pixel || !grid) return;
    draw(
      onion.current,
      doc,
      pixel.spriteId,
      pixel.onion && pixel.frame > 0 ? pixel.frame - 1 : null,
    );
  }, [doc, pixel, grid]);

  if (!pixel || !grid) return null;
  const line = "color-mix(in srgb, var(--color-fg) 22%, transparent)";
  const width = "calc(1px / var(--view-zoom, 1))";
  return (
    <div
      ref={box}
      data-testid="pixel-edit"
      data-pixel-edit={pixel.spriteId}
      className="pointer-events-none absolute hidden"
      style={{
        transformOrigin: "center",
        backgroundImage:
          "repeating-conic-gradient(var(--color-checker) 0 25%, var(--color-checker-bg) 0 50%)",
        backgroundSize: `calc(200% / ${grid.w}) calc(200% / ${grid.h})`,
      }}
    >
      <canvas
        ref={onion}
        data-pixel-onion=""
        aria-hidden
        style={{ ...LAYER_CSS, opacity: 0.25 }}
      />
      <canvas
        ref={main}
        data-pixel-frame={pixel.frame}
        aria-hidden
        style={LAYER_CSS}
      />
      {pixel.grid && (
        <div
          data-pixel-grid=""
          aria-hidden
          style={{
            ...LAYER_CSS,
            backgroundImage: `linear-gradient(to right, ${line} ${width}, transparent ${width}), linear-gradient(to bottom, ${line} ${width}, transparent ${width})`,
            backgroundSize: `calc(100% / ${grid.w}) calc(100% / ${grid.h})`,
          }}
        />
      )}
      <div
        aria-hidden
        style={{ ...LAYER_CSS, ...ring(1.5, "var(--color-select-brand)") }}
      />
    </div>
  );
}
