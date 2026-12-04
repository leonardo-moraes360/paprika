import { useQueries } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LibrariesPanel, type ComponentEntry } from "@/components/frontends/libraries-panel";
import { LibraryLoadDialog, type ConflictPolicy, type LoadConflict } from "@/components/frontends/library-load";
import { toComponentGroups, toLoadableLibraries } from "@/adapters/libraries";
import { errorText } from "@/data/api";
import { useLive } from "@/data/live";
import { libraryLoadPreviewQuery, useComponents, useLibraryActions, useWorkspaceLibraries } from "@/data/queries/libraries";
import { showStatusToast } from "@/lib/notify";
import { useInsertComponent } from "../use-insert-component";

/** How long the search waits after the last key before asking the server. */
export const componentSearchDelayMs = 250;

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export type LibrariesProps = { open: boolean; onOpenChange: (open: boolean) => void; headingId?: string };

/**
 * The Libraries section of the left panel (ADR 0007): the components of the libraries loaded here and of this
 * workspace, and "Load library…". A click inserts an instance on the page in view; dragging a row onto the canvas
 * places it there (the canvas reads the drop). Nothing is fetched while the section is closed.
 */
export function Libraries({ open, onOpenChange, headingId }: LibrariesProps) {
  const { t } = useTranslation();
  const workspaceId = useLive((s) => s.doc?.id ?? null);
  const [query, setQuery] = useState("");
  const [loadOpen, setLoadOpen] = useState(false);
  const search = useDebounced(query, componentSearchDelayMs);
  const libraries = useWorkspaceLibraries(open || loadOpen ? workspaceId : null);
  const components = useComponents(workspaceId, search.trim(), open);
  const insert = useInsertComponent();

  const groups = useMemo(() => toComponentGroups(components.data ?? [], libraries.data ?? [], t("app.libraries.local")), [components.data, libraries.data, t]);
  const noLibraries = libraries.isSuccess && !libraries.data.some((library) => library.loaded);
  const onInsert = useCallback((entry: ComponentEntry) => void insert({ componentId: entry.key, ...(entry.libraryId ? { libraryId: entry.libraryId } : {}) }), [insert]);
  const onLoadLibrary = useCallback(() => setLoadOpen(true), []);
  const error = components.isError ? errorText(components.error) : libraries.isError ? errorText(libraries.error) : undefined;

  return (
    <>
      <LibrariesPanel
        open={open}
        onOpenChange={onOpenChange}
        headingId={headingId}
        query={query}
        onQueryChange={setQuery}
        groups={groups}
        loading={components.isPending || libraries.isPending}
        error={error}
        noLibraries={noLibraries}
        onLoadLibrary={onLoadLibrary}
        onInsert={onInsert}
      />
      {workspaceId !== null ? <LoadLibrary open={loadOpen} onOpenChange={setLoadOpen} workspaceId={workspaceId} /> : null}
    </>
  );
}

/** "Load library…": the libraries of the server, the token conflicts of the ones ticked and the policy that resolves them. */
function LoadLibrary({ open, onOpenChange, workspaceId }: { open: boolean; onOpenChange: (open: boolean) => void; workspaceId: string }) {
  const { t } = useTranslation();
  const libraries = useWorkspaceLibraries(open ? workspaceId : null);
  const actions = useLibraryActions();
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const previews = useQueries({ queries: selected.map((id) => ({ ...libraryLoadPreviewQuery(id, workspaceId), enabled: open })) });
  const names = useMemo(() => new Map((libraries.data ?? []).map((library) => [library.id, library.name])), [libraries.data]);
  const conflicts: LoadConflict[] = previews.flatMap((preview, i) => (preview.data?.conflicts ?? []).map((c) => ({ token: c.token, library: names.get(selected[i] as string) ?? "" })));
  const conflictsLoading = previews.some((preview) => preview.isPending);
  const loadable = useMemo(() => toLoadableLibraries(libraries.data ?? [], workspaceId), [libraries.data, workspaceId]);

  const change = useCallback(
    (next: boolean) => {
      if (!next) {
        setSelected([]);
        setError(undefined);
      }
      onOpenChange(next);
    },
    [onOpenChange],
  );
  const load = useCallback(
    (ids: string[], policy: ConflictPolicy | undefined) => {
      setPending(true);
      setError(undefined);
      void (async () => {
        try {
          for (const id of ids) await actions.load(id, workspaceId, policy);
          onOpenChange(false);
          setSelected([]);
          showStatusToast({ status: "success", title: t("app.libraries.loaded", { count: ids.length }) });
        } catch (e) {
          setError(errorText(e));
        } finally {
          setPending(false);
        }
      })();
    },
    [actions, workspaceId, onOpenChange, t],
  );

  return (
    <LibraryLoadDialog
      open={open}
      onOpenChange={change}
      libraries={loadable}
      loading={libraries.isPending}
      loadError={libraries.isError ? errorText(libraries.error) : undefined}
      selected={selected}
      onSelectedChange={setSelected}
      conflicts={conflicts}
      conflictsLoading={conflictsLoading}
      error={error}
      pending={pending}
      onLoad={load}
    />
  );
}
