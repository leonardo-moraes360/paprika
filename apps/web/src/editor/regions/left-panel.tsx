import { useId, useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import {
  SectionDivider,
  sectionMinSize,
  sectionSizeVar,
  stackPlan,
} from "@/components/ui/section-divider";
import { booleanCodec, type PersistedCodec } from "@/lib/persist";
import { usePersistedState } from "@/lib/use-persisted-state";
import { usePlacedOpen, useReorderMotion } from "@/lib/use-reorder-motion";
import { cn } from "@/lib/utils";
import { RegionProfiler } from "@/perf";
import { Layers } from "./layers";
import { Libraries } from "./libraries";
import { Pages } from "./pages";

const sizeCodec: PersistedCodec<number | null> = {
  parse: (raw) =>
    /^\d+(\.\d+)?$/.test(raw.trim()) && Number(raw) > 0 ? Number(raw) : null,
  serialize: (value) => (value === null ? "" : String(value)),
};

export function LeftPanel() {
  const { t } = useTranslation();
  const [pagesOpen, setPagesOpen] = usePersistedState(
    "pages.open",
    true,
    booleanCodec,
  );
  const [layersOpen, setLayersOpen] = usePersistedState(
    "layers.open",
    true,
    booleanCodec,
  );
  const [librariesOpen, setLibrariesOpen] = usePersistedState(
    "libraries.open",
    false,
    booleanCodec,
  );
  const [pagesSize, setPagesSize] = usePersistedState(
    "pages.size",
    null,
    sizeCodec,
  );
  const root = useRef<HTMLDivElement>(null);
  const prefix = useId();
  const pagesId = `${prefix}pages`;
  const layersId = `${prefix}layers`;
  const pagesPlaced = usePlacedOpen(pagesOpen);
  const layersPlaced = usePlacedOpen(layersOpen);
  const pagesFirst = pagesPlaced || !layersPlaced;
  const bothOpen = pagesOpen && layersOpen;
  const sized = bothOpen && pagesSize !== null;
  useReorderMotion(root, pagesFirst ? "pages|layers" : "layers|pages");

  const begin = () => {
    const pages = root.current?.ownerDocument.getElementById(pagesId);
    const panel = root.current;
    if (!pages || !panel) return null;
    const box = pages.getBoundingClientRect();
    return stackPlan(
      {
        id: pagesId,
        height: box.height,
        min: Math.min(sectionMinSize, box.height),
      },
      [],
      panel.getBoundingClientRect().bottom - box.top - sectionMinSize,
    );
  };

  const pages = (
    <div
      key="pages"
      id={pagesId}
      data-motion-key="pages"
      data-sized={sized ? "" : undefined}
      style={
        sized
          ? ({ [sectionSizeVar]: `${pagesSize}px` } as CSSProperties)
          : undefined
      }
      className={cn(
        "group/section flex min-h-0 shrink-0 flex-col data-sized:h-(--section-size)",
        pagesOpen && !layersOpen && "flex-1",
      )}
    >
      <RegionProfiler id="pages">
        <Pages
          open={pagesOpen}
          onOpenChange={setPagesOpen}
          fill={pagesOpen && !layersOpen}
          headingId={`${pagesId}-title`}
        />
      </RegionProfiler>
    </div>
  );
  const layers = (
    <div
      key="layers"
      data-motion-key="layers"
      className={cn(
        "flex min-h-0 flex-col",
        layersOpen ? "flex-1" : "shrink-0",
      )}
    >
      <RegionProfiler id="layers">
        <Layers
          open={layersOpen}
          onOpenChange={setLayersOpen}
          headingId={`${layersId}-title`}
        />
      </RegionProfiler>
    </div>
  );
  const divider = bothOpen ? (
    <SectionDivider
      key="divider"
      id={`${prefix}divider`}
      controls={pagesId}
      aria-label={t("app.shell.resizeSection")}
      aria-labelledby={`${prefix}divider ${pagesId}-title`}
      begin={begin}
      onSizesCommit={(sizes) => setPagesSize(sizes[pagesId] ?? null)}
      onReset={() => setPagesSize(null)}
    />
  ) : null;

  const libraries = (
    <div key="libraries" className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-t border-line">
      <RegionProfiler id="libraries">
        <Libraries
          open={librariesOpen}
          onOpenChange={setLibrariesOpen}
          headingId={`${prefix}libraries-title`}
        />
      </RegionProfiler>
    </div>
  );

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      {pagesFirst ? [pages, divider, layers] : [layers, pages]}
      {libraries}
    </div>
  );
}
