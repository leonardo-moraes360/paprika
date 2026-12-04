import { ReturnBar as ReturnBarView } from "@/components/frontends/return-bar";
import { useLibraries } from "@/data/queries/libraries";
import { useWorkspaces } from "@/data/queries/workspaces";
import { linkNodeIds, type ReturnTo } from "@/lib/node-link";

/** The "Back to" bar of a workspace opened from another one ("Open in library", ADR 0007): the name comes from the lists the overview already fetched. */
export function ReturnBar({ back, onBack, onDismiss }: { back: ReturnTo; onBack: () => void; onDismiss?: () => void }) {
  const { data: workspaces } = useWorkspaces();
  const { data: libraries } = useLibraries();
  const name = workspaces?.workspaces.find((w) => w.id === back.workspaceId)?.name ?? libraries?.find((l) => l.id === back.workspaceId)?.name ?? "";
  return <ReturnBarView name={name} selection={linkNodeIds(back.node).length} onBack={onBack} onDismiss={onDismiss} />;
}
