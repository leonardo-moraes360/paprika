import type { Document, LintIssue, Op } from "@paprika/core";
import { memo, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { CommitTextField } from "../fields/commit-text-field";
import { ActivitySection } from "../sections/activity-section";
import { ModesSection } from "../sections/modes-section";
import { designFixOp } from "../sections/design-fix";
import { ReviewSection } from "../sections/review-section";
import { TokensSection } from "../sections/tokens-section";
import type { ActivityEntry } from "../types";
import { SectionList } from "../section-list";

// A new activity entry re-renders the panel (it lists them), not the sections whose own props are unchanged.
const MemoTokensSection = memo(TokensSection);
const MemoModesSection = memo(ModesSection);
const MemoReviewSection = memo(ReviewSection);

export type DocumentPanelProps = {
  doc: Document;
  /** The document is a library (ADR 0007). */
  isLibrary?: boolean;
  lint?: readonly LintIssue[];
  activity: readonly ActivityEntry[];
  activityMarker?: number;
  onApply: (ops: Op[], label: string) => void;
  onSelect: (ids: string[]) => void;
  onSelectActivity?: (id: string) => void;
  onOpenDesignSystem?: () => void;
};

export function DocumentPanel({ doc, isLibrary, lint, activity, activityMarker, onApply, onSelect, onSelectActivity, onOpenDesignSystem }: DocumentPanelProps) {
  const { t } = useTranslation();
  const latest = useRef(doc);
  latest.current = doc;
  const onFix = useCallback(
    (issue: LintIssue) => {
      const op = designFixOp(latest.current, issue);
      if (op) onApply([op], t("frontends.propertiesPanel.review.design.fix"));
    },
    [onApply, t],
  );
  return (
    <SectionList data-testid="document-panel">
      <div className="flex flex-col gap-2 px-3.5 pt-1 pb-3.5">
        <h2 className="text-sm font-semibold text-fg">{t(isLibrary ? "frontends.propertiesPanel.document.libraryTitle" : "frontends.propertiesPanel.document.title")}</h2>
        <CommitTextField
          label={t("frontends.propertiesPanel.identity.name")}
          value={doc.name}
          validate={(raw) => raw.trim().length > 0}
          invalidMessage={t("frontends.propertiesPanel.document.nameRequired")}
          onCommit={(name) => onApply([{ op: "rename_document", name: name.trim() }], t("frontends.propertiesPanel.ops.renameDocument"))}
        />
      </div>
      <MemoTokensSection doc={doc} onApply={onApply} />
      <MemoModesSection doc={doc} onApply={onApply} />
      <MemoReviewSection lint={lint} onSelect={onSelect} onFix={onFix} onOpenDesignSystem={onOpenDesignSystem} />
      <ActivitySection activity={activity} marker={activityMarker} onSelect={onSelectActivity} />
    </SectionList>
  );
}
