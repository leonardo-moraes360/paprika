import type { ComponentEntry, ComponentGroup } from "@/components/frontends/libraries-panel";
import type { LibraryChange } from "@/components/frontends/library-publish";
import type { LoadableLibrary } from "@/components/frontends/library-load";
import type { LibraryEntry } from "@/components/frontends/overview";
import type { ServerComponentHit, ServerLibrary, ServerLibrarySummary } from "@/data/queries/libraries";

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

/** Libraries a workspace can load, published first then by name; a library never loads itself. */
export function toLoadableLibraries(libraries: readonly ServerLibrary[], workspaceId: string): LoadableLibrary[] {
  return libraries
    .filter((library) => library.id !== workspaceId && !library.archived)
    .map((library) => ({ id: library.id, name: library.name, version: library.version, components: library.components, loaded: library.loaded }))
    .sort((a, b) => Number(b.version > 0) - Number(a.version > 0) || a.name.localeCompare(b.name));
}

const propsDetail = (hit: ServerComponentHit) => (hit.props ?? []).map((prop) => prop.name).join(", ");

/**
 * The panel's groups: one per library loaded here (titled with the version this workspace uses), in the order the
 * libraries come, then this workspace's own components under `localTitle`. Hits of libraries not loaded here are left out.
 */
export function toComponentGroups(hits: readonly ServerComponentHit[], libraries: readonly ServerLibrary[], localTitle: string): ComponentGroup[] {
  const groups: ComponentGroup[] = [];
  const byLibrary = new Map<string, ComponentEntry[]>();
  for (const library of libraries) {
    if (!library.loaded) continue;
    const items: ComponentEntry[] = [];
    byLibrary.set(library.id, items);
    groups.push({ id: library.id, title: `${library.name} · v${library.loadedVersion || library.version}`, items });
  }
  const local: ComponentEntry[] = [];
  for (const hit of hits) {
    const entry: ComponentEntry = { key: hit.key, name: hit.name || hit.key, ...(propsDetail(hit) ? { detail: propsDetail(hit) } : {}) };
    if (hit.source === "local") local.push(entry);
    else if (hit.libraryId) byLibrary.get(hit.libraryId)?.push({ ...entry, libraryId: hit.libraryId });
  }
  groups.push({ id: "local", title: localTitle, items: local });
  return groups;
}
