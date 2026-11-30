import { gridGeometry, ignoresLayout, type FrameNode, type GridGeometry, type Layout } from "@paprika/core";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MeasureLabel } from "@/components/ui/measure-label";
import { withPatch } from "../preview-node";
import { useCanvasState } from "../region";
import { useCanvasRuntime } from "../runtime";
import type { CanvasRuntime } from "../types";
import { placeBox } from "./place";
import { useDocVersion } from "./use-doc-version";

type GridFrame = FrameNode & { layout: Layout };

type Model = { geo: GridGeometry; child: { id: string; columnAuto: boolean; rowAuto: boolean } | null };

const unit = "calc(1px / var(--view-zoom, 1))";
const screen = (n: number) => `calc(${n}px / var(--view-zoom, 1))`;
const DASH = { borderWidth: unit, borderStyle: "dashed" } as const;
const LABEL = "absolute rounded-sm border border-line bg-panel px-1 text-xs leading-4 font-semibold whitespace-nowrap text-muted tabular-nums";
const ANCHOR = { transform: "scale(calc(1 / var(--view-zoom, 1)))" } as const;

function Anchor({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="absolute size-0 origin-top-left" style={{ left: x, top: y, ...ANCHOR }}>
      {children}
    </div>
  );
}

function gridTarget(rt: CanvasRuntime, id: string): { frame: GridFrame; child: string | null } | null {
  const doc = rt.doc();
  const node = doc.nodes[id];
  if (!node || node.type === "page") return null;
  const shown = (n: GridFrame) => {
    const patch = rt.store.state.preview[n.id];
    return patch ? (withPatch(n, patch) as GridFrame) : n;
  };
  if (node.type === "frame" && node.layout?.mode === "grid") return { frame: shown(node as GridFrame), child: null };
  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  if (parent?.type === "frame" && parent.layout?.mode === "grid" && node.type !== "connector" && !ignoresLayout(node)) return { frame: shown(parent as GridFrame), child: node.id };
  return null;
}

const sameModel = (a: Model | null, b: Model | null) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export function GridTracks() {
  const select = useCanvasState((s) => s.tool === "select");
  return select ? <GridTracksShown /> : null;
}

function GridTracksShown() {
  const rt = useCanvasRuntime();
  const { t } = useTranslation();
  const id = useCanvasState((s) => (s.selection.length === 1 ? s.selection[0]! : null));
  const target = useCanvasState((s) => (id === null ? undefined : s.preview[id]));
  const version = useDocVersion();
  const box = useRef<HTMLDivElement>(null);
  const [model, setModel] = useState<Model | null>(null);
  const held = useRef<Model | null>(null);

  useLayoutEffect(() => {
    const found = id ? gridTarget(rt, id) : null;
    const outer = found ? rt.measure(found.frame.id) : null;
    let next: Model | null = null;
    if (found && outer) {
      const geo = gridGeometry(rt.doc(), found.frame.id, { width: outer.width, height: outer.height }, found.frame);
      const childNode = found.child ? rt.doc().nodes[found.child] : undefined;
      const place = (key: "gridColumn" | "gridRow") => (childNode && key in childNode ? (childNode as { gridColumn?: { start?: number }; gridRow?: { start?: number } })[key] : undefined);
      if (geo && (!found.child || geo.areas[found.child])) {
        next = { geo, child: found.child ? { id: found.child, columnAuto: place("gridColumn")?.start === undefined, rowAuto: place("gridRow")?.start === undefined } : null };
      }
    }
    placeBox(box.current, next ? outer : null);
    if (sameModel(held.current, next)) return;
    held.current = next;
    setModel(next);
  }, [rt, id, target, version, model === null]);

  if (!id || !model) return null;
  const { geo, child } = model;
  const area = child ? geo.areas[child.id] : undefined;
  const span = (tracks: GridGeometry["columns"], from: number, count: number) => {
    const a = tracks[from - 1];
    const b = tracks[Math.min(tracks.length, from + count - 1) - 1];
    return a && b ? { start: a.start, size: b.start + b.size - a.start } : null;
  };
  const areaX = area ? span(geo.columns, area.column, area.columnSpan) : null;
  const areaY = area ? span(geo.rows, area.row, area.rowSpan) : null;
  return (
    <div ref={box} data-testid="grid-tracks" className="pointer-events-none absolute hidden" style={{ transformOrigin: "center" }}>
      {geo.rows.map((r, ri) =>
        geo.columns.map((c, ci) => (
          <div
            key={`${ri}-${ci}`}
            data-grid-cell={`${ri + 1}-${ci + 1}`}
            className={child ? "absolute border-select-brand/40" : "absolute border-select-brand/80"}
            style={{ left: c.start, top: r.start, width: c.size, height: r.size, ...DASH }}
          />
        )),
      )}
      {child && areaX && areaY && area ? (
        <>
          <div
            data-testid="grid-area"
            className="absolute bg-select-brand/20"
            style={{ left: areaX.start, top: areaY.start, width: areaX.size, height: areaY.size, outline: `${screen(1.5)} solid var(--color-select-brand)` }}
          />
          <Anchor x={areaX.start} y={areaY.start}>
          <MeasureLabel data-testid="grid-area-label" className="absolute bottom-1.5 left-0 bg-select-brand text-on-select-brand">
            {t("frontends.canvas.vector.gridArea", {
              column: child.columnAuto ? t("frontends.canvas.vector.gridAuto") : area.column,
              columnSpan: area.columnSpan,
              row: child.rowAuto ? t("frontends.canvas.vector.gridAuto") : area.row,
              rowSpan: area.rowSpan,
            })}
          </MeasureLabel>
          </Anchor>
        </>
      ) : null}
      {child
        ? null
        : geo.columns.map((c, i) => (
            <Anchor key={`c${i}`} x={c.start + c.size / 2} y={0}>
              <span data-grid-label={`column-${i + 1}`} className={LABEL + " bottom-2 -translate-x-1/2"}>
                {c.label}
              </span>
            </Anchor>
          ))}
      {child
        ? null
        : geo.rows.map((r, i) => (
            <Anchor key={`r${i}`} x={0} y={r.start + r.size / 2}>
              <span data-grid-label={`row-${i + 1}`} className={LABEL + " right-2 -translate-y-1/2"}>
                {r.label}
              </span>
            </Anchor>
          ))}
    </div>
  );
}
