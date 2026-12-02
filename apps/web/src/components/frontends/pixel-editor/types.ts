export type PixelSwatch = {
  index: number | null;
  color: string | null;
  name?: string;
};

export type PixelBarProps = {
  name: string;
  width: number;
  height: number;
  mode: "indexed" | "rgba";
  colors: number;
  frame: number;
  frames: number;
  brush: number;
  grid: boolean;
  onion: boolean;
  onFrameChange: (frame: number) => void;
  onBrushChange: (brush: number) => void;
  onGridChange: (on: boolean) => void;
  onOnionChange: (on: boolean) => void;
  onDone: () => void;
  className?: string;
};

export type PixelPaletteProps = {
  swatches: readonly PixelSwatch[];
  primary: number | null;
  secondary: number | null;
  onPrimaryChange: (index: number | null) => void;
  onSecondaryChange: (index: number | null) => void;
  onSwap: () => void;
};

export const PIXEL_MAX_BRUSH = 16;
