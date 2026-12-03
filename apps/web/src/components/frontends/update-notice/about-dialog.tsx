import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { useAsyncAction } from "@/lib/use-async-action";
import { cn } from "@/lib/utils";
import type { AboutDialogProps } from "./types";

export function AboutDialog({ open, onOpenChange, info, onEnabledChange, onCheckNow, onOpenSuggestion }: AboutDialogProps) {
  const { t, i18n } = useTranslation();
  const save = useAsyncAction();
  const check = useAsyncAction();
  const locked = info.locked !== "";
  const when = info.checkedAt ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(info.checkedAt) : "";
  let status: { text: string; tone: "ok" | "info" | "error" | "idle" } | null = null;
  if (info.enabled) {
    if (info.error) status = { text: t("frontends.updateNotice.about.failed", { error: info.error }), tone: "error" };
    else if (info.updateAvailable && info.latest) status = { text: t("frontends.updateNotice.about.available", { version: info.latest.version }), tone: "info" };
    else if (info.checkedAt) status = { text: t("frontends.updateNotice.about.upToDate", { when }), tone: "ok" };
    else status = { text: t("frontends.updateNotice.about.notChecked"), tone: "idle" };
  }
  const error = save.error ?? check.error;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.updateNotice.about.title")}
      closeLabel={t("frontends.updateNotice.about.close")}
      className="w-110 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          {info.enabled && !locked ? (
            <Button variant="secondary" pendingAnnouncement={t("common.working")} data-pending={check.pending || undefined} disabled={check.pending} onClick={() => void check.run(onCheckNow)}>
              {t("frontends.updateNotice.about.checkNow")}
            </Button>
          ) : null}
          <DialogClose render={<Button variant={info.enabled && !locked ? "primary" : "secondary"} pendingAnnouncement={t("common.working")} />}>{t("frontends.updateNotice.about.close")}</DialogClose>
        </>
      }
    >
      <dl className="flex items-center gap-2 text-base">
        <dt className="w-30 text-muted">{t("frontends.updateNotice.about.version")}</dt>
        <dd className="font-semibold text-fg">{info.version}</dd>
      </dl>
      <div className="border-t border-line" />
      <Checkbox
        label={t("frontends.updateNotice.about.check")}
        checked={info.enabled}
        disabled={locked || save.pending}
        onCheckedChange={(next) => void save.run(() => onEnabledChange(next === true))}
        description={locked ? t(info.locked === "env" ? "frontends.updateNotice.about.lockedEnv" : "frontends.updateNotice.about.lockedDev") : undefined}
      />
      <p className="text-sm leading-[1.45] text-muted">{t("frontends.updateNotice.about.privacy")}</p>
      {status ? (
        <p role="status" className="flex items-center gap-2 text-sm text-fg">
          <span
            aria-hidden="true"
            className={cn("size-2 shrink-0 rounded-full forced-colors:bg-[CanvasText]", {
              "bg-green-ink": status.tone === "ok",
              "bg-select": status.tone === "info",
              "bg-red-ink": status.tone === "error",
              "bg-field": status.tone === "idle",
            })}
          />
          {status.text}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-ink">
          {t("frontends.updateNotice.about.saveFailed", { error })}
        </p>
      ) : null}
      {onOpenSuggestion ? (
        <>
          <div className="border-t border-line" />
          <div className="flex items-center gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-base font-bold text-fg">{t("frontends.updateNotice.about.feedbackTitle")}</p>
              <p className="text-sm leading-[1.45] text-muted">{t("frontends.updateNotice.about.feedbackBody")}</p>
            </div>
            <Button variant="secondary" size="sm" pendingAnnouncement={t("common.working")} onClick={onOpenSuggestion}>
              {t("frontends.updateNotice.about.feedbackAction")}
            </Button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
