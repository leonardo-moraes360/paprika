import type { CommunityStatus } from "@/components/frontends/overview";
import type { CommunityFeatureSummary } from "@/components/frontends/settings";
import type { FederationInfo, PublishableLibrary } from "@/components/frontends/community";
import type { CommunityState } from "@/data/queries/community";
import type { ServerLibrary } from "@/data/queries/libraries";

/** The sidebar state of Explore and Federations: "soon" without a community state (an older server). Explore stays "soon" until its screens exist (PAP-A-174). */
export function toCommunityStatus(state: CommunityState | undefined): { explore: CommunityStatus; federation: CommunityStatus } {
  const status = (f: { on: boolean; locked: boolean } | undefined): CommunityStatus => (!f ? "soon" : f.locked ? "locked" : f.on ? "on" : "off");
  return { explore: "soon", federation: status(state?.federation) };
}

/** Settings > Community: the federation card (Explore joins with PAP-A-174). */
export function toCommunitySummary(state: CommunityState): { federation: CommunityFeatureSummary } {
  const f = state.federation;
  return { federation: { on: f.on, locked: f.locked, canChange: f.canChange, consent: f.consent, listening: f.listening } };
}

export function toFederationInfo(state: CommunityState): FederationInfo {
  const f = state.federation;
  return {
    on: f.on,
    locked: f.locked,
    version: f.version,
    consent: f.consent,
    canChange: f.canChange,
    listening: f.listening ?? "",
    publicUrl: f.publicUrl ?? "",
    published: f.published ?? [],
    following: f.following ?? [],
    blocks: f.blocks ?? [],
    queued: f.queued ?? 0,
  };
}

/** The local libraries that can be published outside: not archived, not from outside. */
export function toPublishableLibraries(libraries: readonly ServerLibrary[]): PublishableLibrary[] {
  return libraries.filter((library) => !library.archived && !library.readOnly).map((library) => ({ id: library.id, name: library.name, version: library.version }));
}
