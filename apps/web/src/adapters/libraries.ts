import type { LibraryChange } from "@/components/frontends/library-publish";
import type { LibraryEntry } from "@/components/frontends/overview";
import type { ServerLibrary, ServerLibrarySummary } from "@/data/queries/libraries";

const entries = new WeakMap<ServerLibrary, LibraryEntry>();

/** Server row to overview entry; the same server object gives the same entry, so an unchanged row does not re-render its card. */
export function toLibraryEntry(library: ServerLibrary): LibraryEntry {
  let entry = entries.get(library);
  if (!entry) {
    entry = {
      id: library.id,
      name: library.name,
      description: library.description,
      components: library.components,
      version: library.version,
      unpublishedChanges: library.unpublishedChanges,
      loadedBy: library.loadedBy,
      updatedAt: library.updatedAt,
      archived: library.archived,
      cover: library.cover,
    };
    entries.set(library, entry);
  }
  return entry;
}

export const toLibraryEntries = (libraries: readonly ServerLibrary[]): LibraryEntry[] => libraries.map(toLibraryEntry);

const changeLists = new WeakMap<ServerLibrarySummary, LibraryChange[]>();

/** What changed since the last version, as the publish dialog lists it: components added, changed, removed, then tokens, then the rules. */
export function toLibraryChanges(summary: ServerLibrarySummary): LibraryChange[] {
  let list = changeLists.get(summary);
  if (!list) {
    list = [
      ...summary.added.map((c) => ({ kind: "added" as const, name: c.name || c.key })),
      ...summary.changed.map((c) => ({ kind: "changed" as const, name: c.name || c.key })),
      ...summary.removed.map((c) => ({ kind: "removed" as const, name: c.name || c.key })),
      ...summary.tokensChanged.map((name) => ({ kind: "token" as const, name })),
      ...(summary.rulesChanged ? [{ kind: "rules" as const }] : []),
    ];
    changeLists.set(summary, list);
  }
  return list;
}

/** How many changes the header counts. */
export const libraryChangeCount = (summary: ServerLibrarySummary) => toLibraryChanges(summary).length;
