import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { pageOfNodes } from "@/adapters/history";
import { resolvePageId } from "@/adapters/pages";
import { useLiveClient } from "@/data/live";
import { copyText } from "@/lib/copy-text";
import { linkNodeIds, nodeLinkUrl, type LinkSearch } from "@/lib/node-link";
import { showStatusToast } from "@/lib/notify";
import { useEditorStore } from "./editor-store";
import { useGoToNodes } from "./use-go-to-nodes";

export function useCopyLink() {
  const client = useLiveClient();
  const editor = useEditorStore();
  const { t } = useTranslation();
  return useMemo(() => {
    const copy = async (pageId: string | null, ids: readonly string[]) => {
      const doc = client.store.state.doc;
      if (!doc) return false;
      const url = nodeLinkUrl(window.location.origin, doc.id, pageId, ids);
      const ok = await copyText(url);
      showStatusToast(
        ok
          ? { status: "success", title: t("app.link.copied"), description: url }
          : {
              status: "info",
              title: t("app.link.copyByHand"),
              description: url,
            },
      );
      return ok;
    };
    const nodes = (ids?: readonly string[]) => {
      const doc = client.store.state.doc;
      if (!doc) return Promise.resolve(false);
      const hit = pageOfNodes(doc.nodes, ids ?? editor.state.selection);
      if (hit.ids.length === 0) return Promise.resolve(false);
      return copy(hit.pageId, hit.ids);
    };
    const page = (pageId: string) => copy(pageId, []);
    const selectionOrPage = () => {
      const doc = client.store.state.doc;
      if (!doc) return Promise.resolve(false);
      if (pageOfNodes(doc.nodes, editor.state.selection).ids.length > 0)
        return nodes();
      return copy(resolvePageId(doc, editor.state.pageId), []);
    };
    return { nodes, page, selectionOrPage };
  }, [client, editor, t]);
}

export function OpenLink({
  link,
  onOpened,
}: {
  link: LinkSearch;
  onOpened?: () => void;
}) {
  const client = useLiveClient();
  const editor = useEditorStore();
  const goTo = useGoToNodes();
  const { t } = useTranslation();
  const opened = useRef(false);
  const done = useRef(onOpened);
  done.current = onOpened;
  const open = useCallback(async () => {
    const doc = client.store.state.doc;
    if (!doc) return;
    const ids = linkNodeIds(link.node);
    if (ids.length > 0 && (await goTo(ids))) return;
    const asked =
      link.page && doc.nodes[link.page]?.type === "page" ? link.page : null;
    editor.actions.setPage(asked);
    if (ids.length > 0) {
      const name = asked ? doc.nodes[asked]?.name || asked : "";
      showStatusToast({
        status: "warning",
        title: t("app.link.missingNode"),
        description: asked
          ? t("app.link.openedItsPage", { page: name })
          : t("app.link.openedFirstPage"),
      });
    } else if (link.page && !asked) {
      showStatusToast({
        status: "warning",
        title: t("app.link.missingPage"),
        description: t("app.link.openedFirstPage"),
      });
    }
  }, [client, editor, goTo, link.node, link.page, t]);
  useEffect(() => {
    if (opened.current || (!link.node && !link.page)) return;
    opened.current = true;
    void open().finally(() => done.current?.());
  }, [link.node, link.page, open]);
  return null;
}
