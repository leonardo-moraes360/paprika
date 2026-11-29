import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toneDot, type AgentColor } from "@/components/ui/agent-tone";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

const ring: Record<AgentColor, string> = { "agent-1": "border-agent-1", "agent-2": "border-agent-2", "agent-3": "border-agent-3", "agent-4": "border-agent-4" };

/** The inset outline of the viewport while it follows an agent, in the agent's colour. */
export const followOutline: Record<AgentColor, string> = {
  "agent-1": "shadow-[inset_0_0_0_2px_var(--color-agent-1)]",
  "agent-2": "shadow-[inset_0_0_0_2px_var(--color-agent-2)]",
  "agent-3": "shadow-[inset_0_0_0_2px_var(--color-agent-3)]",
  "agent-4": "shadow-[inset_0_0_0_2px_var(--color-agent-4)]",
};

export type FollowChipProps = {
  name: string;
  tone: AgentColor;
  tool: string;
  idle: boolean;
  onStop: () => void;
  className?: string;
};

export function FollowChip({ name, tone, tool, idle, onStop, className }: FollowChipProps) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      data-testid="follow-chip"
      data-idle={idle || undefined}
      className={cn("pointer-events-auto inline-flex h-11 items-center gap-2.5 rounded-full border border-line bg-popover ps-4 pe-1.5 text-sm text-fg shadow-popover forced-colors:border-2", className)}
    >
      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", idle ? `border-2 bg-transparent ${ring[tone]}` : toneDot[tone])} />
      {idle ? (
        <span className="inline-flex items-center gap-1.5 text-muted">
          <Clock aria-hidden="true" className="size-3.5 stroke-[1.75]" />
          {t("frontends.agents.followChip.idle", { name })}
        </span>
      ) : (
        <>
          <span className="font-semibold whitespace-nowrap">{t("frontends.agents.followChip.following", { name })}</span>
          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-xs text-muted">{tool}</span>
        </>
      )}
      <span aria-hidden="true" className="h-5 w-px bg-line" />
      <span className="inline-flex items-center gap-1.5">
        <Button variant="secondary" size="sm" className="rounded-full px-4" onClick={onStop} aria-label={t("frontends.agents.followChip.stopLabel", { name })}>
          {t("frontends.agents.followChip.stop")}
        </Button>
        <Kbd aria-hidden="true">Esc</Kbd>
      </span>
    </div>
  );
}
