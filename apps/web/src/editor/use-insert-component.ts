import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { activePageId } from "@/adapters/export";
import { errorText } from "@/data/api";
import { useLiveClient } from "@/data/live";
import { useLibraryActions } from "@/data/queries/libraries";
import { showStatusToast } from "@/lib/notify";
import { useEditorActions, useEditorStore } from "./editor-store";

export type InsertComponent = {
  componentId: string;
  /** A library's component: its linked copy comes in first, in the same undo step. */
  libraryId?: string;
  /** Where it goes (a drop): the container (`null`: the page in view) and the point in its coordinates. Without it, the page's origin and the camera goes there. */
  parentId?: string | null;
  at?: { x: number; y: number };
};

/** Places an instance of a component (this workspace's or a library's) through the server, selects it and, when it was not dropped at a point, shows it. */
export function useInsertComponent() {
  const { t } = useTranslation();
  const client = useLiveClient();
  const editor = useEditorStore();
  const actions = useEditorActions();
  const libraries = useLibraryActions();
  return useCallback(
    async (insert: InsertComponent) => {
      const doc = client.store.state.doc;
      if (!doc) return null;
      const parentId = insert.parentId && doc.nodes[insert.parentId] ? insert.parentId : activePageId(doc, editor.state.pageId);
      try {
        const out = await libraries.createInstance(doc.id, {
          componentId: insert.componentId,
          ...(insert.libraryId ? { libraryId: insert.libraryId } : {}),
          parentId,
          ...(insert.at ? { x: Math.round(insert.at.x), y: Math.round(insert.at.y) } : {}),
        });
        actions.select([out.instance]);
        if (!insert.at) actions.focus({ nodes: [out.instance] });
        return out.instance;
      } catch (error) {
        showStatusToast({ status: "danger", title: t("app.shell.actionFailedTitle"), description: errorText(error) });
        return null;
      }
    },
    [client, editor, actions, libraries, t],
  );
}
