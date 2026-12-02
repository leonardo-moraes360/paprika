import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import type { PixelUnlinkDialogProps } from "./types";

export function PixelUnlinkDialog({
  frame,
  link,
  onConfirm,
  onCancel,
}: PixelUnlinkDialogProps) {
  const { t } = useTranslation();
  const values = { frame: frame + 1, link: link + 1 };
  return (
    <AlertDialog
      open
      status="info"
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      pendingAnnouncement={t("frontends.pixelEditor.unlink.pending")}
      title={t("frontends.pixelEditor.unlink.title", values)}
      description={t("frontends.pixelEditor.unlink.body", values)}
      confirmLabel={t("frontends.pixelEditor.unlink.confirm")}
      cancelLabel={t("frontends.pixelEditor.unlink.cancel")}
      onConfirm={onConfirm}
    />
  );
}
