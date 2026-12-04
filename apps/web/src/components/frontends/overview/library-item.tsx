import { Library } from "lucide-react";
import { memo, useCallback, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Pill } from "@/components/ui/pill";
import { WorkspaceCard } from "@/components/ui/workspace-card";
import { CoverPreview } from "./preview";
import type { LibraryEntry } from "./types";

export type LibraryItemProps = {
  library: LibraryEntry;
  preview?: ReactNode;
  buttons: RefObject<Map<string, HTMLButtonElement>>;
  onOpen: (id: string) => void;
};

export const LibraryItem = memo(function LibraryItem({ library, preview, buttons, onOpen }: LibraryItemProps) {
  const { t } = useTranslation();
  const { id, name } = library;
  const openRef = useCallback(
    (element: HTMLButtonElement | null) => {
      if (element) buttons.current.set(id, element);
      else buttons.current.delete(id);
    },
    [buttons, id],
  );
  const published = library.version > 0;
  return (
    <li data-workspace-id={id} data-library-id={id}>
      <WorkspaceCard
        name={name}
        icon={<Library aria-hidden="true" />}
        badge={
          <Pill tone={published ? "neutral" : "select"} className="h-5.5 shrink-0">
            {published ? t("frontends.overview.libraries.version", { version: library.version }) : t("frontends.overview.libraries.unpublished")}
          </Pill>
        }
        meta={t("frontends.overview.libraries.components", { count: library.components })}
        detail={library.loadedBy > 0 ? t("frontends.overview.libraries.loadedBy", { count: library.loadedBy }) : t("frontends.overview.libraries.notLoaded")}
        preview={<CoverPreview cover={library.cover} name={name} custom={preview} />}
        renameLabel={t("frontends.overview.card.renameLabel")}
        openRef={openRef}
        onOpen={() => onOpen(id)}
      />
    </li>
  );
});
