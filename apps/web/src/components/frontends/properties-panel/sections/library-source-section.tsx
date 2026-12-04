import { Library } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { LibraryLink } from "../node-helpers";
import type { PropertiesPanelLibrary } from "../types";

/** "From: <library> vN" and "Open in library" (ADR 0007), for an instance of a library component or its linked copy. */
export function LibrarySourceSection({ link, nodeId, library }: { link: LibraryLink; nodeId: string; library?: PropertiesPanelLibrary }) {
  const { t } = useTranslation();
  const name = library?.names?.[link.libraryId] ?? t("frontends.propertiesPanel.library.unknown");
  const onOpen = library?.onOpen;
  return (
    <div data-testid="library-source" className="mx-3.5 my-2 flex flex-col items-start gap-2 rounded-md border border-line bg-surface p-2.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
        <Library aria-hidden="true" className="size-3.5 shrink-0 text-select-ink" />
        {t("frontends.propertiesPanel.library.from", { name, version: link.version })}
      </p>
      {onOpen ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => onOpen(nodeId)}>
          {t("frontends.propertiesPanel.library.open")}
        </Button>
      ) : null}
    </div>
  );
}
