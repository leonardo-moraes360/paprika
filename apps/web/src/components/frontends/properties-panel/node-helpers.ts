import { ignoresLayout, isInstance, type Document, type Node } from "@paprika/core";

export function isFlowChild(doc: Document, node: Node): boolean {
  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  return parent?.type === "frame" && !!parent.layout && parent.layout.mode !== "none" && node.type !== "page" && node.type !== "connector";
}

export function showsConstraints(doc: Document, node: Node): boolean {
  if (node.type === "page" || node.type === "connector") return false;
  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  if (!parent || parent.type !== "frame" || isInstance(parent)) return false;
  return !isFlowChild(doc, node) || ignoresLayout(node);
}

export type Constraints = { horizontal: "left" | "right" | "center" | "scale"; vertical: "top" | "bottom" | "center" | "scale" };

export function constraintsOf(node: Node): Constraints {
  if ("constraints" in node && node.constraints) return { horizontal: node.constraints.horizontal, vertical: node.constraints.vertical };
  return { horizontal: "left", vertical: "top" };
}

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
