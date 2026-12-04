import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { api, jsonRequest } from "../api";
import { useLiveClient } from "../live/hooks";
import { createRefreshThrottle, librariesKey, refreshWorkspaces, type PreviewShape } from "./workspaces";

/** `GET /api/libraries` rows (`LibraryInfo` in `server/internal/server/libraries.go`). */
export type ServerLibrary = {
  id: string;
  name: string;
  description: string;
  components: number;
  version: number;
  publishedAt: number;
  unpublishedChanges: boolean;
  loadedBy: number;
  loaded: boolean;
  loadedVersion: number;
  updatedAt: number;
  active: boolean;
  archived: boolean;
  cover: string | null;
  preview: PreviewShape[];
};

export type ServerComponentChange = { key: string; name: string };

/** `LibrarySummary`: what changed in a library since its last published version. */
export type ServerLibrarySummary = {
  added: ServerComponentChange[];
  changed: ServerComponentChange[];
  removed: ServerComponentChange[];
  tokensChanged: string[];
  rulesChanged: boolean;
};

/** `GET /api/libraries/:id/publish`: what publishing now would send out (`ready` is false while no component is shared). */
export type ServerPublishPreview = {
  publish: { libraryId: string; version: number; dryRun: boolean; summary: ServerLibrarySummary; components: number; notComponents?: ServerComponentChange[] };
  ready: boolean;
};

export { librariesKey };

export const librariesQuery = () =>
  queryOptions({
    queryKey: librariesKey,
    queryFn: async ({ signal }): Promise<ServerLibrary[]> => (await api<{ libraries?: ServerLibrary[] }>("/api/libraries?includeArchived=1", { signal })).libraries ?? [],
  });

export const useLibraries = () => useQuery(librariesQuery());

/** The library with this id, or `null` when the document is a workspace (read from the list, which the overview has already fetched). */
export const useLibrary = (id: string | null) =>
  useQuery({ ...librariesQuery(), enabled: id !== null, select: (list: ServerLibrary[]) => list.find((library) => library.id === id) ?? null });

export const libraryPublishQuery = (id: string) =>
  queryOptions({
    queryKey: [...librariesKey, id, "publish"] as const,
    queryFn: ({ signal }) => api<ServerPublishPreview>(`/api/libraries/${encodeURIComponent(id)}/publish`, { signal }),
  });

export const useLibraryPublishPreview = (id: string | null) => useQuery({ ...libraryPublishQuery(id ?? ""), enabled: id !== null });

export function createLibraryActions(client: QueryClient) {
  return {
    create: async (name: string) => {
      try {
        return (await api<{ library: ServerLibrary }>("/api/libraries", jsonRequest("POST", { name }))).library;
      } finally {
        void refreshWorkspaces(client);
      }
    },
    publish: async (id: string, notes: string) => {
      try {
        return (await api<{ publish: ServerPublishPreview["publish"] }>(`/api/libraries/${encodeURIComponent(id)}/publish`, jsonRequest("POST", { notes }))).publish;
      } finally {
        void refreshWorkspaces(client);
      }
    },
  };
}

export type LibraryActions = ReturnType<typeof createLibraryActions>;

export function useLibraryActions(): LibraryActions {
  const client = useQueryClient();
  return useMemo(() => createLibraryActions(client), [client]);
}

/** How often an open library recounts its changes while it is edited. */
export const libraryRecountMs = 1500;

/**
 * While a library is open (`id`), recounts what changed since its last version as its document moves: the preview
 * and the list row are refetched at most every `libraryRecountMs`, and at once after a publish by anyone
 * (`workspaceOp`). Subscribes to the store itself, so a stream of deltas re-renders nothing.
 */
export function useLibraryFollow(id: string | null) {
  const live = useLiveClient();
  const queries = useQueryClient();
  useEffect(() => {
    if (id === null) return;
    const refresh = () => {
      void queries.invalidateQueries({ queryKey: libraryPublishQuery(id).queryKey });
      void queries.invalidateQueries({ queryKey: librariesQuery().queryKey, exact: true });
    };
    const throttle = createRefreshThrottle(refresh, libraryRecountMs);
    let version = live.store.state.version;
    const stopStore = live.store.subscribe(() => {
      const { doc, version: next } = live.store.state;
      if (doc?.id !== id || next === version) return;
      version = next;
      throttle.request();
    });
    const stopEvents = live.subscribe((event) => {
      if (event.type === "workspaceOp" && event.op.workspaceId === id) throttle.now();
    });
    return () => {
      stopStore.unsubscribe();
      stopEvents();
      throttle.cancel();
    };
  }, [id, live, queries]);
}
