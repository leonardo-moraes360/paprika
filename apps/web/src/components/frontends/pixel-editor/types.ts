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
  brush: number;
  grid: boolean;
  onion: boolean;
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

export type PixelCel = "cel" | "link" | null;

export type PixelTimelineLayer = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  cels: readonly PixelCel[];
  links: readonly (number | null)[];
};

export type PixelTimelineTag = {
  name: string;
  from: number;
  to: number;
  direction: "forward" | "reverse" | "pingpong" | "pingpong_reverse";
  repeat?: number;
};

export const PIXEL_TAG_DIRECTIONS = [
  "forward",
  "reverse",
  "pingpong",
  "pingpong_reverse",
] as const;

export const PIXEL_PREVIEW_SCALES = [1, 2, 4] as const;
export type PixelPreviewScale = (typeof PIXEL_PREVIEW_SCALES)[number];

export type PixelOnionOptions = {
  before: number;
  after: number;
  opacity: number;
  tint: boolean;
  loop: boolean;
};

export const PIXEL_PLAYBACK_SPEEDS = [0.25, 0.5, 1, 2] as const;

export type PixelTimelineProps = {
  layers: readonly PixelTimelineLayer[];
  durations: readonly number[];
  tags: readonly PixelTimelineTag[];
  frame: number;
  layerId: string;
  playing: boolean;
  loop: boolean;
  onion: boolean;
  onionSettings?: PixelOnionOptions;
  speed?: number;
  activeTag?: string | null;
  previewOpen?: boolean;
  onSelect: (layerId: string, frame: number) => void;
  onFrameChange: (frame: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onLoopChange: (loop: boolean) => void;
  onOnionChange: (onion: boolean) => void;
  onOnionSettingsChange?: (patch: Partial<PixelOnionOptions>) => void;
  onSpeedChange?: (speed: number) => void;
  onActiveTagChange?: (tag: string | null) => void;
  onTagsChange?: (tags: readonly PixelTimelineTag[]) => void;
  onPreviewOpenChange?: (open: boolean) => void;
  onAddFrame?: () => void;
  onDuplicateFrame?: () => void;
  onDeleteFrame?: () => void;
  onDurationCommit: (frame: number, duration: number) => void;
  onVisibleChange: (layerId: string, visible: boolean) => void;
  onLockedChange: (layerId: string, locked: boolean) => void;
  className?: string;
};

export const PIXEL_MAX_DURATION = 65_535;

export type PixelUnlinkDialogProps = {
  frame: number;
  link: number;
  onConfirm: () => void;
  onCancel: () => void;
};

export const PIXEL_MAX_BRUSH = 16;
