import type { LoadableLibrary } from "./types";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Libraries whose name holds the query (accents and case ignored), in the order given. */
export function filterLoadable(libraries: readonly LoadableLibrary[], query: string): LoadableLibrary[] {
  const q = fold(query.trim());
  return q ? libraries.filter((library) => fold(library.name).includes(q)) : [...libraries];
}
