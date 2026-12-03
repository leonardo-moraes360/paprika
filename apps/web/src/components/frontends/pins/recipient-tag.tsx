import { useTranslation } from "react-i18next";
import { toneDot } from "@/components/ui/agent-tone";
import { Tag } from "@/components/ui/tag";
import { forAgents, recipientLabel } from "./pin-target";
import type { PinRecipient } from "./types";

export function RecipientTag({ to }: { to: PinRecipient }) {
  const { t } = useTranslation();
  const tone = to.kind === "person" || to.kind === "agent" ? to.tone : undefined;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted">
      {`${t("frontends.pins.to")} `}
      <Tag tone={forAgents(to) ? "red" : "neutral"} className="min-w-0 gap-1.5 text-fg" data-testid="pin-recipient">
        {tone ? <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${toneDot[tone]}`} /> : null}
        <span className="truncate">{recipientLabel(t, to)}</span>
      </Tag>
    </span>
  );
}
