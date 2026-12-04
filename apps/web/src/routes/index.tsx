import { createFileRoute } from "@tanstack/react-router";
import { OverviewContainer } from "@/overview/overview-container";

/** `/?view=libraries` opens the overview on the libraries (the editor's path links there from a library). */
type OverviewSearch = { view?: "libraries" };

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): OverviewSearch => (search.view === "libraries" ? { view: "libraries" } : {}),
  component: Index,
});

function Index() {
  const { view } = Route.useSearch();
  return <OverviewContainer initialView={view} />;
}
