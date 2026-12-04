import type { Node } from "@paprika/core";
import { useTranslation } from "react-i18next";
import { InlineNotice } from "@/components/ui/inline-notice";
import type { LibraryLink } from "../node-helpers";
import { LibrarySourceSection } from "../sections/library-source-section";
import { SectionList } from "../section-list";
import type { PropertiesPanelLibrary } from "../types";

/**
 * A node of a library component's linked copy (ADR 0007): read-only here. No fields, only where it comes from, the way
 * to the library, and why nothing can be edited.
 */
export function LinkedCopyPanel({ node, root, library }: { node: Node; root: Node & { libraryRef: LibraryLink }; library?: PropertiesPanelLibrary }) {
  const { t } = useTranslation();
  const libraryName = library?.names?.[root.libraryRef.libraryId] ?? t("frontends.propertiesPanel.library.unknown");
  return (
    <SectionList key={node.id} data-testid="linked-copy-panel">
      <div className="flex flex-col gap-1 px-3.5 pt-1">
        <h2 className="text-sm font-semibold text-fg">{t("frontends.propertiesPanel.library.component")}</h2>
        <p className="truncate text-xs text-muted">{node.name || node.id}</p>
      </div>
      <LibrarySourceSection link={root.libraryRef} nodeId={node.id} library={library} />
      <InlineNotice tone="warning" className="mx-3.5 my-1">
        {t("frontends.propertiesPanel.library.readOnly", { component: root.name || root.id, library: libraryName })}
      </InlineNotice>
    </SectionList>
  );
}
