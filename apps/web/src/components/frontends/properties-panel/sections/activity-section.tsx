import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { useTranslation } from "react-i18next";
import { HistoryStep } from "@/components/ui/history-step";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, focusRing } from "@/lib/utils";
import { PanelSection } from "../panel-section";
import type { ActivityEntry } from "../types";

export type ActivitySectionProps = {
  activity: readonly ActivityEntry[];
  marker?: number;
  /** Goes to the nodes of an entry (its page, selected and centred). */
  onSelect?: (id: string) => void;
};

export function ActivitySection({ activity, marker, onSelect }: ActivitySectionProps) {
  const { t } = useTranslation();
  const rows: React.ReactNode[] = [];
  activity.forEach((entry, index) => {
    if (index === marker) rows.push(<Marker key="marker" label={t("frontends.propertiesPanel.activity.now")} />);
    const step = (
      <HistoryStep
        label={entry.label}
        time={entry.time}
        author={entry.author}
        tone={entry.tone}
        undone={entry.undone}
        undoneLabel={entry.undone ? t("frontends.propertiesPanel.activity.undone") : undefined}
        className={entry.batch ? "outline-1 -outline-offset-1 outline-select" : undefined}
      />
    );
    rows.push(
      <li key={entry.id} data-activity-id={entry.id}>
        {entry.goes && onSelect ? (
          <Tooltip side="left" content={t("frontends.propertiesPanel.activity.goToNodes", { count: entry.nodeCount ?? 1, who: entry.author })}>
            <ButtonPrimitive
              pendingAnnouncement=""
              aria-label={t("frontends.propertiesPanel.activity.goTo", { label: entry.label, who: entry.author })}
              onClick={() => onSelect(entry.id)}
              className={cn("block w-full cursor-pointer rounded-md text-start", focusRing, "focus-visible:-outline-offset-2")}
            >
              {step}
            </ButtonPrimitive>
          </Tooltip>
        ) : (
          step
        )}
      </li>,
    );
  });
  if (marker !== undefined && marker >= activity.length) rows.push(<Marker key="marker" label={t("frontends.propertiesPanel.activity.now")} />);
  return (
    <PanelSection id="activity" title={t("frontends.propertiesPanel.activity.title")} defaultOpen>
      {activity.length === 0 ? <p className="text-xs text-muted">{t("frontends.propertiesPanel.activity.empty")}</p> : <ul aria-label={t("frontends.propertiesPanel.activity.title")} className="flex flex-col gap-1">{rows}</ul>}
    </PanelSection>
  );
}

function Marker({ label }: { label: string }) {
  return (
    <li className="flex items-center gap-1.5 text-xs font-bold text-select-ink" aria-label={label}>
      <span aria-hidden="true" className="h-px flex-1 bg-select" />
      <span>{label}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-select" />
    </li>
  );
}
