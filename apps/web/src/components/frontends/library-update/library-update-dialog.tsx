import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineNotice } from "@/components/ui/inline-notice";
import type { LibraryUpdateDialogProps } from "./types";

function Body({ libraryName, current, latest, components, instances, added, tokens, notes, lostOverrides, error, pending, onSkip, onUpdate, onOpenChange }: Omit<LibraryUpdateDialogProps, "open">) {
  const { t } = useTranslation();
  const working = pending != null;
  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.libraryUpdate.title", { name: libraryName, version: latest })}
      closeLabel={t("frontends.libraryUpdate.close")}
      className="w-110 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <Button variant="secondary" pendingAnnouncement={t("common.working")} data-pending={pending === "skip" || undefined} disabled={working} onClick={onSkip}>
            {t("frontends.libraryUpdate.skip")}
          </Button>
          <Button pendingAnnouncement={t("common.working")} data-pending={pending === "update" || undefined} disabled={working} onClick={onUpdate}>
            {t("frontends.libraryUpdate.update")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg">
        {t("frontends.libraryUpdate.summary", { version: current })} {t("frontends.libraryUpdate.changed", { count: components.length })}{" "}
        {t("frontends.libraryUpdate.instances", { count: instances })}
      </p>
      {components.length > 0 ? (
        <section aria-label={t("frontends.libraryUpdate.components")} className="flex flex-col gap-1">
          <h3 className="text-xs font-bold tracking-wide text-muted uppercase">{t("frontends.libraryUpdate.components")}</h3>
          <ul className="flex max-h-48 flex-col overflow-y-auto">
            {components.map((component, i) => (
              <li key={`${component.name}:${i}`} className="flex items-baseline gap-3 py-1 text-sm">
                <span className="min-w-0 flex-1 truncate text-fg">{component.name}</span>
                <span className="shrink-0 text-xs font-semibold text-fg">
                  {component.removed ? t("frontends.libraryUpdate.removed", { count: component.instances }) : t("frontends.libraryUpdate.componentInstances", { count: component.instances })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {added > 0 || tokens.length > 0 ? (
        <p className="text-xs text-muted">
          {[added > 0 ? t("frontends.libraryUpdate.added", { count: added }) : "", tokens.length > 0 ? t("frontends.libraryUpdate.tokens", { count: tokens.length, names: tokens.join(", ") }) : ""].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {notes.some((note) => note.notes) ? (
        <section aria-label={t("frontends.libraryUpdate.notes")} className="flex flex-col gap-1">
          <h3 className="text-xs font-bold tracking-wide text-muted uppercase">{t("frontends.libraryUpdate.notes")}</h3>
          <ul className="flex flex-col gap-1">
            {notes
              .filter((note) => note.notes)
              .map((note) => (
                <li key={note.version} className="text-sm text-fg">
                  <span className="font-semibold">v{note.version}</span> {note.notes}
                </li>
              ))}
          </ul>
        </section>
      ) : null}
      {lostOverrides.length > 0 ? (
        <InlineNotice tone="warning">
          {t("frontends.libraryUpdate.lost", { count: lostOverrides.length, paths: lostOverrides.map((lost) => lost.path).join(", ") })}
        </InlineNotice>
      ) : null}
      <p className="text-xs leading-[1.45] text-muted">{t("frontends.libraryUpdate.undo")}</p>
      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
    </Dialog>
  );
}

/** "Atualização disponível" (ADR 0007, board 6b): what the newer version changes here, and Skip this version or Update. */
export function LibraryUpdateDialog({ open, ...props }: LibraryUpdateDialogProps) {
  return open ? <Body {...props} /> : null;
}
