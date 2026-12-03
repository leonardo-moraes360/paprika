import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { WorkspaceRoute } from "@/editor/workspace-route";
import { parseLinkSearch } from "@/lib/node-link";

export const Route = createFileRoute("/w/$workspaceId")({
  validateSearch: parseLinkSearch,
  component: Workspace,
});

function Workspace() {
  const { workspaceId } = Route.useParams();
  const link = Route.useSearch();
  const navigate = Route.useNavigate();
  const onLinkOpened = useCallback(() => void navigate({ search: {}, replace: true }), [navigate]);
  return <WorkspaceRoute id={workspaceId} link={link} onLinkOpened={onLinkOpened} />;
}
