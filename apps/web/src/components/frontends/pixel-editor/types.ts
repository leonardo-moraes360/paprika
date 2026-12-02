export type PixelSwatch = {
  index: number | null;
  color: string | null;
  name?: string;
  value?: string;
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
  onColorCommit?: (index: number, color: string) => void;
  onAdd?: () => void;
};

export type PixelUnlinkDialogProps = {
  frame: number;
  link: number;
  onConfirm: () => void;
  onCancel: () => void;
};

export const PIXEL_MAX_BRUSH = 16;
