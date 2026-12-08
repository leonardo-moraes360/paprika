import { describe, expect, it } from "vitest";
import type { CommunityState } from "@/data/queries/community";
import { toCommunityStatus, toCommunitySummary, toFederationInfo, toPublishableLibraries } from "./community";

const feature = { on: false, locked: false, version: 2, consent: null, canChange: true };
const state: CommunityState = {
  explore: { ...feature, version: 1, running: false, neighbors: 0 },
  federation: { ...feature, on: true, listening: "127.0.0.1:4778", publicUrl: "https://p.example", published: [], following: [], blocks: [], queued: 3 },
};

describe("community adapters", () => {
  it("says soon without a state, and locked, on or off with one", () => {
    expect(toCommunityStatus(undefined)).toEqual({ explore: "soon", federation: "soon" });
    expect(toCommunityStatus(state)).toEqual({ explore: "soon", federation: "on" });
    expect(toCommunityStatus({ ...state, federation: { ...state.federation, locked: true } }).federation).toBe("locked");
  });

  it("maps the federation state for the page and the settings card", () => {
    expect(toFederationInfo(state)).toMatchObject({ on: true, listening: "127.0.0.1:4778", queued: 3, following: [] });
    expect(toCommunitySummary(state)).toEqual({ federation: { on: true, locked: false, canChange: true, consent: null, listening: "127.0.0.1:4778" } });
  });

  it("offers only local libraries that are not archived", () => {
    const base = { description: "", components: 1, publishedAt: 0, unpublishedChanges: false, loadedBy: 0, loaded: false, loadedVersion: 0, updatedAt: 0, active: false, cover: null, preview: [] };
    const libs = toPublishableLibraries([
      { ...base, id: "a", name: "A", version: 2, archived: false },
      { ...base, id: "b", name: "B", version: 1, archived: true },
      { ...base, id: "c", name: "C", version: 1, archived: false, readOnly: true },
    ]);
    expect(libs).toEqual([{ id: "a", name: "A", version: 2 }]);
  });
});
