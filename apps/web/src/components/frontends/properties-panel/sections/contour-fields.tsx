import { contourPathFromPath, parsePath, type ContourPath, type Document, type FrameNode } from "@paprika/core";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { PropertyRow } from "@/components/ui/property-row";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import { usePickNode } from "../pick-context";
import type { SetProps } from "../types";

export type Contour = NonNullable<FrameNode["contour"]>;

const CONTOURS = ["rect", "ellipse", "path"] as const satisfies readonly Contour[];

export const contourOf = (node: FrameNode): Contour => node.contour ?? "rect";

export type ContourControlProps = {
  node: FrameNode;
  set: SetProps;
};

/**
 * The outline a frame paints, strokes and clips with (ADR 0010). Switching never drops the stored `contourPath`, so Path, then
 * Rectangle, then Path gives the same outline back; each switch is one step of the history. Path stays reachable by keyboard
 * when the frame has no `contourPath` yet, but it does nothing and says how to get one.
 */
export function ContourControl({ node, set }: ContourControlProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const current = contourOf(node);
  const canPath = !!node.contourPath;
  return (
    <PropertyRow title={t("frontends.propertiesPanel.contour.title")} columns={1}>
      <SegmentedControl
        aria-label={t("frontends.propertiesPanel.contour.title")}
        stretch
        value={current}
        onValueChange={(next) => {
          if (next === null || next === current) return;
          if (next === "path" && !canPath) return;
          set({ contour: next === "rect" ? null : next }, t("frontends.propertiesPanel.ops.contour"));
        }}
      >
        {CONTOURS.map((contour) => {
          const item = (
            <SegmentedControlItem
              key={contour}
              value={contour}
              data-contour={contour}
              {...(contour === "path" && !canPath ? { "aria-disabled": "true", "data-disabled": "", "aria-describedby": hintId } : {})}
            >
              {t(`frontends.propertiesPanel.contour.kinds.${contour}`)}
            </SegmentedControlItem>
          );
          return contour === "path" && !canPath ? (
            <Tooltip key={contour} content={t("frontends.propertiesPanel.contour.pathMissing")}>
              {item}
            </Tooltip>
          ) : (
            item
          );
        })}
      </SegmentedControl>
      {!canPath ? (
        <span id={hintId} className="sr-only">
          {t("frontends.propertiesPanel.contour.pathMissing")}
        </span>
      ) : null}
    </PropertyRow>
  );
}

export function EllipseNote() {
  const { t } = useTranslation();
  return <InlineNotice>{t("frontends.propertiesPanel.contour.ellipseNote")}</InlineNotice>;
}

const segmentCount = (d: string) => {
  try {
    return parsePath(d).length;
  } catch {
    return 0;
  }
};

export type ContourPathRowProps = {
  doc: Document;
  node: FrameNode;
  contourPath: ContourPath;
  set: SetProps;
  onError?: (message: string) => void;
};

/** What a path contour holds (a thumbnail, its segments and fill rule) and the way to replace it with a path on the canvas. */
export function ContourPathRow({ doc, node, contourPath, set, onError }: ContourPathRowProps) {
  const { t } = useTranslation();
  const pick = usePickNode();
  // The click on the canvas comes later: it reads the document and the frame as they are then.
  const latest = useRef({ doc, node });
  latest.current = { doc, node };
  // A pick still waiting when the row goes (another layer selected) would land on a frame no longer in view.
  const cancel = pick?.cancel;
  useEffect(() => () => cancel?.(), [cancel]);
  const [vx, vy, vw, vh] = contourPath.viewBox;
  const count = segmentCount(contourPath.d);
  const take = (id: string | null): boolean => {
    const { doc: now, node: frame } = latest.current;
    const source = id ? now.nodes[id] : undefined;
    if (!source || source.type !== "path" || id === frame.id) {
      onError?.(t("frontends.propertiesPanel.contour.notPath"));
      return false;
    }
    try {
      const next = contourPathFromPath(source, frame);
      set({ contour: "path", contourPath: next }, t("frontends.propertiesPanel.ops.contourPath"));
    } catch (e) {
      onError?.((e as Error).message);
    }
    return true;
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid="contour-path-row">
      <div className="flex min-w-0 items-center gap-2">
        <svg
          role="img"
          aria-label={t("frontends.propertiesPanel.contour.preview")}
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          preserveAspectRatio="xMidYMid meet"
          className="size-8 shrink-0 rounded-sm border border-line bg-bg p-1 text-fg"
        >
          <path d={contourPath.d} fill="currentColor" fillRule={contourPath.fillRule} />
        </svg>
        <span className="min-w-0 truncate text-xs text-muted">{t("frontends.propertiesPanel.contour.summary", { count, rule: contourPath.fillRule })}</span>
      </div>
      {pick ? (
        pick.active ? (
          <div className="flex items-center gap-2">
            <InlineNotice className="min-w-0 flex-1">{t("frontends.propertiesPanel.contour.picking")}</InlineNotice>
            <Button size="sm" variant="ghost" onClick={pick.cancel}>
              {t("frontends.propertiesPanel.contour.cancel")}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => pick.begin(take)}>
            {t("frontends.propertiesPanel.contour.replace")}
          </Button>
        )
      ) : null}
      <InlineNotice>{t("frontends.propertiesPanel.contour.pathLimits")}</InlineNotice>
    </div>
  );
}
