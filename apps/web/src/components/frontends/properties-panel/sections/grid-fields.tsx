import { gridGeometry, layout as layoutBoxes, type Document, type FrameNode, type GridPlace, type Layout, type Node } from "@paprika/core";
import { Link2, Unlink, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { IconToggle } from "@/components/ui/icon-toggle";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Pill } from "@/components/ui/pill";
import { ChoiceField } from "../fields/choice-field";
import { NumericField } from "../fields/numeric-field";
import {
  gapsLinked,
  linkGaps,
  MAX_TRACKS,
  placeAfter,
  spanOverflow,
  trackAmount,
  trackKind,
  unlinkGaps,
  withAmount,
  withKind,
  withoutKeys,
  type TrackKind,
  type TrackValue,
} from "../grid-tracks";

type Axis = "columns" | "rows";

function measuredTracks(doc: Document, frame: FrameNode, axis: Axis): number[] {
  const box = layoutBoxes(doc)[frame.id];
  if (!box) return [];
  const geo = gridGeometry(doc, frame.id, { width: box.width, height: box.height });
  return (geo?.[axis] ?? []).map((t) => t.size);
}

type TrackListProps = {
  doc: Document;
  frame: FrameNode & { layout: Layout };
  axis: Axis;
  patch: (next: Layout) => void;
};

function TrackList({ doc, frame, axis, patch }: TrackListProps) {
  const { t } = useTranslation();
  const layout = frame.layout;
  const tracks = (layout[axis] ?? []) as TrackValue[];
  const k = `frontends.propertiesPanel.grid.${axis}` as const;
  const kinds: { value: TrackKind; label: string }[] = (["px", "fr", "hug"] as const).map((value) => ({ value, label: t(`frontends.propertiesPanel.grid.kinds.${value}`) }));
  const write = (next: TrackValue[] | null) => patch(next === null ? withoutKeys(layout, [axis]) : { ...layout, [axis]: next });
  const replace = (i: number, track: TrackValue) => write(tracks.map((v, j) => (j === i ? track : v)));
  const minimum = axis === "columns" ? 1 : 0;
  const auto = axis === "rows" && layout.rows === undefined;
  const add = () => {
    if (auto) {
      const count = measuredTracks(doc, frame, "rows").length;
      write([...Array.from({ length: count }, () => "hug"), "hug"]);
    } else write([...tracks, tracks.at(-1) ?? (axis === "columns" ? "1fr" : "hug")]);
  };

  return (
    <div className="flex flex-col gap-2" data-grid-tracks={axis}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted">{t(`${k}.title`)}</span>
        {axis === "rows" ? (
          auto ? (
            <Pill>{t("frontends.propertiesPanel.grid.rows.auto")}</Pill>
          ) : (
            <Button type="button" variant="secondary" size="sm" onClick={() => write(null)}>
              {t("frontends.propertiesPanel.grid.rows.makeAuto")}
            </Button>
          )
        ) : null}
      </div>
      {auto ? <InlineNotice>{t("frontends.propertiesPanel.grid.rows.autoNote")}</InlineNotice> : null}
      {tracks.map((track, i) => {
        const kind = trackKind(track);
        const n = i + 1;
        return (
          <div key={i} className="flex items-center gap-2" data-grid-track={`${axis}-${n}`}>
            <span aria-hidden="true" className="w-3 shrink-0 text-xs text-muted tabular-nums">
              {n}
            </span>
            <ChoiceField
              className="w-20 shrink-0"
              hideLabel
              label={t(`${k}.kind`, { n })}
              value={kind}
              options={kinds}
              onValueChange={(next) => replace(i, withKind(track, next as TrackKind, measuredTracks(doc, frame, axis)[i]))}
            />
            {kind === "hug" ? (
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{t("frontends.propertiesPanel.grid.hugNote")}</span>
            ) : (
              <NumericField
                className="min-w-0 flex-1"
                label={t(`${k}.value`, { n })}
                unit={kind === "fr" ? "fr" : "px"}
                min={kind === "fr" ? 0.01 : 0}
                value={trackAmount(track)}
                onCommit={(amount) => replace(i, withAmount(track, amount))}
              />
            )}
            <IconButton
              bordered
              size="md"
              aria-label={t(`${k}.remove`, { n })}
              disabled={tracks.length <= minimum || (axis === "columns" && tracks.length === 1)}
              onClick={() => {
                const next = tracks.filter((_, j) => j !== i);
                write(next.length === 0 && axis === "rows" ? null : next);
              }}
            >
              <X aria-hidden="true" />
            </IconButton>
          </div>
        );
      })}
      <Button type="button" variant="secondary" size="sm" className="self-start" disabled={tracks.length >= MAX_TRACKS} title={tracks.length >= MAX_TRACKS ? t("frontends.propertiesPanel.grid.max") : undefined} onClick={add}>
        {t(`${k}.add`)}
      </Button>
    </div>
  );
}

