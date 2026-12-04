import { useCallback } from "react";
import { pageOfNodes } from "@/adapters/history";
import { resolvePageId } from "@/adapters/pages";
import { useLiveClient } from "@/data/live";
import { useEditorStore } from "./editor-store";

/**
 * Goes to nodes as a click on an agent does: their page, the nodes selected, the camera centred on them. Nodes on a page the
 * tab holds only as a stub (ADR 0008) are asked of the server, which says the page and loads it; the camera waits for them.
 * Resolves `false` when none of the nodes exists any more.
 */
export function useGoToNodes() {
  const client = useLiveClient();
  const editor = useEditorStore();
  return useCallback(
    async (ids: readonly string[]): Promise<boolean> => {
      const doc = client.store.state.doc;
      if (!doc || ids.length === 0) return false;
      const hit = pageOfNodes(doc.nodes, ids);
      if (hit.ids.length > 0) {
        editor.actions.closeDesignSystem();
        if (hit.pageId && hit.pageId !== resolvePageId(doc, editor.state.pageId)) editor.actions.setPage(hit.pageId);
        editor.actions.select(hit.ids);
        editor.actions.focus({ nodes: hit.ids });
        return true;
      }
      const pageId = await client.loadPageOf(ids[0]!);
      if (!pageId) return false;
      editor.actions.setPage(pageId);
      editor.actions.select(ids);
      editor.actions.focus({ nodes: ids });
      return true;
    },
    [client, editor],
  );
}
