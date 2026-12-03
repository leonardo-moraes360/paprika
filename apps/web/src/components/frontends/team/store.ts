import { createRegion } from "../_shared";
import type { TeamRole } from "./types";

export type TeamDialog = "invite" | "join" | "keys" | "remove" | "leave" | "rotate" | "demote" | "handover";

export type TeamRegionState = {
  dialog: TeamDialog | null;
  returnTo: "keys" | null;
  memberId: string | null;
  /** The lower role that `demote` asks to confirm. */
  role: TeamRole | null;
};

export type TeamRegionActions = {
  open: (dialog: TeamDialog, memberId?: string, role?: TeamRole) => void;
  close: () => void;
};

export const initialTeamState: TeamRegionState = { dialog: null, returnTo: null, memberId: null, role: null };

export const TeamRegion = createRegion<TeamRegionState, TeamRegionActions>("Team", ({ setState }) => ({
  open: (dialog, memberId, role) =>
    setState((s) => ({ dialog, memberId: memberId ?? null, role: role ?? null, returnTo: s.dialog === "keys" && dialog !== "invite" && dialog !== "join" ? "keys" : null })),
  close: () => setState((s) => ({ dialog: s.returnTo, returnTo: null, memberId: null, role: null })),
}));