export type GridFieldsProps = {
  doc: Document;
  frame: FrameNode & { layout: Layout };
  patch: (next: Layout) => void;
};

export function GridTrackFields({ doc, frame, patch }: GridFieldsProps) {
  return (
    <>
      <TrackList doc={doc} frame={frame} axis="columns" patch={patch} />
      <TrackList doc={doc} frame={frame} axis="rows" patch={patch} />
    </>
  );
}

export function GridGapFields({ frame, patch }: Omit<GridFieldsProps, "doc">) {
  const { t } = useTranslation();
  const layout = frame.layout;
  const linked = gapsLinked(layout);
  const column = linked ? layout.gap : (layout.columnGap ?? layout.gap);
  const row = linked ? layout.gap : (layout.rowGap ?? layout.gap);
  const commit = (key: "columnGap" | "rowGap") => (value: number | string) => patch(linked ? { ...layout, gap: value } : { ...layout, [key]: value });
  return (
    <div className="flex items-end gap-2">
      <NumericField className="flex-1" label={t("frontends.propertiesPanel.grid.columnGap")} prefix="↔" unit="px" min={0} value={column} onCommit={commit("columnGap")} />
      <NumericField className="flex-1" label={t("frontends.propertiesPanel.grid.rowGap")} prefix="↕" unit="px" min={0} value={row} onCommit={commit("rowGap")} />
      <IconToggle
        bordered
        pressed={linked}
        onPressedChange={(next) => patch(next ? linkGaps(layout) : unlinkGaps(layout))}
        aria-label={linked ? t("frontends.propertiesPanel.grid.unlinkGaps") : t("frontends.propertiesPanel.grid.linkGaps")}
        className="size-9"
      >
        {linked ? <Link2 aria-hidden="true" /> : <Unlink aria-hidden="true" />}
      </IconToggle>
    </div>
  );
}

export function gridParentOf(doc: Document, node: Node): (FrameNode & { layout: Layout }) | null {
  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  if (parent?.type !== "frame" || parent.layout?.mode !== "grid") return null;
  return parent as FrameNode & { layout: Layout };
}

export type GridCellFieldsProps = {
  grid: FrameNode & { layout: Layout };
  gridColumn: GridPlace | undefined;
  gridRow: GridPlace | undefined;
  onChange: (props: { gridColumn?: GridPlace | null; gridRow?: GridPlace | null }) => void;
};

export function GridCellFields({ grid, gridColumn, gridRow, onChange }: GridCellFieldsProps) {
  const { t } = useTranslation();
  const field = (key: "gridColumn" | "gridRow", place: GridPlace | undefined, axis: "column" | "row") => (
    <div className="contents">
      <span className="self-center text-xs text-muted">{t(`frontends.propertiesPanel.grid.cell.${axis}`)}</span>
      <NumericField
        label={t(`frontends.propertiesPanel.grid.cell.${axis}Start`)}
        prefix="#"
        integer
        min={1}
        max={25}
        keywords={["auto"]}
        value={place?.start ?? "auto"}
        onClear={() => onChange({ [key]: placeAfter(place, "start", undefined) })}
        onCommit={(v) => onChange({ [key]: placeAfter(place, "start", typeof v === "number" ? v : undefined) })}
      />
      <NumericField
        label={t(`frontends.propertiesPanel.grid.cell.${axis}Span`)}
        prefix="×"
        integer
        min={1}
        max={24}
        value={place?.span ?? 1}
        onClear={() => onChange({ [key]: placeAfter(place, "span", undefined) })}
        onCommit={(v) => onChange({ [key]: placeAfter(place, "span", typeof v === "number" ? v : undefined) })}
      />
    </div>
  );
  const columns = grid.layout.columns?.length;
  const rows = grid.layout.rows?.length;
  const colEnd = spanOverflow(gridColumn, columns);
  const rowEnd = spanOverflow(gridRow, rows);
  return (
    <div className="flex flex-col gap-2" data-grid-cell>
      <span className="text-xs font-semibold text-muted">{t("frontends.propertiesPanel.grid.cell.title")}</span>
      <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2">
        <span />
        <span className="text-xs text-muted">{t("frontends.propertiesPanel.grid.cell.start")}</span>
        <span className="text-xs text-muted">{t("frontends.propertiesPanel.grid.cell.span")}</span>
        {field("gridColumn", gridColumn, "column")}
        {field("gridRow", gridRow, "row")}
      </div>
      {colEnd !== null ? <InlineNotice tone="warning">{t("frontends.propertiesPanel.grid.cell.overflowColumn", { end: colEnd, count: columns ?? 0 })}</InlineNotice> : null}
      {rowEnd !== null ? <InlineNotice tone="warning">{t("frontends.propertiesPanel.grid.cell.overflowRow", { end: rowEnd, count: rows ?? 0 })}</InlineNotice> : null}
    </div>
  );
}
