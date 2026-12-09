import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { Card, useFailureText } from "./parts";
import type { CommunityFeatureSummary, Outcome, SettingsFailure, SettingsProps } from "./types";

type Feature = "explore" | "federation";

/** Settings > Community (PAP-A-173, board "ADR 0020 · Explorar e Federações", scene 10): who turned each feature on, and the switches. */
type SectionProps = {
  community: SettingsProps["community"];
  onTurnOn: SettingsProps["onCommunityTurnOn"];
  onTurnOff: SettingsProps["onCommunityTurnOff"];
  onBlocklistAdd?: SettingsProps["onBlocklistAdd"];
  onBlocklistRemove?: SettingsProps["onBlocklistRemove"];
  onExploreUnblock?: SettingsProps["onExploreUnblock"];
};

export function CommunitySection({ community, onTurnOn, onTurnOff, ...explore }: SectionProps) {
  if (community === undefined) return <Skeleton className="h-32 rounded-xl" />;
  return (
    <>
      {community.explore ? (
        <FeatureCard feature="explore" info={community.explore} onTurnOn={onTurnOn} onTurnOff={onTurnOff}>
          {community.explore.on ? <ExploreModeration info={community.explore} {...explore} /> : null}
        </FeatureCard>
      ) : null}
      {community.federation ? <FeatureCard feature="federation" info={community.federation} onTurnOn={onTurnOn} onTurnOff={onTurnOff} /> : null}
    </>
  );
}

