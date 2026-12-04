import { isInstance, type Document } from "@paprika/core";
import { useRouter } from "@tanstack/react-router";
import { useCallback } from "react";
import { linkedCopyRoot } from "@/components/frontends/properties-panel";
import { resolvePageId } from "@/adapters/pages";
import { useLiveClient } from "@/data/live";
import { parseNodeLink, searchWithReturn, type ReturnTo } from "@/lib/node-link";
import { useEditorStore } from "./editor-store";

const MAX_RETURN_IDS = 64;

/** The library component behind `nodeId`: an instance of it, or a node of its linked copy (ADR 0007). */
export function libraryTarget(doc: Document, nodeId: string): { libraryId: string; key: string } | null {
  const node = doc.nodes[nodeId];
  if (!node) return null;
  const component = isInstance(node) ? doc.nodes[node.instanceOf] : undefined;
  const root = linkedCopyRoot(doc, component ?? node);
  return root ? { libraryId: root.libraryRef.libraryId, key: root.libraryRef.key } : null;
}

/**
 * "Open in library": goes to the component in its library with `from=` in the address, so the library shows "Back to"
 * and returns to this page and selection (a linked copy is not on a page the person can see, so it is left out).
 */
export function useOpenInLibrary() {
  const router = useRouter({ warn: false });
  const client = useLiveClient();
  const editor = useEditorStore();
  const here = useCallback((): ReturnTo | null => {
    const doc = client.store.state.doc;
    if (!doc) return null;
    const page = resolvePageId(doc, editor.state.pageId);
    const ids = editor.state.selection.filter((id) => doc.nodes[id] && !linkedCopyRoot(doc, doc.nodes[id])).slice(0, MAX_RETURN_IDS);
    return { workspaceId: doc.id, ...(page ? { page } : {}), ...(ids.length ? { node: ids.join(",") } : {}) };
  }, [client, editor]);
  const go = useCallback(
    (libraryId: string, key: string) => {
      const back = here();
      if (!router || !back) return;
      void router.navigate({ to: "/w/$workspaceId", params: { workspaceId: libraryId }, search: searchWithReturn(key, back) });
    },
    [router, here],
  );
  /** Opens the library component behind a node of this workspace; `false` when the node is not one. */
  const openNode = useCallback(
    (nodeId: string): boolean => {
      const doc = client.store.state.doc;
      const target = doc ? libraryTarget(doc, nodeId) : null;
      if (!target) return false;
      go(target.libraryId, target.key);
      return true;
    },
    [client, go],
  );
  /** Opens a component link the server wrote (`/w/<library>?page=…&node=<key>`). */
  const openPath = useCallback(
    (path: string): boolean => {
      const link = parseNodeLink(new URL(path, "http://paprika.local").href);
      if (!link?.node) return false;
      go(link.workspaceId, link.node);
      return true;
    },
    [go],
  );
  return { openNode, openPath };
}
