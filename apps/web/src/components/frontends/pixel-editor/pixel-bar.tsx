import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NumberField } from "@/components/ui/number-field";
import { Pill } from "@/components/ui/pill";
import { Toolbar, ToolbarSeparator } from "@/components/ui/toolbar-group";
import { cn } from "@/lib/utils";
import { PIXEL_MAX_BRUSH, type PixelBarProps } from "./types";

export function PixelBar({
  name,
  width,
  height,
  mode,
  colors,
  brush,
  grid,
  onion,
  rig = true,
  onBrushChange,
  onGridChange,
  onOnionChange,
  onRigChange,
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
      {onRigChange ? (
        <Checkbox
          label={t("frontends.pixelEditor.bar.rig")}
          checked={rig}
          onCheckedChange={(on) => onRigChange(on === true)}
          labelClassName="whitespace-nowrap text-sm"
        />
      ) : null}
      <ToolbarSeparator />
      <Button variant="secondary" size="sm" onClick={onDone}>
        {t("frontends.pixelEditor.bar.done")}
      </Button>
    </Toolbar>
  );
}
