import { SkipBack, SkipForward } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NumberField } from "@/components/ui/number-field";
import { Pill } from "@/components/ui/pill";
import { Toolbar, ToolbarSeparator } from "@/components/ui/toolbar-group";
import { ToolbarButton } from "@/components/ui/toolbar-button";
import { cn } from "@/lib/utils";
import { PIXEL_MAX_BRUSH, type PixelBarProps } from "./types";

export function PixelBar({
  name,
  width,
  height,
  mode,
  colors,
  frame,
  frames,
  brush,
  grid,
  onion,
  onFrameChange,
  onBrushChange,
  onGridChange,
  onOnionChange,
  onDone,
  className,
}: PixelBarProps) {
  const { t } = useTranslation();
  return (
    <Toolbar
      aria-label={t("frontends.pixelEditor.bar.label")}
      className={cn("gap-2 py-1.5 ps-3 pe-1.5", className)}
    >
      <span className="hidden text-sm font-bold whitespace-nowrap text-fg 2xl:inline">
        {t("frontends.pixelEditor.bar.title")}
      </span>
      <Pill className="max-w-56 truncate whitespace-nowrap">
        {t("frontends.pixelEditor.bar.summary", {
          name,
          width,
          height,
          mode: t(`frontends.pixelEditor.bar.${mode}`),
          count: colors,
        })}
      </Pill>
      <NumberField
        aria-label={t("frontends.pixelEditor.bar.brush")}
        prefix="T"
        suffix="px"
        incrementLabel={t("frontends.pixelEditor.bar.brushIncrement")}
        decrementLabel={t("frontends.pixelEditor.bar.brushDecrement")}
        min={1}
        max={PIXEL_MAX_BRUSH}
        step={1}
        value={brush}
        onValueCommit={(value) =>
          onBrushChange(
            Math.min(PIXEL_MAX_BRUSH, Math.max(1, Math.round(value ?? 1))),
          )
        }
        fieldClassName="w-24"
        className="h-8"
      />
      <Checkbox
        label={t("frontends.pixelEditor.bar.grid")}
        checked={grid}
        onCheckedChange={(on) => onGridChange(on === true)}
        labelClassName="whitespace-nowrap text-sm"
      />
      <Checkbox
        label={t("frontends.pixelEditor.bar.onion")}
        checked={onion}
        onCheckedChange={(on) => onOnionChange(on === true)}
        labelClassName="whitespace-nowrap text-sm"
      />
      <ToolbarSeparator />
      <ToolbarButton
        aria-label={t("frontends.pixelEditor.bar.previous")}
        disabled={frame <= 0}
        onClick={() => onFrameChange(frame - 1)}
      >
        <SkipBack aria-hidden="true" />
      </ToolbarButton>
      <output
        aria-live="polite"
        className="text-sm font-semibold whitespace-nowrap text-fg tabular-nums"
      >
        {t("frontends.pixelEditor.bar.frame", {
          frame: frame + 1,
          count: frames,
        })}
      </output>
      <ToolbarButton
        aria-label={t("frontends.pixelEditor.bar.next")}
        disabled={frame >= frames - 1}
        onClick={() => onFrameChange(frame + 1)}
      >
        <SkipForward aria-hidden="true" />
      </ToolbarButton>
      <ToolbarSeparator />
      <Button variant="secondary" size="sm" onClick={onDone}>
        {t("frontends.pixelEditor.bar.done")}
      </Button>
    </Toolbar>
  );
}
