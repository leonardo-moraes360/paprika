import { Link } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { TextField } from "@/components/ui/text-field";
import { useAsyncAction } from "@/lib/use-async-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NoticeCard } from "@/components/ui/notice-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { StatusLine } from "@/components/ui/status-line";
import type { ImportFederation, ImportSource } from "./types";

export type SourceTabProps = {
  source: ImportSource | undefined;
  selected: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  onRetry?: () => void;
  federation?: ImportFederation;
};

export function SourceTab({ source, selected, onToggle, onRetry, federation }: SourceTabProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2.5">
        <Link aria-hidden="true" className="size-4 shrink-0 text-muted" />
        <p className="text-sm leading-normal text-fg">{t("frontends.importDialog.source.origin")}</p>
      </div>
      <p className="px-2.5 text-xs font-bold tracking-[0.8px] text-muted uppercase">{t("frontends.importDialog.source.group")}</p>
      {source?.error ? (
        <NoticeCard
          variant="band"
          status="danger"
          role="alert"
          title={source.error}
          actions={
            onRetry ? (
              <Button size="sm" variant="secondary" onClick={onRetry}>
                {t("frontends.importDialog.source.retry")}
              </Button>
            ) : undefined
          }
        />
      ) : source?.loading || !source ? (
        <div role="status" aria-label={t("frontends.importDialog.source.loading")} className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : source.items.length === 0 ? (
        <p className="px-2.5 text-sm text-muted">{t("frontends.importDialog.source.empty")}</p>
      ) : (
        <ul aria-label={t("frontends.importDialog.source.listLabel")} className="flex flex-col gap-0.5">
          {source.items.map((item) => (
            <li key={item.id} className="rounded-sm px-2 py-1.5 hover:bg-surface">
              <Checkbox
                labelClassName="w-full"
                checked={selected.has(item.id)}
                onCheckedChange={(next) => onToggle(item.id, next === true)}
                label={
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate">{item.name}</span>
                    {item.detail ? <span className="shrink-0 text-sm text-muted">{item.detail}</span> : null}
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
      <FederationLine federation={federation} />
    </div>
  );
}

/** The federation line of the source tabs: follow by handle, the way to the consent screen, or "soon" without it. */
function FederationLine({ federation }: { federation?: ImportFederation }) {
  const { t } = useTranslation();
  return federation ? (
    <FederationSource federation={federation} />
  ) : (
    <div className="flex items-center gap-2">
      <Tag>{t("frontends.importDialog.source.soon")}</Tag>
      <p className="text-sm text-muted">{t("frontends.importDialog.source.federation")}</p>
    </div>
  );
}

/** The Origin tab: only the federation line (board "ADR 0020 · Explorar e Federações", scene 7). */
export function OriginTab({ federation }: { federation?: ImportFederation }) {
  return (
    <div className="flex flex-col gap-3">
      <FederationLine federation={federation} />
    </div>
  );
}

function FederationSource({ federation }: { federation: ImportFederation }) {
  const { t } = useTranslation();
  const [acct, setAcct] = useState("");
  const follow = useAsyncAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = acct.trim();
    if (value) void follow.run(async () => {
      await federation.onFollow(value);
      setAcct("");
    });
  };
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="px-2.5 text-xs font-bold tracking-[0.8px] text-muted uppercase">{t("frontends.importDialog.source.federationGroup")}</p>
      {federation.on ? (
        <>
          <form onSubmit={submit} className="flex items-center gap-2">
            <TextField
              fieldClassName="flex-1"
              aria-label={t("frontends.importDialog.source.federationHandle")}
              placeholder="@biblioteca@servidor.org"
              value={acct}
              onValueChange={setAcct}
              disabled={!federation.canChange || follow.pending}
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" disabled={!federation.canChange || follow.pending || acct.trim() === ""}>
              {t("frontends.importDialog.source.follow")}
            </Button>
          </form>
          <p className="text-sm text-muted">{t("frontends.importDialog.source.followHint")}</p>
          {follow.error ? <p role="alert" className="text-sm text-red-ink">{follow.error}</p> : null}
        </>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <StatusLine on={false} text={t("frontends.importDialog.source.federationOff")} />
          <Button size="sm" variant="secondary" onClick={federation.onTurnOn}>
            {t("frontends.importDialog.source.seeRisks")}
          </Button>
        </div>
      )}
    </div>
  );
}
