import type { CanvasRuntime } from "../types";
import type { Stroke } from "./stroke";

export const UI_PIXEL = "pixelStroke";

export type PixelDraft = { layerId: string; frame: number; stroke: Stroke };

export const readDraft = (
  rt: Pick<CanvasRuntime, "overlay">,
): PixelDraft | null => rt.overlay.get<PixelDraft>(UI_PIXEL) ?? null;
export const writeDraft = (
  rt: Pick<CanvasRuntime, "overlay">,
  draft: PixelDraft | null,
) => rt.overlay.set(UI_PIXEL, draft);
