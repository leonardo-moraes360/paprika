import type { LibraryEntry } from "@/components/frontends/overview";
import type { ServerLibrary } from "@/data/queries/libraries";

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
