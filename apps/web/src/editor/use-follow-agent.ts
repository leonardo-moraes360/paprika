import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { agentPages, toAgentEntries } from "@/adapters/agents";
import { resolvePageId } from "@/adapters/pages";
import { AGENT_TTL_MS, useLiveClient } from "@/data/live";
import { showStatusToast } from "@/lib/notify";
import { useEditorStore } from "./editor-store";

/** The camera moves at most this often while it follows, so a burst of writes does not shake the view. */
export const FOLLOW_STEP_MS = 300;

const sameNodes = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * While the editor follows an agent, each presence of that agent with nodes takes the camera there (its page first), without
 * touching the selection, at most once every `FOLLOW_STEP_MS`. The same nodes again do not move the camera. The person ends it
 * (Esc, Stop, the roster's button, a pan, a zoom, a fit or a page change: "You stopped following"); an agent gone from the
 * presence, or silent for `AGENT_TTL_MS`, ends it too ("left the workspace"); following another agent switches without a toast.
 */
export function useFollowAgent() {
  const { t } = useTranslation();
  const client = useLiveClient();
  const editor = useEditorStore();

  useEffect(() => {
    let following: string | null = null;
    let name = "";
    let last: readonly string[] = [];
    let lastAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;

    const move = () => {
      timer = undefined;
      const agent = editor.state.following;
      const state = client.store.state;
      const presence = agent ? state.agents.find((entry) => entry.agent === agent) : undefined;
      if (!presence || !state.doc || presence.nodes.length === 0 || sameNodes(presence.nodes, last)) return;
      last = presence.nodes;
      lastAt = Date.now();
      const [page] = agentPages(state.doc, [presence]);
      const current = editor.state.pageId;
      const target = page && page.pageId !== resolvePageId(state.doc, current) ? page.pageId : current;
      editor.actions.followTo(target, presence.nodes);
    };

    const step = () => {
      const agent = editor.state.following;
      if (agent !== following) {
        const before = following;
        following = agent;
        last = [];
        lastAt = 0;
        clearTimeout(timer);
        timer = undefined;
        if (before && !agent && !left) showStatusToast({ status: "info", title: t("app.canvas.follow.stopped", { name }) });
        left = false;
      }
      if (!agent) return;
      const state = client.store.state;
      const entries = toAgentEntries(state.agents, editor.state.agentTones);
      const entry = entries.find((one) => one.id === agent);
      if (entry) name = entry.name;
      if (!entry || Date.now() - entry.lastActiveAt >= AGENT_TTL_MS) {
        if (!state.doc) return;
        left = true;
        editor.actions.follow(null);
        showStatusToast({ status: "info", title: t("app.canvas.follow.left", { name: name || agent }) });
        return;
      }
      if (timer !== undefined) return;
      const wait = lastAt + FOLLOW_STEP_MS - Date.now();
      if (wait <= 0) move();
      else timer = setTimeout(move, wait);
    };

    const offLive = client.store.subscribe(step);
    const offEditor = editor.subscribe(step);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || editor.state.following === null || editor.state.dialogs.agents) return;
      editor.actions.follow(null);
    };
    window.addEventListener("keydown", onKey, true);
    const tick = setInterval(() => {
      if (editor.state.following !== null) step();
    }, 5000);
    step();
    return () => {
      offLive.unsubscribe();
      offEditor.unsubscribe();
      clearTimeout(timer);
      clearInterval(tick);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [client, editor, t]);
}
