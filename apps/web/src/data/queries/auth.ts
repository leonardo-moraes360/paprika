import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { api, jsonRequest } from "../api";

/** `GET /api/auth/state` (`login.stateBody` in `server/internal/server/login.go`); `{login: false}` when the server runs without `--login`. */
export type AuthState =
  | { login: false }
  | {
      login: true;
      state: "setup" | "locked" | "unlocked";
      authenticated: boolean;
      setup?: { claimed: boolean; expired: boolean; mine?: boolean; from?: string; expiresAt?: string; pending: boolean; minPassword: number };
      recoveryCodesLeft?: number;
      profile?: { name: string };
    };

export type UnlockResult = { state: "unlocked"; recoveryCodesLeft: number };

export const authKey = ["auth", "state"] as const;

export const authStateQuery = () =>
  queryOptions({
    queryKey: authKey,
    queryFn: ({ signal }) => api<AuthState>("/api/auth/state", { signal }),
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

export const useAuthState = () => useQuery(authStateQuery());

/** The first setup and the unlock. A success that opens the app drops every other cached answer: they were 423s or 401s. */
export function useAuthActions() {
  const client = useQueryClient();
  return useMemo(() => {
    const opened = async (result: UnlockResult) => {
      await client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
      await client.invalidateQueries({ queryKey: authKey });
      return result;
    };
    return {
      setup: (name: string, password: string) => api<{ codes: string[] }>("/api/auth/setup", jsonRequest("POST", { name, password })),
      confirm: async (code: string) => opened(await api<UnlockResult>("/api/auth/setup/confirm", jsonRequest("POST", { code }))),
      unlock: async (password: string) => opened(await api<UnlockResult>("/api/auth/unlock", jsonRequest("POST", { password }))),
      unlockWithCode: async (code: string, newPassword: string) =>
        opened(await api<UnlockResult>("/api/auth/unlock", jsonRequest("POST", { code, newPassword }))),
      refresh: () => client.invalidateQueries({ queryKey: authKey }),
    };
  }, [client]);
}
