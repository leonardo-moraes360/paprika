import { modeOf, nodeGradient, type Document, type Node } from "@paprika/core";
import { useTranslation } from "react-i18next";
import { ColorValueField } from "../fields/color-value-field";
import { PanelSection } from "../panel-section";
import type { SetProps } from "../types";
import { BorderFields } from "./border-fields";
import { ContourControl, ContourPathRow, contourOf, EllipseNote } from "./contour-fields";
import { GradientEditor, GradientKindControl } from "./gradient-fields";
import { hasCornerRadius, hasPlainRadius, RadiusFields } from "./radius-fields";

export type AppearanceSectionProps = {
  doc: Document;
  node: Exclude<Node, { type: "group" | "connector" | "page" }>;
  set: SetProps;
  onError?: (message: string) => void;
};

export function AppearanceSection({ doc, node, set, onError }: AppearanceSectionProps) {
  const { t } = useTranslation();
  const mode = modeOf(doc, node);
  const fill = "fill" in node ? (node.fill as string | undefined) : undefined;
  const gradient = nodeGradient(node);
  const contour = node.type === "frame" ? contourOf(node) : undefined;
  const pathContour = node.type === "frame" && contour === "path" ? node.contourPath : undefined;
  const radius = contour !== "ellipse" && contour !== "path" && (hasCornerRadius(node) || hasPlainRadius(node));
  return (
    <PanelSection id="appearance" title={t("frontends.propertiesPanel.fill.title")} defaultOpen>
      <GradientKindControl node={node} fill={fill} set={set} noConic={!!pathContour} />
      {gradient ? (
        <GradientEditor doc={doc} node={node} mode={mode} set={set} />
      ) : (
        <ColorValueField doc={doc} mode={mode} showLabel label={t("frontends.propertiesPanel.fill.color")} value={fill} onCommit={(value) => set({ fill: value }, t("frontends.propertiesPanel.ops.fill"))} />
      )}
      {node.type === "frame" ? <ContourControl node={node} set={set} /> : null}
      {contour === "ellipse" ? <EllipseNote /> : null}
      {node.type === "frame" && pathContour ? <ContourPathRow doc={doc} node={node} contourPath={pathContour} set={set} onError={onError} /> : null}
      {radius ? <RadiusFields node={node} set={set} /> : null}
      <BorderFields doc={doc} node={node} mode={mode} set={set} />
    </PanelSection>
  );
}
