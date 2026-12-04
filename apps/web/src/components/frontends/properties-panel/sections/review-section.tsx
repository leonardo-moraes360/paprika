import type { LintIssue } from "@paprika/core";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Tag } from "@/components/ui/tag";
import { PanelSection } from "../panel-section";
import { canFixDesignIssue } from "./design-fix";
import { reviewRules, reviewText } from "./review-text";

export type ReviewSectionProps = {
  lint: readonly LintIssue[] | undefined;
  onSelect: (ids: string[]) => void;
  /** With these, a design-rule finding offers to use the suggested token and to open its rule on the Design system page. */
  onFix?: (issue: LintIssue) => void;
  onOpenDesignSystem?: () => void;
};

const SEVERITY_BORDER = { error: "border-s-red-ink", warning: "border-s-yellow-soft-ink", info: "border-s-muted" } as const;
const ROW = "w-full cursor-pointer px-2 py-1.5 text-start text-sm text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-select";

function show(value: LintIssue["value"]) {
  return typeof value === "number" ? String(value) : `"${value ?? ""}"`;
}

function DesignIssue({ issue, onSelect, onFix, onOpenDesignSystem }: { issue: LintIssue } & Omit<ReviewSectionProps, "lint">) {
  const { t } = useTranslation();
  const fix = onFix && canFixDesignIssue(issue);
  const detail =
    issue.check === "prefer-component"
      ? t("frontends.propertiesPanel.review.design.component", { value: issue.value ?? "" })
      : issue.suggest
        ? t("frontends.propertiesPanel.review.design.value", { prop: issue.prop ?? "", value: show(issue.value), suggest: issue.suggest })
        : t("frontends.propertiesPanel.review.design.valueNoSuggest", { prop: issue.prop ?? "", value: show(issue.value) });
  return (
    <>
      <button type="button" onClick={() => onSelect([issue.nodeId])} className={ROW}>
        <strong>{t("frontends.propertiesPanel.review.design.rule", { id: issue.ruleId ?? "" })}</strong> {issue.text}{" "}
        <span className="text-muted">{detail}</span>
      </button>
      {fix || onOpenDesignSystem ? (
        <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
          {fix ? (
            <Button
              size="sm"
              aria-label={t("frontends.propertiesPanel.review.design.useLabel", { suggest: issue.suggest ?? "", prop: issue.prop ?? "" })}
              onClick={() => onFix?.(issue)}
            >
              {t("frontends.propertiesPanel.review.design.use", { suggest: issue.suggest ?? "" })}
            </Button>
          ) : null}
          {onOpenDesignSystem ? (
            <Button size="sm" variant="secondary" onClick={onOpenDesignSystem}>
              {t("frontends.propertiesPanel.review.design.seeRule", { id: issue.ruleId ?? "" })}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function ReviewSection({ lint, onSelect, onFix, onOpenDesignSystem }: ReviewSectionProps) {
  const { t } = useTranslation();
  const count = lint?.length ?? 0;
  const title = (
    <span className="flex items-center gap-2">
      {t("frontends.propertiesPanel.review.title")}
      {count > 0 ? (
        <Tag tone="red" aria-label={t("frontends.propertiesPanel.review.count", { count })}>
          {count}
        </Tag>
      ) : null}
    </span>
  );
  return (
    <PanelSection id="review" title={title} defaultOpen={count > 0}>
      {lint === undefined ? (
        <InlineNotice>{t("frontends.propertiesPanel.review.pending")}</InlineNotice>
      ) : count === 0 ? (
        <p className="text-xs text-muted">{t("frontends.propertiesPanel.review.clean")}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {lint.map((issue, index) => {
            const key = `${issue.nodeId}-${issue.rule}-${issue.ruleId ?? ""}-${issue.prop ?? ""}-${index}`;
            if (issue.rule === "design-rule") {
              return (
                <li key={key} data-rule={issue.ruleId} className={`rounded-md border-s-[3px] bg-surface ${SEVERITY_BORDER[issue.severity]}`}>
                  <DesignIssue issue={issue} onSelect={onSelect} onFix={onFix} onOpenDesignSystem={onOpenDesignSystem} />
                </li>
              );
            }
            const text = reviewText(issue.rule, issue.message);
            const loose = t as unknown as (key: string, options?: object) => string;
            return (
              <li key={key} className={`rounded-md border-s-[3px] bg-surface ${SEVERITY_BORDER[issue.severity]}`}>
                <button type="button" onClick={() => onSelect([issue.nodeId])} className={ROW}>
                  <strong>{reviewRules.includes(issue.rule) ? loose(`frontends.propertiesPanel.review.rules.${issue.rule}`) : issue.rule}</strong>{" "}
                  {text ? loose(`frontends.propertiesPanel.review.messages.${text.key}`, text.values) : issue.message}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </PanelSection>
  );
}
