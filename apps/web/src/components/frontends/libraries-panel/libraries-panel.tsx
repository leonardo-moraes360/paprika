import { Component, Plus } from "lucide-react";
import { memo, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchField } from "@/components/ui/search-field";
import { SectionHeader } from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, focusRing } from "@/lib/utils";
import { writeComponentDrag } from "../_shared";
import type { ComponentEntry, LibrariesPanelProps } from "./types";

const Row = memo(function Row({ entry, onInsert }: { entry: ComponentEntry; onInsert: (entry: ComponentEntry) => void }) {
  const { t } = useTranslation();
  const onDragStart = (event: DragEvent) => writeComponentDrag(event.dataTransfer, { componentId: entry.key, ...(entry.libraryId ? { libraryId: entry.libraryId } : {}) });
  return (
    <li>
      <button
        type="button"
        draggable
        onDragStart={onDragStart}
        onClick={() => onInsert(entry)}
        aria-label={t("frontends.librariesPanel.insert", { name: entry.name })}
        data-component-key={entry.key}
        className={cn("flex w-full cursor-grab items-center gap-2.5 rounded-sm px-2 py-1.5 text-start hover:bg-surface active:cursor-grabbing", focusRing)}
      >
        <Component aria-hidden="true" className="size-4 shrink-0 text-select" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-fg">{entry.name}</span>
          {entry.detail ? <span className="truncate text-xs text-muted">{entry.detail}</span> : null}
        </span>
      </button>
    </li>
  );
});

/** "Bibliotecas" (ADR 0007, board 3): the components of the loaded libraries and of this workspace, searchable; click or drag one onto the canvas to place an instance. */
export function LibrariesPanel({ open, onOpenChange, headingId, query, onQueryChange, groups, loading, error, noLibraries, onLoadLibrary, onInsert, onReviewUpdate, className }: LibrariesPanelProps) {
  const { t } = useTranslation();
  const empty = groups.every((group) => group.items.length === 0);
  return (
    <SectionHeader
      className={cn("flex min-h-0 flex-col", className)}
      panelClassName="flex min-h-0 flex-col"
      headingId={headingId}
      title={t("frontends.librariesPanel.title")}
      headingLevel={2}
      open={open}
      onOpenChange={onOpenChange}
      actions={
        <Tooltip content={t("frontends.librariesPanel.load")} side="bottom">
          <IconButton size="xs" aria-label={t("frontends.librariesPanel.load")} onClick={onLoadLibrary}>
            <Plus aria-hidden="true" />
          </IconButton>
        </Tooltip>
      }
    >
      <div className="px-2 pb-2">
        <SearchField
          aria-label={t("frontends.librariesPanel.search")}
          placeholder={t("frontends.librariesPanel.search")}
          clearLabel={t("frontends.librariesPanel.clear")}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
      </div>
      <ScrollArea className="max-h-72 min-h-0" viewportClassName="max-h-[inherit]">
        {error ? (
          <InlineNotice tone="error" className="px-3 pb-2">
            {error}
          </InlineNotice>
        ) : loading && empty ? (
          <div className="flex flex-col gap-2 px-3 pb-2" aria-busy="true">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : (
          <div className="flex flex-col gap-1 pe-3.5 pb-2 ps-2">
            {groups.map((group) =>
              group.items.length === 0 ? null : (
                <section key={group.id} aria-label={group.title}>
                  <div className="flex items-center gap-2 px-2 pt-1.5 pb-1">
                    <h3 className="min-w-0 flex-1 truncate text-xs font-bold tracking-[0.8px] text-muted uppercase">{group.title}</h3>
                    {group.update !== undefined && onReviewUpdate ? (
                      <Button variant="secondary" size="sm" pendingAnnouncement={t("common.working")} className="h-6 shrink-0 px-2 text-xs" onClick={() => onReviewUpdate(group.id)}>
                        {t("frontends.librariesPanel.update", { version: group.update })}
                      </Button>
                    ) : null}
                  </div>
                  <ul className="flex flex-col gap-0.5">
                    {group.items.map((entry) => (
                      <Row key={`${entry.libraryId ?? ""}:${entry.key}`} entry={entry} onInsert={onInsert} />
                    ))}
                  </ul>
                </section>
              ),
            )}
            {empty ? <p className="px-2 py-1 text-sm text-muted">{query.trim() ? t("frontends.librariesPanel.noMatch") : t("frontends.librariesPanel.empty")}</p> : null}
            {noLibraries && !query.trim() ? (
              <Button variant="secondary" size="sm" pendingAnnouncement={t("common.working")} className="mx-2 mt-1 self-start" onClick={onLoadLibrary}>
                {t("frontends.librariesPanel.loadEllipsis")}
              </Button>
            ) : null}
          </div>
        )}
      </ScrollArea>
      <p className="px-3.5 pb-2 text-xs text-muted">{t("frontends.librariesPanel.hint")}</p>
    </SectionHeader>
  );
}
