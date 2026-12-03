import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { pageOfNodes } from "@/adapters/history";
import { resolvePageId } from "@/adapters/pages";
import { useLiveClient } from "@/data/live";
import { copyText } from "@/lib/copy-text";
import type { PinLinks } from "@/components/frontends/pins";
import {
  linkNodeIds,
  nodeLinkUrl,
  parseNodeLink,
  type LinkSearch,
} from "@/lib/node-link";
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

export function useOpenLink() {
  const client = useLiveClient();
  const editor = useEditorStore();
  const goTo = useGoToNodes();
  const { t } = useTranslation();
  return useCallback(
    async (link: LinkSearch) => {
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
    },
    [client, editor, goTo, t],
  );
}

export function usePinLinks(): PinLinks {
  const client = useLiveClient();
  const open = useOpenLink();
  const { t } = useTranslation();
  return useMemo(() => {
    const own = (href: string) => {
      const link = parseNodeLink(href);
      const doc = client.store.state.doc;
      return link && doc && link.workspaceId === doc.id ? { link, doc } : null;
    };
    return {
      describe: (href) => {
        const hit = own(href);
        if (!hit) return null;
        const { link, doc } = hit;
        const ids = linkNodeIds(link.node);
        const present = ids.filter((id) => doc.nodes[id]);
        const first = present[0] ? doc.nodes[present[0]] : undefined;
        if (first) {
          const name = ("name" in first && first.name) || first.id;
          return present.length > 1
            ? t("app.link.more", { name, count: present.length - 1 })
            : name;
        }
        const page = link.page ? doc.nodes[link.page] : undefined;
        if (ids.length === 0 && page?.type === "page")
          return page.name || page.id;
        return t("app.link.element");
      },
      open: (href) => {
        const hit = own(href);
        if (hit) void open(hit.link);
      },
    };
  }, [client, open, t]);
}

export function OpenLink({
  link,
  onOpened,
}: {
  link: LinkSearch;
  onOpened?: () => void;
}) {
  const open = useOpenLink();
  const opened = useRef(false);
  const done = useRef(onOpened);
  done.current = onOpened;
  useEffect(() => {
    if (opened.current || (!link.node && !link.page)) return;
    opened.current = true;
    void open(link).finally(() => done.current?.());
  }, [link, open]);
  return null;
}
