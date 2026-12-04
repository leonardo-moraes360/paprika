import { Minus, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Skeleton } from "@/components/ui/skeleton";
import { TextArea } from "@/components/ui/text-area";
import { cn } from "@/lib/utils";
import { notesLimit } from "./model";
import type { LibraryChange, LibraryPublishDialogProps } from "./types";

const marks = {
  added: { Icon: Plus, tone: "text-green-soft-ink" },
  changed: { Icon: Pencil, tone: "text-yellow-soft-ink" },
  token: { Icon: Pencil, tone: "text-yellow-soft-ink" },
  rules: { Icon: Pencil, tone: "text-yellow-soft-ink" },
  removed: { Icon: Minus, tone: "text-red-ink" },
} as const;

function ChangeRow({ change }: { change: LibraryChange }) {
  const { t } = useTranslation();
  const { Icon, tone } = marks[change.kind];
  const label = change.kind === "rules" ? t("frontends.libraryPublish.rules") : change.kind === "token" ? t("frontends.libraryPublish.token", { name: change.name }) : change.name;
  const status = change.kind === "added" ? "added" : change.kind === "removed" ? "removed" : "changed";
  return (
    <li className="flex items-center gap-2.5 py-1.5 text-sm">
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", tone)} />
      <span className="min-w-0 flex-1 truncate text-fg">{label}</span>
      <span className={cn("shrink-0 text-xs font-semibold", tone)}>{t(`frontends.libraryPublish.status.${status}`)}</span>
    </li>
  );
}

function Changes({ changes, version, loading }: { changes: readonly LibraryChange[]; version: number; loading?: boolean }) {
  const { t } = useTranslation();
  const heading = version > 1 ? t("frontends.libraryPublish.since", { version: version - 1 }) : t("frontends.libraryPublish.first");
  return (
    <section aria-label={heading} className="flex flex-col gap-1">
      <h3 className="text-xs font-bold tracking-wide text-muted uppercase">{heading}</h3>
      {loading ? (
        <div className="flex flex-col gap-2 py-1.5" aria-busy="true">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : changes.length > 0 ? (
        <ul className="flex max-h-56 flex-col overflow-y-auto">
          {changes.map((change, i) => (
            <ChangeRow key={`${change.kind}:${"name" in change ? change.name : ""}:${i}`} change={change} />
          ))}
        </ul>
      ) : (
        <p className="py-1.5 text-sm text-muted">{t("frontends.libraryPublish.nothing", { version: version - 1 })}</p>
      )}
    </section>
  );
}

function Body({ libraryName, version, changes, ready, loadedBy, loading, loadError, error, publishing, onPublish, onOpenChange }: Omit<LibraryPublishDialogProps, "open">) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState("");
  const empty = !loading && changes.length === 0 && version > 1;
  const blocked = loading || !!loadError || !ready || empty;
  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.libraryPublish.title", { version, name: libraryName })}
      closeLabel={t("frontends.libraryPublish.close")}
      className="w-110 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <DialogClose render={<Button variant="secondary" pendingAnnouncement={t("common.working")} />}>{t("frontends.libraryPublish.cancel")}</DialogClose>
          <Button pendingAnnouncement={t("common.working")} data-pending={publishing || undefined} disabled={blocked || publishing} onClick={() => onPublish(notes.trim())}>
            {t("frontends.libraryPublish.publish", { version })}
          </Button>
        </>
      }
    >
      {loadError ? (
        <InlineNotice tone="error">{loadError}</InlineNotice>
      ) : !loading && !ready ? (
        <InlineNotice tone="warning">{t("frontends.libraryPublish.notReady")}</InlineNotice>
      ) : (
        <Changes changes={changes} version={version} loading={loading} />
      )}
      <TextArea
        label={t("frontends.libraryPublish.notes")}
        placeholder={t("frontends.libraryPublish.notesPlaceholder")}
        value={notes}
        maxLength={notesLimit}
        onChange={(event) => setNotes(event.currentTarget.value)}
        counter={t("frontends.libraryPublish.counter", { count: notes.length, limit: notesLimit })}
        className="min-h-20"
      />
      <p className="text-xs leading-[1.45] text-muted">{t("frontends.libraryPublish.immutable", { count: loadedBy })}</p>
      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
    </Dialog>
  );
}

/** "Publicar versão" (ADR 0007, board 6a): what changed since the last version, notes, and the button that makes the version. The notes start empty each time it opens. */
export function LibraryPublishDialog({ open, ...props }: LibraryPublishDialogProps) {
  return open ? <Body {...props} /> : null;
}
