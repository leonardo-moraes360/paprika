import { describe, expect, it } from "vitest";
import type { ServerLibrary, ServerLibrarySummary } from "@/data/queries/libraries";
import { libraryChangeCount, toLibraryChanges, toLibraryEntry } from "./libraries";

const summary: ServerLibrarySummary = {
  added: [{ key: "a", name: "Date field" }],
  changed: [{ key: "b", name: "" }],
  removed: [{ key: "c", name: "Old label" }],
  tokensChanged: ["red.strong"],
  rulesChanged: true,
};

describe("libraries adapter", () => {
  it("lists the changes in order (components, tokens, rules), naming a nameless component by its key", () => {
    expect(toLibraryChanges(summary)).toEqual([
      { kind: "added", name: "Date field" },
      { kind: "changed", name: "b" },
      { kind: "removed", name: "Old label" },
      { kind: "token", name: "red.strong" },
      { kind: "rules" },
    ]);
    expect(toLibraryChanges(summary)).toBe(toLibraryChanges(summary));
    expect(libraryChangeCount(summary)).toBe(5);
    expect(libraryChangeCount({ added: [], changed: [], removed: [], tokensChanged: [], rulesChanged: false })).toBe(0);
  });

  it("gives the same overview entry for the same server row", () => {
    const row = { id: "l", name: "Brand", description: "", components: 2, version: 1, publishedAt: 1, unpublishedChanges: false, loadedBy: 0, loaded: false, loadedVersion: 0, updatedAt: 1, active: false, archived: false, cover: null, preview: [] } satisfies ServerLibrary;
    expect(toLibraryEntry(row)).toBe(toLibraryEntry(row));
    expect(toLibraryEntry(row)).toMatchObject({ id: "l", name: "Brand", version: 1 });
  });
});
