import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { WorkspaceRoute } from "@/editor/workspace-route";
import { parseLinkSearch, returnOf, returnSearch } from "@/lib/node-link";

export const Route = createFileRoute("/w/$workspaceId")({
  validateSearch: parseLinkSearch,
  component: Workspace,
});

function Workspace() {
  const { workspaceId } = Route.useParams();
  const link = Route.useSearch();
  const navigate = Route.useNavigate();
  // The place a link opened leaves the address once it is shown; where "Back to" returns stays.
  const onLinkOpened = useCallback(() => void navigate({ search: (prev) => returnSearch(prev), replace: true }), [navigate]);
  const back = useMemo(() => returnOf(link), [link]);
  const onBack = useCallback(() => {
    if (!back) return;
    void navigate({ to: "/w/$workspaceId", params: { workspaceId: back.workspaceId }, search: { ...(back.page ? { page: back.page } : {}), ...(back.node ? { node: back.node } : {}) } });
  }, [back, navigate]);
  const onDismissBack = useCallback(() => void navigate({ search: (prev) => ({ ...(prev.page ? { page: prev.page } : {}), ...(prev.node ? { node: prev.node } : {}) }), replace: true }), [navigate]);
  return <WorkspaceRoute id={workspaceId} link={link} onLinkOpened={onLinkOpened} back={back} onBack={onBack} onDismissBack={onDismissBack} />;
}