function FeatureCard({ feature, info, onTurnOn, onTurnOff, children }: { feature: Feature; info: CommunityFeatureSummary; onTurnOn: SettingsProps["onCommunityTurnOn"]; onTurnOff: SettingsProps["onCommunityTurnOff"]; children?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const failureText = useFailureText();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SettingsFailure | undefined>();
  const k = `frontends.settings.community.${feature}` as const;
  const when = info.consent ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(info.consent.at) : "";
  const lines = [
    ...(info.locked ? [t(`${k}.locked`)] : []),
    ...(info.on && info.consent ? [t("frontends.settings.community.onBy", { by: info.consent.by, when, version: info.consent.version })] : []),
    ...(!info.on && !info.locked ? [info.consent && !info.consent.current ? t(`${k}.changed`) : t(`${k}.offText`)] : []),
    ...(info.on && info.listening !== undefined
      ? [info.listening ? t("frontends.settings.community.listening", { address: info.listening }) : t("frontends.settings.community.noListener")]
      : []),
    ...(info.on && info.announced !== undefined ? [t("frontends.settings.community.explore.announcing", { count: info.announced, peers: info.peers ?? 0 })] : []),
  ];
  return (
    <Card
      labelledBy={id}
      title={t(`${k}.title`)}
      aside={<Tag tone={info.on ? "green" : "neutral"}>{info.on ? t("frontends.settings.community.on") : t("frontends.settings.community.off")}</Tag>}
    >
      {lines.map((line) => (
        <p key={line} className="text-sm leading-[1.45] text-muted">
          {line}
        </p>
      ))}
      {children}
      {!info.canChange ? <p className="text-sm text-muted">{t("frontends.settings.community.adminOnly")}</p> : null}
      {info.canChange && !info.locked ? (
        <div>
          {info.on ? (
            <Button size="sm" variant="secondary" onClick={() => setConfirm(true)}>
              {t("frontends.settings.community.turnOff")}
            </Button>
          ) : (
            <Button size="sm" onClick={() => onTurnOn(feature)}>
              {t("frontends.settings.community.seeRisks")}
            </Button>
          )}
        </div>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-red-ink">
          {failureText(failure)}
        </p>
      ) : null}
      <AlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        pendingAnnouncement={t("common.working")}
        title={t(`${k}.offTitle`)}
        description={t(`${k}.offBody`)}
        cancelLabel={t("frontends.settings.community.cancel")}
        confirmLabel={t("frontends.settings.community.turnOff")}
        confirmDisabled={pending}
        onConfirm={async () => {
          setPending(true);
          const outcome = await onTurnOff(feature);
          setPending(false);
          setFailure(outcome.ok ? undefined : outcome.failure);
          setConfirm(false);
        }}
      >
        <p className="text-sm text-muted">{t("frontends.settings.community.againRisks")}</p>
      </AlertDialog>
    </Card>
  );
}

/** Explore's block lists and the person's own blocks (board scene 10). */
function ExploreModeration({ info, onBlocklistAdd, onBlocklistRemove, onExploreUnblock }: { info: CommunityFeatureSummary } & Omit<SectionProps, "community" | "onTurnOn" | "onTurnOff">) {
  const { t, i18n } = useTranslation();
  const failureText = useFailureText();
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SettingsFailure | undefined>();
  const k = "frontends.settings.community.explore" as const;
  const date = (ms: number) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short" }).format(ms);
  const run = async (action: () => Promise<Outcome>) => {
    setPending(true);
    const outcome = await action();
    setPending(false);
    setFailure(outcome.ok ? undefined : outcome.failure);
    return outcome.ok;
  };
  const lists = info.blocklists ?? [];
  const blocks = info.blocks ?? [];
  const can = info.canChange;
  return (
    <div className="flex flex-col gap-3">
      <h4 className="text-xs font-bold tracking-wide text-muted uppercase">{t(`${k}.blocklists`)}</h4>
      {lists.length === 0 ? (
        <p className="text-sm text-muted">{t(`${k}.noBlocklists`)}</p>
      ) : (
        <ul aria-label={t(`${k}.blocklists`)} className="flex flex-col gap-1.5">
          {lists.map((list) => (
            <li key={list.url} className="flex items-center gap-3 text-sm">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold text-fg">{t(`${k}.listLine`, { name: list.name, count: list.entries })}</span>
                <span className="truncate text-xs text-muted">
                  {list.lastError ? t(`${k}.listError`, { error: list.lastError }) : list.fetchedAt ? t(`${k}.fetched`, { when: date(list.fetchedAt) }) : t(`${k}.notFetched`)}
                </span>
              </div>
              {can && onBlocklistRemove ? (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => void run(() => onBlocklistRemove(list.url))}>
                  {t(`${k}.remove`)}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <h4 className="text-xs font-bold tracking-wide text-muted uppercase">{t(`${k}.blocks`)}</h4>
      {blocks.length === 0 ? (
        <p className="text-sm text-muted">{t(`${k}.noBlocks`)}</p>
      ) : (
        <ul aria-label={t(`${k}.blocks`)} className="flex flex-col gap-1.5">
          {blocks.map((block) => (
            <li key={`${block.kind}:${block.value}`} className="flex items-center gap-3 text-sm">
              <Tag>{t(`${k}.${block.kind}`)}</Tag>
              <span className="min-w-0 flex-1 truncate font-mono text-fg">{block.value}</span>
              {can && onExploreUnblock ? (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => void run(() => onExploreUnblock(block.kind, block.value))}>
                  {t(`${k}.unblock`)}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {can && onBlocklistAdd ? (
        <div>
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            {t(`${k}.addList`)}
          </Button>
        </div>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-red-ink">
          {failureText(failure)}
        </p>
      ) : null}
      {adding && onBlocklistAdd ? <AddListDialog onClose={() => setAdding(false)} onAdd={(url, key) => run(() => onBlocklistAdd(url, key))} pending={pending} /> : null}
    </div>
  );
}

function AddListDialog({ onClose, onAdd, pending }: { onClose: () => void; onAdd: (url: string, key: string) => Promise<boolean>; pending: boolean }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const k = "frontends.settings.community.explore" as const;
  const valid = url.trim().startsWith("https://") && key.trim().length > 8;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      pendingAnnouncement={t("common.working")}
      title={t(`${k}.addTitle`)}
      closeLabel={t("frontends.settings.community.cancel")}
      className="w-110 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <DialogClose render={<Button variant="secondary" pendingAnnouncement={t("common.working")} />}>{t("frontends.settings.community.cancel")}</DialogClose>
          <Button
            disabled={!valid || pending}
            data-pending={pending || undefined}
            pendingAnnouncement={t("common.working")}
            onClick={() =>
              void onAdd(url.trim(), key.trim()).then((ok) => {
                if (ok) onClose();
              })
            }
          >
            {t(`${k}.add`)}
          </Button>
        </>
      }
    >
      <p className="text-base leading-normal text-fg">{t(`${k}.addBody`)}</p>
      <TextField label={t(`${k}.url`)} placeholder="https://" value={url} onValueChange={setUrl} autoComplete="off" spellCheck={false} />
      <TextField label={t(`${k}.key`)} placeholder="ed25519:" value={key} onValueChange={setKey} autoComplete="off" spellCheck={false} />
    </Dialog>
  );
}
