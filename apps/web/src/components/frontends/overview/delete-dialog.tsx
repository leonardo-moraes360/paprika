import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { TextField } from "@/components/ui/text-field";
import type { LibraryEntry, WorkspaceEntry } from "./types";

export type DeleteDialogProps = {
  /** The workspace or library (`kind: "library"`) to delete. */
  workspace: (WorkspaceEntry & { kind?: "workspace" }) | (LibraryEntry & { kind: "library" });
  requireName: boolean;
  finalFocus?: () => HTMLElement | null;
  onCancel: () => void;
  onConfirm: (id: string) => unknown;
};

export function DeleteDialog({ workspace, requireName, finalFocus, onCancel, onConfirm }: DeleteDialogProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const matches = !requireName || typed === workspace.name;
  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      pendingAnnouncement={t("common.working")}
      title={t("frontends.overview.delete.title", { name: workspace.name })}
      description={workspace.kind === "library" ? t("frontends.overview.libraries.deleteDescription") : t("frontends.overview.delete.description", { count: workspace.nodes })}
      confirmLabel={workspace.kind === "library" ? t("frontends.overview.libraries.deleteConfirm") : t("frontends.overview.delete.confirm")}
      confirmDisabled={!matches}
      cancelLabel={t("frontends.overview.delete.cancel")}
      onConfirm={() => onConfirm(workspace.id)}
      contentProps={{ ...(finalFocus ? { finalFocus } : {}), ...(requireName ? { initialFocus: "input" } : {}) }}
    >
      {requireName ? (
        <TextField
          label={t("frontends.overview.delete.typeLabel", { name: workspace.name })}
          value={typed}
          onValueChange={setTyped}
          autoComplete="off"
          spellCheck={false}
        />
      ) : null}
    </AlertDialog>
  );
}
