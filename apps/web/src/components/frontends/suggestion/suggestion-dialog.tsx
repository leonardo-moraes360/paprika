import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { TextArea } from "@/components/ui/text-area";
import { summaryLimit, suggestionUrl } from "./model";
import type { SuggestionDialogProps, SuggestionEnvironment, SuggestionKind } from "./types";

const kinds: SuggestionKind[] = ["idea", "bug"];

function EnvironmentList({ environment }: { environment: SuggestionEnvironment }) {
  const { t } = useTranslation();
  const rows: { key: "version" | "install" | "browser" | "system" | "language"; value: string }[] = [];
  if (environment.version) rows.push({ key: "version", value: `Paprika ${environment.version}` });
  if (environment.install) rows.push({ key: "install", value: t(`frontends.suggestion.install.${environment.install}`) });
  if (environment.browser) rows.push({ key: "browser", value: environment.browser });
  if (environment.system) rows.push({ key: "system", value: environment.system });
  if (environment.language) rows.push({ key: "language", value: environment.language });
  return (
    <dl className="flex flex-col gap-1 rounded-lg border border-line bg-bg p-3 text-xs">
      {rows.map((row) => (
        <div key={row.key} className="flex gap-2">
          <dt className="w-28 shrink-0 text-muted">{t(`frontends.suggestion.env.${row.key}`)}</dt>
          <dd className="min-w-0 font-semibold break-words text-fg">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SuggestionDialog({ open, onOpenChange, repository, environment }: SuggestionDialogProps) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<SuggestionKind>("idea");
  const [summary, setSummary] = useState("");
  const [include, setInclude] = useState(true);
  const href = suggestionUrl(repository, kind, summary, include ? environment : null);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.suggestion.title")}
      closeLabel={t("frontends.suggestion.close")}
      className="w-110 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <DialogClose render={<Button variant="secondary" pendingAnnouncement={t("common.working")} />}>{t("frontends.suggestion.cancel")}</DialogClose>
          <Button
            pendingAnnouncement={t("common.working")}
            render={<a href={href} target="_blank" rel="noopener noreferrer" />}
            onClick={() => onOpenChange(false)}
          >
            {t("frontends.suggestion.continue")}
            <ExternalLink aria-hidden="true" />
          </Button>
        </>
      }
    >
      <SegmentedControl stretch aria-label={t("frontends.suggestion.kind")} value={kind} onValueChange={(next) => (next === "idea" || next === "bug") && setKind(next)}>
        {kinds.map((value) => (
          <SegmentedControlItem key={value} value={value}>
            {t(`frontends.suggestion.kinds.${value}`)}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <TextArea
        label={t(`frontends.suggestion.summary.${kind}`)}
        placeholder={t("frontends.suggestion.summary.placeholder")}
        value={summary}
        maxLength={summaryLimit}
        onChange={(event) => setSummary(event.currentTarget.value)}
        counter={t("frontends.suggestion.summary.counter", { count: summary.length, limit: summaryLimit })}
        className="min-h-18"
      />
      <Checkbox label={t("frontends.suggestion.include")} checked={include} onCheckedChange={(next) => setInclude(next === true)} />
      {include ? <EnvironmentList environment={environment} /> : <p className="rounded-lg border border-line bg-bg p-3 text-xs leading-[1.45] text-muted">{t("frontends.suggestion.nothing")}</p>}
      <InlineNotice tone={kind === "bug" ? "warning" : "info"}>{t(kind === "bug" ? "frontends.suggestion.public" : "frontends.suggestion.private")}</InlineNotice>
    </Dialog>
  );
}
