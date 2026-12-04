import { useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import { Popover } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { TextField } from "@/components/ui/text-field";
import { PIXEL_TAG_DIRECTIONS, type PixelTimelineTag } from "./types";

const MAX_REPEAT = 65_535;

export type TagEditorPopoverProps = {
  trigger: ReactElement;
  tag?: PixelTimelineTag;
  existingNames: readonly string[];
  frameCount: number;
  defaultFrame: number;
  onSave: (tag: PixelTimelineTag) => void;
  onDelete?: () => void;
};

export function TagEditorPopover({
  trigger,
  tag,
  existingNames,
  frameCount,
  defaultFrame,
  onSave,
  onDelete,
}: TagEditorPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(1);
  const [direction, setDirection] =
    useState<PixelTimelineTag["direction"]>("forward");
  const [repeat, setRepeat] = useState(0);

  const reset = () => {
    setName(tag?.name ?? "");
    setFrom((tag?.from ?? defaultFrame) + 1);
    setTo((tag?.to ?? defaultFrame) + 1);
    setDirection(tag?.direction ?? "forward");
    setRepeat(tag?.repeat ?? 0);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) reset();
    setOpen(next);
  };

  const trimmed = name.trim();
  const duplicate =
    trimmed.length > 0 &&
    existingNames.some((n) => n === trimmed && n !== tag?.name);
  const canSave = trimmed.length > 0 && !duplicate;

  const commit = () => {
    if (!canSave) return;
    const clampFrame = (v: number) =>
      Math.max(0, Math.min(Math.max(0, frameCount - 1), Math.round(v) - 1));
    const a = clampFrame(from);
    const b = clampFrame(to);
    const r = Math.max(0, Math.min(MAX_REPEAT, Math.round(repeat)));
    onSave({
      name: trimmed,
      from: Math.min(a, b),
      to: Math.max(a, b),
      direction,
      ...(r > 0 ? { repeat: r } : {}),
    });
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      side="top"
      align="start"
      title={
        tag
          ? t("frontends.pixelEditor.timeline.tagEditorEditTitle", {
              name: tag.name,
            })
          : t("frontends.pixelEditor.timeline.tagEditorNewTitle")
      }
      trigger={trigger}
    >
      <TextField
        label={t("frontends.pixelEditor.timeline.tagName")}
        placeholder={t("frontends.pixelEditor.timeline.tagNamePlaceholder")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={
          duplicate
            ? t("frontends.pixelEditor.timeline.tagDuplicateError")
            : undefined
        }
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
      <div className="grid grid-cols-3 gap-2">
        <NumberField
          label={t("frontends.pixelEditor.timeline.tagFrom")}
          incrementLabel={t("frontends.pixelEditor.timeline.tagFromIncrement")}
          decrementLabel={t("frontends.pixelEditor.timeline.tagFromDecrement")}
          min={1}
          max={Math.max(1, frameCount)}
          step={1}
          value={from}
          onValueChange={(v) => {
            if (v !== null && Number.isFinite(v)) setFrom(v);
          }}
        />
        <NumberField
          label={t("frontends.pixelEditor.timeline.tagTo")}
          incrementLabel={t("frontends.pixelEditor.timeline.tagToIncrement")}
          decrementLabel={t("frontends.pixelEditor.timeline.tagToDecrement")}
          min={1}
          max={Math.max(1, frameCount)}
          step={1}
          value={to}
          onValueChange={(v) => {
            if (v !== null && Number.isFinite(v)) setTo(v);
          }}
        />
        <NumberField
          label={t("frontends.pixelEditor.timeline.tagRepeat")}
          incrementLabel={t(
            "frontends.pixelEditor.timeline.tagRepeatIncrement",
          )}
          decrementLabel={t(
            "frontends.pixelEditor.timeline.tagRepeatDecrement",
          )}
          min={0}
          max={MAX_REPEAT}
          step={1}
          value={repeat}
          onValueChange={(v) => {
            if (v !== null && Number.isFinite(v)) setRepeat(v);
          }}
        />
      </div>
      <Select
        label={t("frontends.pixelEditor.timeline.tagDirection")}
        options={PIXEL_TAG_DIRECTIONS.map((dir) => ({
          value: dir,
          label: t(`frontends.pixelEditor.timeline.directions.${dir}`),
        }))}
        value={direction}
        onValueChange={(next) => {
          if (next) setDirection(next as PixelTimelineTag["direction"]);
        }}
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        {tag && onDelete ? (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              onDelete();
              setOpen(false);
            }}
          >
            {t("frontends.pixelEditor.timeline.tagDelete")}
          </Button>
        ) : (
          <span />
        )}
        <Button size="sm" variant="primary" disabled={!canSave} onClick={commit}>
          {t("frontends.pixelEditor.timeline.tagSave")}
        </Button>
      </div>
    </Popover>
  );
}
