import { isInstance, type Document, type Node } from "@paprika/core";

export type LibraryLink = { libraryId: string; key: string; version: number };

/** The linked copy of a library component (ADR 0007) that holds `node`, itself included: its root carries `libraryRef`. */
export function linkedCopyRoot(doc: Document, node: Node): (Node & { libraryRef: LibraryLink }) | null {
  let current: Node | undefined = node;
  for (let depth = 0; current && depth < 256; depth += 1) {
    if ("libraryRef" in current && current.libraryRef) return current as Node & { libraryRef: LibraryLink };
    current = current.parentId ? doc.nodes[current.parentId] : undefined;
  }
  return null;
}

/** The node whose "Open in library" this id offers: an instance of a library component, or a node of its linked copy; else `null`. */
export function libraryComponentOf(doc: Document, id: string): Node | null {
  const node = doc.nodes[id];
  if (!node) return null;
  const component = isInstance(node) ? doc.nodes[node.instanceOf] : undefined;
  return linkedCopyRoot(doc, component ?? node) ? node : null;
}
