import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { api, jsonRequest } from "../api";
import { librariesKey } from "./libraries";

/** Who turned a feature on, when, and which version of the consent text (`consentOut` in `community_http.go`). */
export type CommunityConsent = { by: string; at: number; version: number; current: boolean };

type FeatureState = {
  on: boolean;
  locked: boolean;
  /** The version of the consent text in force: the consent screen sends it back. */
  version: number;
  consent: CommunityConsent | null;
  /** False for a member who is not a team admin: the switches are read only. */
  canChange: boolean;
};

export type PublishedOutside = {
  libraryId: string;
  name: string;
  handle: string;
  license: string;
  author: string;
  publishedAt: number;
  withdrawnAt?: number;
  followers: number;
};

export type FollowedOutside = {
  actor: string;
  acct: string;
  state: string;
  libraryId?: string;
  lastVersion: number;
  lastError?: string;
  polledAt?: number;
  withdrawnAt?: number;
};

export type FederationBlockEntry = { kind: "domain" | "actor"; value: string; at: number };

/** `GET /api/community` (`communityEnv.state` in `server/internal/server/community_http.go`, ADR 0020 section 7). */
export type CommunityState = {
  explore: FeatureState & { running: boolean; neighbors: number };
  federation: FeatureState & {
    listening: string;
    publicUrl: string;
    published: PublishedOutside[];
    following: FollowedOutside[];
    blocks: FederationBlockEntry[];
    queued: number;
  };
};

export type CommunityFeature = "explore" | "federation";

export const communityKey = ["community"] as const;

export const communityQuery = () =>
  queryOptions({
    queryKey: communityKey,
    queryFn: async ({ signal }) => {
      const state = await api<Partial<CommunityState> | null>("/api/community", { signal });
      // An older server (or a test double) answers something else: no community state, so the items stay "soon".
      if (!state || typeof state.explore !== "object" || typeof state.federation !== "object" || !state.explore || !state.federation) throw new Error("no community state");
      return state as CommunityState;
    },
    staleTime: 30 * 1000,
    retry: false,
  });

export const useCommunity = (enabled = true) => useQuery({ ...communityQuery(), enabled });

/** The community commands; the ones that answer the new state replace the cached one. */
export function useCommunityActions() {
  const client = useQueryClient();
  return useMemo(() => {
    const store = (state: CommunityState) => {
      client.setQueryData(communityKey, state);
      return state;
    };
    const refresh = () => client.invalidateQueries({ queryKey: communityKey });
    return {
      consent: async (feature: CommunityFeature, version: number) =>
        store(await api<CommunityState>(`/api/community/${feature}/consent`, jsonRequest("POST", { version, understood: true }))),
      turnOff: async (feature: CommunityFeature) => store(await api<CommunityState>(`/api/community/${feature}/off`, jsonRequest("POST"))),
      follow: async (acct: string) => {
        const res = await api<{ following: FollowedOutside; versions: number }>("/api/federation/follow", jsonRequest("POST", { acct }));
        await Promise.all([refresh(), client.invalidateQueries({ queryKey: librariesKey })]);
        return res;
      },
      unfollow: async (actor: string) => store(await api<CommunityState>("/api/federation/unfollow", jsonRequest("POST", { actor }))),
      poll: async (actor: string) => {
        const res = await api<{ versions: number }>("/api/federation/poll", jsonRequest("POST", { actor }));
        await Promise.all([refresh(), client.invalidateQueries({ queryKey: librariesKey })]);
        return res;
      },
      publish: async (libraryId: string, handle: string, license: string, author: string) =>
        store(await api<CommunityState>("/api/federation/publish", jsonRequest("POST", { libraryId, handle, license, author }))),
      withdraw: async (libraryId: string) => store(await api<CommunityState>("/api/federation/withdraw", jsonRequest("POST", { libraryId }))),
      block: async (kind: "domain" | "actor", value: string) => store(await api<CommunityState>("/api/federation/block", jsonRequest("POST", { kind, value }))),
      unblock: async (kind: "domain" | "actor", value: string) => store(await api<CommunityState>("/api/federation/unblock", jsonRequest("POST", { kind, value }))),
    };
  }, [client]);
}
