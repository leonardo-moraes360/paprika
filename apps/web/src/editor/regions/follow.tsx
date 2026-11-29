import { memo, useCallback, useMemo } from "react";
import { toAgentEntries } from "@/adapters/agents";
import { agentActiveWindowMs, FollowChip, followOutline } from "@/components/frontends/agents";
import { useLive } from "@/data/live";
import { useNow } from "@/lib/use-now";
import { useAgentTones } from "../collab";
import { useEditor, useEditorActions } from "../editor-store";
import { useFollowAgent } from "../use-follow-agent";

/**
 * While the camera follows an agent: the viewport's inset outline in the agent's colour and, once the roster is closed (it
 * covers the top of the canvas), the chip under the toolbar with the agent's tool, or that it is idle, and Stop (Esc).
 */
export const FollowOverlay = memo(function FollowOverlay() {
  useFollowAgent();
  const following = useEditor((s) => s.following);
  return following ? <Following agent={following} /> : null;
});

function Following({ agent }: { agent: string }) {
  const rosterOpen = useEditor((s) => s.dialogs.agents);
  const agents = useLive((s) => s.agents);
  const tones = useAgentTones();
  const { follow } = useEditorActions();
  const entry = useMemo(() => toAgentEntries(agents, tones).find((one) => one.id === agent), [agents, tones, agent]);
  const now = useNow();
  const onStop = useCallback(() => follow(null), [follow]);
  if (!entry) return null;
  return (
    <>
      <div aria-hidden="true" data-testid="follow-outline" className={`pointer-events-none absolute inset-0 z-10 ${followOutline[entry.tone]}`} />
      {rosterOpen ? null : (
        <div className="pointer-events-none absolute inset-x-0 top-21 z-10 flex justify-center px-4">
          <FollowChip name={entry.name} tone={entry.tone} tool={entry.tool} idle={now - entry.lastActiveAt >= agentActiveWindowMs} onStop={onStop} />
        </div>
      )}
    </>
  );
}
