import type { DesignRule, Document } from "@paprika/core";
import { memo, useCallback, useDeferredValue, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { DesignSystemPage } from "@/components/frontends/design-system";
import { deleteRuleOp, designSystemData, nextRuleId, ruleFindingCounts, saveRuleOp } from "@/adapters/design-system";
import { useLive, useLiveClient } from "@/data/live";
import { useEditor, useEditorActions } from "../editor-store";
import { useApplyOps } from "../use-apply";
import { useOpenInLibrary } from "../use-open-library";
import { useWorkspaceLibraries } from "@/data/queries/libraries";

function pageOf(doc: Document, id: string): string | null {
  let pid = doc.nodes[id]?.parentId ?? null;
  for (let hops = 0; pid && hops < 4096; hops++) {
    const p = doc.nodes[pid];
    if (!p) return null;
    if (p.type === "page") return p.id;
    pid = p.parentId;
  }
  return null;
}

/**
 * The Design system page in place of the canvas while it is open (ADR 0019, PAP-A-143). It reads the whole document, but only
 * while open; rules are written with `set_design_system`, one undo step each.
 */
export const DesignSystemRegion = memo(function DesignSystemRegion() {
  const open = useEditor((s) => s.designSystemOpen);
  return open ? <DesignSystemView /> : null;
});

function DesignSystemView() {
  const { t } = useTranslation();
  const doc = useLive((s) => s.doc);
  const client = useLiveClient();
  const editor = useEditorActions();
  const apply = useApplyOps();
  const { data: loaded } = useWorkspaceLibraries(doc?.id ?? null);
  const libraries = useMemo(() => (loaded ?? []).filter((l) => l.loaded).map((l) => ({ id: l.id, name: l.name, version: l.loadedVersion || l.version })), [loaded]);
  const { openLibrary } = useOpenInLibrary();
  const data = useMemo(() => (doc ? designSystemData(doc, libraries, true, t("frontends.designSystem.rules.groupFallback"), t("frontends.designSystem.tokens.groupFallback")) : null), [doc, libraries, t]);
  const newRuleId = useMemo(() => (doc ? nextRuleId(doc) : "r1"), [doc]);
  const lintDoc = useDeferredValue(doc);
  const lintCounts = useMemo(() => (lintDoc ? ruleFindingCounts(lintDoc) : undefined), [lintDoc]);

  const onSaveRule = useCallback(
    async (rule: DesignRule, previousId: string | null) => {
      const cur = client.store.state.doc;
      if (!cur) throw new Error("");
      const ok = await apply([saveRuleOp(cur, rule, previousId)], t("app.shell.labels.saveDesignRule"));
      if (!ok) throw new Error("");
    },
    [client, apply, t],
  );
  const onDeleteRule = useCallback(
    async (id: string) => {
      const cur = client.store.state.doc;
      if (!cur) throw new Error("");
      const ok = await apply([deleteRuleOp(cur, id)], t("app.shell.labels.deleteDesignRule"));
      if (!ok) throw new Error("");
    },
    [client, apply, t],
  );
  const onOpenComponent = useCallback(
    (id: string) => {
      const cur = client.store.state.doc;
      if (!cur) return;
      editor.setPage(pageOf(cur, id));
      editor.select([id]);
      editor.focus({ nodes: [id] });
    },
    [client, editor],
  );

  if (!data) return null;
  return (
    <div className="absolute inset-0 z-20 bg-canvas" data-testid="design-system-view">
      <DesignSystemPage sections={data.sections} modes={data.modes} counts={data.counts} lintCounts={lintCounts} ruleOptions={data.ruleOptions} newRuleId={newRuleId} onSaveRule={onSaveRule} onDeleteRule={onDeleteRule} onOpenComponent={onOpenComponent} onOpenLibrary={openLibrary} />
    </div>
  );
}
