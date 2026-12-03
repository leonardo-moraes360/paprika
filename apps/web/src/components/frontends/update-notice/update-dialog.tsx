import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { focusRing } from "@/lib/utils";
import { CopyBlock } from "./copy-block";
import { manualTabs, updateCommands } from "./model";
import type { UpdateDialogProps } from "./types";

export function UpdateDialog({ open, onOpenChange, info, onSkip }: UpdateDialogProps) {
  const { t } = useTranslation();
  const latest = info.latest?.version ?? "";
  const prompt = [
    t("frontends.updateNotice.update.prompt.intro", { current: info.version, latest }),
    t(`frontends.updateNotice.update.prompt.${info.install}`),
    t("frontends.updateNotice.update.prompt.guide", { url: t("frontends.updateNotice.update.docs") }),
    t("frontends.updateNotice.update.prompt.keep"),
    t("frontends.updateNotice.update.prompt.verify", { latest }),
  ].join("\n");
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.updateNotice.update.title", { version: latest })}
      description={t("frontends.updateNotice.update.body", { current: info.version })}
      closeLabel={t("frontends.updateNotice.about.close")}
      className="w-120 max-w-[calc(100vw-2rem)]"
      footer={
        <>
          <Button
            variant="secondary"
            pendingAnnouncement={t("common.working")}
            onClick={() => {
              onSkip(latest);
              onOpenChange(false);
            }}
          >
            {t("frontends.updateNotice.update.skip")}
          </Button>
          <DialogClose render={<Button pendingAnnouncement={t("common.working")} />}>{t("frontends.updateNotice.update.done")}</DialogClose>
        </>
      }
    >
      <Tabs defaultValue="agent" className="flex flex-col gap-3">
        <TabsList aria-label={t("frontends.updateNotice.update.tabs")}>
          <TabsTab value="agent">{t("frontends.updateNotice.update.agent")}</TabsTab>
          {manualTabs.map((tab) => (
            <TabsTab key={tab} value={tab}>
              {t(`frontends.updateNotice.update.${tab}`)}
            </TabsTab>
          ))}
        </TabsList>
        <TabsPanel value="agent">
          <CopyBlock title={t("frontends.updateNotice.update.promptTitle")} copyLabel={t("frontends.updateNotice.update.copyPrompt")} text={prompt} />
        </TabsPanel>
        {manualTabs.map((tab) => (
          <TabsPanel key={tab} value={tab}>
            <CopyBlock mono title={t("frontends.updateNotice.update.terminal")} copyLabel={t("frontends.updateNotice.update.copy")} text={updateCommands(tab, latest).join("\n")} />
          </TabsPanel>
        ))}
      </Tabs>
      {info.latest ? (
        <a href={info.latest.url} target="_blank" rel="noreferrer noopener" className={`inline-flex w-fit items-center gap-1 rounded-sm text-sm font-semibold text-select-ink underline-offset-2 hover:underline ${focusRing}`}>
          {t("frontends.updateNotice.update.notes", { version: latest })}
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      ) : null}
    </Dialog>
  );
}
