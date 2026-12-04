import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { settingsSections, type SettingsSection } from "@/components/frontends/settings";
import { SettingsContainer } from "@/settings/settings-container";

type SettingsSearch = { section?: SettingsSection };

const isSection = (value: unknown): value is SettingsSection => typeof value === "string" && (settingsSections as readonly string[]).includes(value);

export const Route = createFileRoute("/settings")({
  validateSearch: (search: Record<string, unknown>): SettingsSearch => (isSection(search.section) && search.section !== "profile" ? { section: search.section } : {}),
  component: SettingsPage,
});

function SettingsPage() {
  const { section } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSectionChange = useCallback((next: SettingsSection) => void navigate({ search: next === "profile" ? {} : { section: next }, replace: true }), [navigate]);
  const onBack = useCallback(() => void navigate({ to: "/" }), [navigate]);
  return <SettingsContainer section={section ?? "profile"} onSectionChange={onSectionChange} onBack={onBack} onOpenWorkspaces={onBack} />;
}
