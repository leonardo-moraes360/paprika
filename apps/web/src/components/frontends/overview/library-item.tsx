import { Library } from "lucide-react";
import { memo, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Pill } from "@/components/ui/pill";
import { WorkspaceCard } from "@/components/ui/workspace-card";
import { CardMenu } from "./card-menu";
import { useCardRename } from "./card-rename";
import { CoverPreview } from "./preview";
import type { LibraryEntry } from "./types";

export type LibraryItemProps = {
  library: LibraryEntry;
  preview?: ReactNode;
  buttons: RefObject<Map<string, HTMLButtonElement>>;
  onOpen: (id: string) => void;
  /** Without the card actions below the card has no menu (open only). */
  onRename?: (id: string, name: string) => void;
  onRequestDelete?: (id: string) => void;
  onArchive?: (id: string) => void;
  onRestore?: (id: string) => void;
  onPickCover?: (id: string) => void;
  onRemoveCover?: (id: string) => void;
};

const noop = () => {};

/**
 * A library's card: version, components and how many workspaces load it. Its menu opens, renames (F2), sets the cover,
 * archives or restores and deletes; a library some workspace loads cannot be deleted (the server refuses it), only archived.
 */
export const LibraryItem = memo(function LibraryItem({ library, preview, buttons, onOpen, onRename, onRequestDelete, onArchive, onRestore, onPickCover, onRemoveCover }: LibraryItemProps) {
  const { t } = useTranslation();
  const { id, name } = library;
  const inUse = library.loadedBy > 0;
  const archived = library.archived === true;
  const { item, openRef, renaming, startRename, finishRename } = useCardRename(id, name, buttons, onRename ?? noop, onRequestDelete && !inUse ? onRequestDelete : null);
  const published = library.version > 0;
  const hasMenu = onRename !== undefined;
  return (
    <li ref={item} data-workspace-id={id} data-library-id={id}>
      <WorkspaceCard
        name={name}
        icon={<Library aria-hidden="true" />}
        badge={
          <Pill tone={published ? "neutral" : "select"} className="h-5.5 shrink-0">
            {published ? t("frontends.overview.libraries.version", { version: library.version }) : t("frontends.overview.libraries.unpublished")}
          </Pill>
        }
        meta={t("frontends.overview.libraries.components", { count: library.components })}
        detail={[
          library.fromOutside ? t("frontends.overview.libraries.fromOutside") : "",
          inUse ? t("frontends.overview.libraries.loadedBy", { count: library.loadedBy }) : t("frontends.overview.libraries.notLoaded"),
        ]
          .filter(Boolean)
          .join(" · ")}
        preview={<CoverPreview cover={library.cover} name={name} custom={preview} />}
        archivedLabel={archived ? t("frontends.overview.libraries.archived") : undefined}
        renaming={renaming}
        renameLabel={t("frontends.overview.libraries.name")}
        openRef={openRef}
        onOpen={() => onOpen(id)}
        onRename={finishRename}
        onRenameCancel={() => finishRename(null)}
        menu={
          renaming || !hasMenu ? null : (
            <CardMenu
              cover={!!library.cover}
              onOpen={() => onOpen(id)}
              onRename={startRename}
              {...(onPickCover ? { onPickCover: () => onPickCover(id) } : {})}
              {...(onRemoveCover ? { onRemoveCover: () => onRemoveCover(id) } : {})}
            >
                <MenuSeparator />
                {archived ? (
                  <MenuItem disabled={!onRestore} onSelect={() => onRestore?.(id)}>
                    {t("frontends.overview.card.restore")}
                  </MenuItem>
                ) : (
                  <MenuItem disabled={!onArchive} onSelect={() => onArchive?.(id)}>
                    {t("frontends.overview.card.archive")}
                  </MenuItem>
                )}
                <MenuItem destructive shortcut={inUse ? undefined : "Del"} disabled={inUse || !onRequestDelete} onSelect={() => onRequestDelete?.(id)}>
                  {inUse ? t("frontends.overview.libraries.deleteInUse", { count: library.loadedBy }) : t("frontends.overview.card.delete")}
                </MenuItem>
            </CardMenu>
          )
        }
      />
    </li>
  );
});
