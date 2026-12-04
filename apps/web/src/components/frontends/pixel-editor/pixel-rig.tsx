import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bone, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { NumberField } from "@/components/ui/number-field";
import { Select } from "@/components/ui/select";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import type { PixelRigProps } from "./types";

const NONE_VALUE = "__none__";

export function PixelRig({
  bones,
  layers,
  selectedBoneId,
  frame,
  hasFramePose,
  canAddBone,
  onSelectBone,
  onAddBone,
  onDeleteBone,
  onUpdateBone,
  onPoseBone,
  onResetFramePose,
  onBindLayer,
  onBakeFrame,
  onBakeAll,
}: PixelRigProps) {
  const { t } = useTranslation();
  const active = bones.find((b) => b.id === selectedBoneId) ?? bones[0] ?? null;
  const [nameDraft, setNameDraft] = useState(active?.name ?? "");
  const listRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setNameDraft(active?.name ?? "");
  }, [active?.id, active?.name]);

  const handleDelete = (boneId: string, index: number) => {
    const next = bones[index + 1] ?? bones[index - 1] ?? null;
    onDeleteBone(boneId);
    onSelectBone(next?.id ?? null);
    queueMicrotask(() => {
      if (next) {
        const el = listRef.current?.querySelector<HTMLButtonElement>(
          `[data-bone-row="${CSS.escape(next.id)}"]`,
        );
        el?.focus();
      } else {
        addRef.current?.focus();
      }
    });
  };

  if (bones.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-3">
        <div className="flex items-center gap-2">
          <Bone aria-hidden="true" className="size-4 text-muted" />
          <h2 className="text-sm font-bold text-fg">
            {t("frontends.pixelEditor.rig.title")}
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-muted">
          {t("frontends.pixelEditor.rig.empty")}
        </p>
        <Button
          ref={addRef}
          variant="primary"
          size="sm"
          disabled={!canAddBone}
          onClick={() => onAddBone(null)}
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {t("frontends.pixelEditor.rig.addRoot")}
        </Button>
      </div>
    );
  }

  const parentOptions = active
    ? [
        { value: NONE_VALUE, label: t("frontends.pixelEditor.rig.parentNone") },
        ...active.parentChoices.map((c) => ({ value: c.id, label: c.name })),
      ]
    : [];

  const bindingOptions = [
    { value: NONE_VALUE, label: t("frontends.pixelEditor.rig.bindingNone") },
    ...bones.map((b) => ({ value: b.id, label: b.name })),
  ];

  const commitName = () => {
    if (!active) return;
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== active.name) {
      onUpdateBone(active.id, { name: trimmed });
    } else {
      setNameDraft(active.name);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Bone aria-hidden="true" className="size-4 shrink-0 text-muted" />
          <h2 className="truncate text-sm font-bold text-fg">
            {t("frontends.pixelEditor.rig.title")}
          </h2>
          <span className="text-xs text-muted">
            {t("frontends.pixelEditor.rig.count", { count: bones.length })}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            ref={addRef}
            variant="secondary"
            size="sm"
            disabled={!canAddBone}
            onClick={() => onAddBone(active?.id ?? null)}
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {active
              ? t("frontends.pixelEditor.rig.addChild")
              : t("frontends.pixelEditor.rig.addRoot")}
          </Button>
        </div>
      </div>

      <div
        ref={listRef}
        role="listbox"
        aria-label={t("frontends.pixelEditor.rig.boneList")}
        className="flex flex-col gap-0.5 rounded-md border border-line bg-well p-1"
      >
        {bones.map((bone, index) => {
          const selected = active?.id === bone.id;
          return (
            <div
              key={bone.id}
              className={cn(
                "flex items-center gap-1 rounded-sm pe-1",
                selected
                  ? "bg-select-soft text-select-soft-ink"
                  : "text-fg hover:bg-control",
              )}
              style={{ paddingInlineStart: `${0.375 + bone.depth * 0.75}rem` }}
            >
              <button
                type="button"
                role="option"
                aria-selected={selected}
                data-bone-row={bone.id}
                onClick={() => onSelectBone(bone.id)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 text-start text-xs"
              >
                <span className="truncate font-medium">{bone.name}</span>
                {bone.parentId === null && (
                  <span className="rounded-xs bg-control px-1 text-[10px] text-muted">
                    {t("frontends.pixelEditor.rig.rootBadge")}
                  </span>
                )}
                {bone.boundCount > 0 && (
                  <span className="ms-auto text-[10px] tabular-nums text-muted">
                    {t("frontends.pixelEditor.rig.boundCount", {
                      count: bone.boundCount,
                    })}
                  </span>
                )}
                {bone.hasPose && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rotate-45 bg-select"
                  />
                )}
              </button>
              <IconButton
                size="sm"
                aria-label={t("frontends.pixelEditor.rig.deleteBone", {
                  name: bone.name,
                })}
                onClick={() => handleDelete(bone.id, index)}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
              </IconButton>
            </div>
          );
        })}
      </div>

      {active && (
        <>
          <div className="flex flex-col gap-2 border-t border-line pt-2.5">
            <h3 className="text-xs font-bold text-fg">
              {t("frontends.pixelEditor.rig.restTitle")}
            </h3>
            <TextField
              aria-label={t("frontends.pixelEditor.rig.name")}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitName();
              }}
              className="h-8 text-xs"
            />
            <Select
              aria-label={t("frontends.pixelEditor.rig.parent")}
              value={active.parentId ?? NONE_VALUE}
              options={parentOptions}
              onValueChange={(val) =>
                onUpdateBone(active.id, {
                  parentId: !val || val === NONE_VALUE ? null : val,
                })
              }
              className="h-8 text-xs"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <NumberField
                key={`${active.id}:x:${active.x}`}
                aria-label={t("frontends.pixelEditor.rig.restX")}
                prefix="X"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={-10000}
                max={10000}
                step={0.5}
                value={active.x}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.x)
                    onUpdateBone(active.id, { x: v });
                }}
                className="h-8"
              />
              <NumberField
                key={`${active.id}:y:${active.y}`}
                aria-label={t("frontends.pixelEditor.rig.restY")}
                prefix="Y"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={-10000}
                max={10000}
                step={0.5}
                value={active.y}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.y)
                    onUpdateBone(active.id, { y: v });
                }}
                className="h-8"
              />
              <NumberField
                key={`${active.id}:rot:${active.rotation}`}
                aria-label={t("frontends.pixelEditor.rig.restRotation")}
                prefix="R"
                suffix="°"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={-3600}
                max={3600}
                step={5}
                value={active.rotation}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.rotation)
                    onUpdateBone(active.id, { rotation: v });
                }}
                className="h-8"
              />
              <NumberField
                key={`${active.id}:len:${active.length}`}
                aria-label={t("frontends.pixelEditor.rig.restLength")}
                prefix="L"
                suffix="px"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={0}
                max={1024}
                step={1}
                value={active.length}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.length)
                    onUpdateBone(active.id, { length: v });
                }}
                className="h-8"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-fg">
                {t("frontends.pixelEditor.rig.poseTitle", { frame: frame + 1 })}
              </h3>
              <div className="flex items-center gap-1">
                {active.hasPose && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onPoseBone(active.id, null)}
                  >
                    <RotateCcw aria-hidden="true" className="size-3" />
                    {t("frontends.pixelEditor.rig.resetBone")}
                  </Button>
                )}
                {hasFramePose && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onResetFramePose}
                  >
                    {t("frontends.pixelEditor.rig.resetFrame")}
                  </Button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <NumberField
                key={`${active.id}:f${frame}:dx:${active.poseDx}`}
                aria-label={t("frontends.pixelEditor.rig.poseDx")}
                prefix="ΔX"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={-10000}
                max={10000}
                step={1}
                value={active.poseDx}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.poseDx)
                    onPoseBone(active.id, { dx: v });
                }}
                className="h-8"
              />
              <NumberField
                key={`${active.id}:f${frame}:dy:${active.poseDy}`}
                aria-label={t("frontends.pixelEditor.rig.poseDy")}
                prefix="ΔY"
                incrementLabel={t("frontends.pixelEditor.rig.inc")}
                decrementLabel={t("frontends.pixelEditor.rig.dec")}
                min={-10000}
                max={10000}
                step={1}
                value={active.poseDy}
                onValueCommit={(v) => {
                  if (v !== null && Number.isFinite(v) && v !== active.poseDy)
                    onPoseBone(active.id, { dy: v });
                }}
                className="h-8"
              />
            </div>
            <NumberField
              key={`${active.id}:f${frame}:rot:${active.poseRotation}`}
              aria-label={t("frontends.pixelEditor.rig.poseRotation")}
              prefix="ΔR"
              suffix="°"
              incrementLabel={t("frontends.pixelEditor.rig.inc")}
              decrementLabel={t("frontends.pixelEditor.rig.dec")}
              min={-3600}
              max={3600}
              step={5}
              value={active.poseRotation}
              onValueCommit={(v) => {
                if (v !== null && Number.isFinite(v) && v !== active.poseRotation)
                  onPoseBone(active.id, { rotation: v });
              }}
              className="h-8"
            />
          </div>
        </>
      )}

      <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
        <h3 className="text-xs font-bold text-fg">
          {t("frontends.pixelEditor.rig.bindingsTitle")}
        </h3>
        {layers.map((layer) => (
          <div key={layer.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-muted">
              {layer.name}
            </span>
            <Select
              aria-label={t("frontends.pixelEditor.rig.bindingFor", {
                layer: layer.name,
              })}
              value={layer.boneId ?? NONE_VALUE}
              options={bindingOptions}
              onValueChange={(val) =>
                onBindLayer(layer.id, !val || val === NONE_VALUE ? null : val)
              }
              fieldClassName="w-32 shrink-0"
              className="h-7 text-xs"
            />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-t border-line pt-2.5">
        <Button variant="secondary" size="sm" onClick={onBakeFrame}>
          {t("frontends.pixelEditor.rig.bakeFrame")}
        </Button>
        <Button variant="primary" size="sm" onClick={onBakeAll}>
          {t("frontends.pixelEditor.rig.bakeAll")}
        </Button>
      </div>
    </div>
  );
}
