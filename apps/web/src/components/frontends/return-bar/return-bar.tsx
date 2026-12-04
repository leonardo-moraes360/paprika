import { ArrowLeft, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";

export type ReturnBarProps = {
  /** Name of the workspace the person came from; empty while it is unknown. */
  name: string;
  /** How many nodes were selected there (they are selected again on the way back). */
  selection: number;
  onBack: () => void;
  /** Closes the bar without going back. Absent, no close button. */
  onDismiss?: () => void;
};

/** "Back to <workspace>" (ADR 0007): under the header after "Open in library", it returns to the page and selection that were left. */
export function ReturnBar({ name, selection, onBack, onDismiss }: ReturnBarProps) {
  const { t } = useTranslation();
  const shown = name || t("frontends.returnBar.unknown");
  return (
    <div role="region" aria-label={t("frontends.returnBar.region")} data-testid="return-bar" className="flex min-h-11 items-center gap-3 border-y border-select bg-panel px-3 py-1.5">
      <Button type="button" variant="secondary" size="sm" className="px-2.5" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        {t("frontends.returnBar.back", { name: shown })}
      </Button>
      <p className="min-w-0 flex-1 truncate text-sm text-muted">{t("frontends.returnBar.cameFrom", { name: shown, count: selection })}</p>
      {onDismiss ? <IconButton size="sm" aria-label={t("frontends.returnBar.dismiss")} onClick={onDismiss}><X aria-hidden="true" /></IconButton> : null}
    </div>
  );
}
