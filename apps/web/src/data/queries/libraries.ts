import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { api, jsonRequest } from "../api";
import { librariesKey, refreshWorkspaces, type PreviewShape } from "./workspaces";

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

export { librariesKey };

export const librariesQuery = () =>
  queryOptions({
    queryKey: librariesKey,
    queryFn: async ({ signal }): Promise<ServerLibrary[]> => (await api<{ libraries?: ServerLibrary[] }>("/api/libraries?includeArchived=1", { signal })).libraries ?? [],
  });

export const useLibraries = () => useQuery(librariesQuery());

export function createLibraryActions(client: QueryClient) {
  return {
    create: async (name: string) => {
      try {
        return (await api<{ library: ServerLibrary }>("/api/libraries", jsonRequest("POST", { name }))).library;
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
