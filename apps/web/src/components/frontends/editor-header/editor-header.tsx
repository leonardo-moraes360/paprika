import { Languages, Library, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AgentStack } from "@/components/ui/agent-stack";
import { AgentsTrigger } from "@/components/ui/agents-trigger";
import { BrandMark } from "@/components/ui/brand-mark";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { ConnectionStatus } from "@/components/ui/connection-status";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { Pill, PillDot } from "@/components/ui/pill";
import { Tag } from "@/components/ui/tag";
import { ThemeSwitch } from "@/components/ui/theme-switch";
import { cn, focusRing } from "@/lib/utils";
import type { EditorHeaderLanguage, EditorHeaderLibrary, EditorHeaderProps } from "./types";

const chip = `inline-flex shrink-0 cursor-pointer rounded-full ${focusRing}`;

function Divider() {
  return <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />;
}

function Chip({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  if (!onClick) return <span className="inline-flex shrink-0">{children}</span>;
  return (
    <button type="button" aria-label={label} onClick={onClick} className={chip}>
      {children}
    </button>
  );
}

function LibraryStatus({ library }: { library: EditorHeaderLibrary }) {
  const { t } = useTranslation();
  let status: string | null = null;
  if (library.changes !== null) {
    if (library.version === 0) status = t("frontends.editorHeader.library.never");
    else if (library.changes === 0) status = t("frontends.editorHeader.library.upToDate", { version: library.version });
    else status = t("frontends.editorHeader.library.changes", { count: library.changes, version: library.version });
  }
  return (
    <>
      {status ? (
        <span className="hidden truncate text-xs text-muted md:inline" data-testid="library-status">
          {status}
        </span>
      ) : null}
      {library.onPublish ? (
        <Button size="sm" pendingAnnouncement={t("common.working")} onClick={library.onPublish}>
          {t("frontends.editorHeader.library.publish")}
        </Button>
      ) : null}
    </>
  );
}

export function EditorHeader({
  path,
  pins = 0,
  pinsForYou = 0,
  onPinsClick,
  agents = 0,
  agentsOpen,
  onAgentsClick,
  renderAgents,
  library,
  team,
  onTeamClick,
  connected,
  connectionLabel,
  language,
  languages,
  onLanguageChange,
  theme,
  onThemeChange,
  className,
}: EditorHeaderProps) {
  const { t } = useTranslation();
  const options: readonly EditorHeaderLanguage[] = languages ?? [
    { value: "en", label: t("language.en"), short: "EN" },
    { value: "pt-BR", label: t("language.pt-BR"), short: "PT" },
  ];
  const current = options.find((option) => option.value === language);
  const short = current?.short ?? language.slice(0, 2).toUpperCase();

  const agentsTrigger = (
    <AgentsTrigger
      aria-expanded={agentsOpen}
      aria-label={t("frontends.editorHeader.agentsShow", { count: agents })}
      onClick={onAgentsClick}
      stack={<AgentStack count={agents} />}
      label={t("frontends.editorHeader.agentsActive", { count: agents })}
    />
  );

  return (
    <header aria-label={t("frontends.editorHeader.region")} className={cn("flex h-12 shrink-0 items-center gap-3 bg-panel pe-3 ps-3.5", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {library ? (
          <Library aria-hidden="true" className="size-5 shrink-0 text-select" />
        ) : (
          <BrandMark label={t("frontends.editorHeader.brand")} height={24} />
        )}
        <Divider />
        <Breadcrumb label={t("frontends.editorHeader.path")} items={[...path]} className="min-w-0" />
        {library ? <Tag data-testid="library-badge">{t("frontends.editorHeader.library.badge")}</Tag> : null}
      </div>
      <div className="flex-1" />
      {pinsForYou > 0 ? (
        <Chip label={t("frontends.editorHeader.pinsForYouShow", { count: pinsForYou })} onClick={onPinsClick}>
          <Pill tone="green" icon={<MapPin />}>
            {t("frontends.editorHeader.pinsForYou", { count: pinsForYou })}
          </Pill>
        </Chip>
      ) : pins > 0 ? (
        <Chip label={t("frontends.editorHeader.pinsShow", { count: pins })} onClick={onPinsClick}>
          <Pill tone="red" icon={<MapPin />}>
            {t("frontends.editorHeader.pinsOpen", { count: pins })}
          </Pill>
        </Chip>
      ) : null}
      {library ? <LibraryStatus library={library} /> : null}
      {agents > 0 ? (renderAgents ? renderAgents(agentsTrigger) : agentsTrigger) : null}
      {team?.access ? (
        <Tag tone={team.access === "commenter" ? "yellow" : "neutral"} data-testid="team-access">
          {t(team.access === "commenter" ? "frontends.editorHeader.commentsOnly" : "frontends.editorHeader.readOnly")}
        </Tag>
      ) : null}
      {team ? (
        <Chip label={t("frontends.editorHeader.teamShow", { name: team.name })} onClick={onTeamClick}>
          <Pill icon={<PillDot className="bg-green" />}>{t("frontends.editorHeader.team", { name: team.name, count: team.online })}</Pill>
        </Chip>
      ) : null}
      <Divider />
      <ConnectionStatus
        connected={connected}
        label={connected ? (connectionLabel ?? t("frontends.editorHeader.connected")) : t("frontends.editorHeader.disconnected")}
      />
      <Menu pendingAnnouncement={t("common.working")}>
        <MenuTrigger aria-label={t("frontends.editorHeader.languageCurrent", { code: short })} className={cn(chip, "items-center gap-1.5 bg-panel px-2.5 h-6 text-xs font-semibold text-muted hover:bg-surface")}>
          <Languages aria-hidden="true" className="size-3.5" />
          {short}
        </MenuTrigger>
        <MenuContent align="end">
          <MenuRadioGroup value={language} onValueChange={(next) => typeof next === "string" && onLanguageChange(next)}>
            {options.map((option) => (
              <MenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <ThemeSwitch
        compact
        value={theme}
        onValueChange={onThemeChange}
        labels={{ label: t("theme.label"), system: t("theme.system"), light: t("theme.light"), dark: t("theme.dark") }}
      />
    </header>
  );
}
