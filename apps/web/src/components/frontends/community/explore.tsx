import { Globe, Library, Network } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SearchField } from "@/components/ui/search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusLine } from "@/components/ui/status-line";
import { Tag } from "@/components/ui/tag";
import { useAsyncAction } from "@/lib/use-async-action";
import { cn, focusRing } from "@/lib/utils";
import type { ExploreCard, ExplorePageProps } from "./types";

const maxTags = 8;

/** The most frequent tags of the results, for the filter chips. */
export function topTags(entries: readonly ExploreCard[]): string[] {
  const count = new Map<string, number>();
  for (const entry of entries) for (const tag of entry.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxTags)
    .map(([tag]) => tag);
}

function useSize() {
  const { i18n } = useTranslation();
  return (bytes: number) => {
    if (bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    const nf = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
    return mb >= 1 ? `${nf.format(mb)} MB` : `${nf.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
  };
}

function useAgo(now: number) {
  const { i18n } = useTranslation();
  return (ms: number) => {
    const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" });
    const minutes = Math.round((ms - now) / 60000);
    if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
    return rtf.format(Math.round(hours / 24), "day");
  };
}

/**
 * The Explore page of the overview (PAP-A-174, board "ADR 0020 · Explorar e Federações", scenes 8 and 9): search the
 * libraries other people announce, filter by tag, open one, install it read only or block its publisher.
 */
export function ExplorePage(props: ExplorePageProps) {
  const { t } = useTranslation();
  const { info, entries, query, onQueryChange } = props;
  const headingId = useId();
  const [tag, setTag] = useState("");
  const [open, setOpen] = useState<ExploreCard | null>(null);
  const [installed, setInstalled] = useState<{ name: string; version: number } | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const off = useAsyncAction();
  const now = props.now ?? Date.now();
  const tags = useMemo(() => topTags(entries ?? []), [entries]);
  const shown = useMemo(() => (entries ?? []).filter((entry) => !tag || entry.tags.includes(tag)), [entries, tag]);

  return (
    <section aria-labelledby={headingId} className="flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 id={headingId} className="flex items-center gap-3 text-[28px] leading-tight font-bold tracking-tight">
            {t("frontends.community.explore.name")}
            <Tag tone={info.on ? "green" : "neutral"}>{info.on ? t("frontends.community.explore.on") : t("frontends.community.explore.off")}</Tag>
          </h1>
          {info.on ? (
            <StatusLine
              on={info.running}
              text={info.running ? t("frontends.community.explore.peers", { count: info.neighbors }) : t("frontends.community.explore.notRunning")}
            />
          ) : null}
        </div>
        {info.on && info.canChange ? (
          <Button variant="secondary" onClick={() => setConfirmOff(true)}>
            {t("frontends.community.turnOff")}
          </Button>
        ) : null}
      </div>
      {!info.on ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-panel p-5">
          <StatusLine on={false} text={info.locked ? t("frontends.community.explore.lockedStatus") : t("frontends.community.explore.offStatus")} />
          <p className="text-sm leading-[1.45] text-muted">{t("frontends.community.explore.offText")}</p>
          {!info.locked ? <Button onClick={props.onTurnOn}>{t("frontends.community.seeRisks")}</Button> : null}
        </div>
      ) : (
        <>
          <SearchField
            aria-label={t("frontends.community.explore.search")}
            placeholder={t("frontends.community.explore.searchPlaceholder")}
            clearLabel={t("frontends.community.explore.clear")}
            value={query}
            onValueChange={onQueryChange}
            className="max-w-2xl"
          />
          {tags.length > 0 ? (
            <div role="group" aria-label={t("frontends.community.explore.tags")} className="flex flex-wrap gap-2">
              {["", ...tags].map((value) => (
                <button
                  key={value || "all"}
                  type="button"
                  aria-pressed={tag === value}
                  onClick={() => setTag(value)}
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-xs font-semibold",
                    tag === value ? "bg-select-soft text-select-soft-ink" : "bg-surface text-muted hover:text-fg",
                    focusRing,
                  )}
                >
                  {value || t("frontends.community.explore.allTags")}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-sm text-muted">{t("frontends.community.explore.lead")}</p>
          {installed ? (
            <InlineNotice tone="info">{t("frontends.community.explore.installed", { name: installed.name, version: installed.version })}</InlineNotice>
          ) : null}
          {props.error ? (
            <p role="alert" className="text-sm text-red-ink">
              {t("frontends.community.failed", { error: props.error })}
            </p>
          ) : entries === undefined ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-52 rounded-xl" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <p className="rounded-lg bg-surface px-3.5 py-2.5 text-sm text-muted">
              {query.trim() || tag ? t("frontends.community.explore.noMatch") : t("frontends.community.explore.empty")}
            </p>
          ) : (
            <ul aria-label={t("frontends.community.explore.results")} className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
              {shown.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(entry)}
                    className={cn("flex w-full cursor-pointer flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-start hover:border-select", focusRing)}
                  >
                    <span aria-hidden="true" className="flex h-20 items-center gap-3 rounded-lg bg-surface px-4 text-fg [&_svg]:size-5">
                      <Globe />
                      <Library />
                      <Network />
                    </span>
                    <span className="truncate text-sm font-bold text-fg">{entry.name}</span>
                    <span className="text-xs text-muted">{t("frontends.community.explore.key", { key: entry.publisherShort })}</span>
                    <span className="text-xs text-muted">
                      {[t("frontends.community.explore.components", { count: entry.components }), entry.license].filter(Boolean).join(" · ")}
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {entry.tags.slice(0, 2).map((value) => (
                        <Tag key={value}>{value}</Tag>
                      ))}
                      <Tag tone={entry.installed ? "green" : "select"}>{entry.installed ? t("frontends.community.explore.installedTag") : t("frontends.community.explore.fromOutside")}</Tag>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {open ? (
        <DetailDialog
          entry={open}
          canBlock={info.canChange}
          now={now}
          onClose={() => setOpen(null)}
          onInstall={async () => {
            const res = await props.onInstall(open.id);
            setInstalled(res);
            setOpen(null);
          }}
          onBlock={async () => {
            await props.onBlockPublisher(open.publisher);
            setOpen(null);
          }}
        />
      ) : null}
      <AlertDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        pendingAnnouncement={t("common.working")}
        title={t("frontends.community.explore.offTitle")}
        description={t("frontends.community.explore.offBody")}
        cancelLabel={t("frontends.community.cancel")}
        confirmLabel={t("frontends.community.turnOff")}
        confirmDisabled={off.pending}
        onConfirm={() =>
          void off.run(async () => {
            await props.onTurnOff();
            setConfirmOff(false);
          })
        }
      >
        <p className="text-sm text-muted">{t("frontends.community.againRisks")}</p>
        {off.error ? <p role="alert" className="text-sm text-red-ink">{t("frontends.community.failed", { error: off.error })}</p> : null}
      </AlertDialog>
    </section>
  );
}

function DetailDialog({ entry, canBlock, now, onClose, onInstall, onBlock }: { entry: ExploreCard; canBlock: boolean; now: number; onClose: () => void; onInstall: () => Promise<void>; onBlock: () => Promise<void> }) {
  const { t } = useTranslation();
  const install = useAsyncAction();
  const block = useAsyncAction();
  const size = useSize();
  const ago = useAgo(now);
  const pkg = [size(entry.size), t("frontends.community.explore.components", { count: entry.components })].filter(Boolean).join(" · ");
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      pendingAnnouncement={t("common.working")}
      title={entry.name}
      closeLabel={t("frontends.community.close")}
      className="w-120 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <DialogClose render={<Button variant="secondary" pendingAnnouncement={t("common.working")} />}>{t("frontends.community.close")}</DialogClose>
          <Button
            disabled={!entry.installable || install.pending}
            data-pending={install.pending || undefined}
            pendingAnnouncement={t("common.working")}
            onClick={() => void install.run(onInstall)}
          >
            {entry.installed ? t("frontends.community.explore.update") : t("frontends.community.explore.install")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <Tag>{`v${entry.version}`}</Tag>
        <Tag tone="yellow">{t("frontends.community.explore.untrusted")}</Tag>
        {entry.tags.map((value) => (
          <Tag key={value}>{value}</Tag>
        ))}
      </div>
      {entry.description ? <p className="text-base leading-normal break-words text-fg">{entry.description}</p> : null}
      <dl className="flex flex-col gap-1.5 text-sm">
        {[
          [t("frontends.community.explore.publisher"), t("frontends.community.explore.key", { key: entry.publisherShort })],
          [t("frontends.community.explore.license"), entry.license || t("frontends.community.explore.noLicense")],
          [t("frontends.community.explore.announced"), ago(entry.announcedAt)],
          [t("frontends.community.explore.package"), pkg],
        ].map(([term, value]) => (
          <div key={term} className="flex gap-2">
            <dt className="w-28 shrink-0 text-muted">{term}</dt>
            <dd className="min-w-0 font-semibold break-all text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <InlineNotice tone="warning">{t("frontends.community.explore.installNote")}</InlineNotice>
      {!entry.installable ? <InlineNotice tone="info">{t("frontends.community.explore.followInstead", { actor: entry.actor })}</InlineNotice> : null}
      {canBlock ? (
        <div>
          <Button size="sm" variant="ghost" disabled={block.pending} onClick={() => void block.run(onBlock)}>
            {t("frontends.community.explore.blockPublisher")}
          </Button>
        </div>
      ) : null}
      {install.error || block.error ? (
        <p role="alert" className="text-sm text-red-ink">
          {t("frontends.community.failed", { error: install.error || block.error })}
        </p>
      ) : null}
    </Dialog>
  );
}
