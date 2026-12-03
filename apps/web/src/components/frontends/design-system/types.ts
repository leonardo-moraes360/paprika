import type { DesignCheck, DesignRule } from "@paprika/core";

export type DsTokenKind = "color" | "scale" | "type" | "other";

export type DsToken = {
  name: string;
  /** The resolved value in the default mode, as text. */
  value: string;
  type?: string;
  /** Color tokens: the resolved value in each mode, in the order of `modes`. */
  modes?: string[];
  /** Scale tokens: the number, for the bar. */
  length?: number;
};

export type DsTokenGroup = { title: string; kind: DsTokenKind; tokens: DsToken[] };

export type DsComponent = {
  id: string;
  name: string;
  size?: string;
  props: string[];
  slots: string[];
  /** The component drawn from its HTML export, in a sandboxed frame. */
  preview?: { html: string; width: number; height: number };
};

export type DsComponentGroup = { title: string; components: DsComponent[] };

export type DsRule = { id: string; text: string; check?: DesignCheck; editable: boolean };

export type DsLibrary = { id: string; name: string; version: number };

/** One part of the page: what came from a library (with `library`), or what is only this workspace's (`key` "local"). */
export type DsSection = { key: string; library?: DsLibrary; tokenGroups: DsTokenGroup[]; componentGroups: DsComponentGroup[]; rules: DsRule[] };

export type DsRuleOptions = { collections: string[]; fontTokens: string[]; tokens: string[]; components: { id: string; name: string }[] };

export type DesignSystemPageProps = {
  sections: readonly DsSection[];
  modes: readonly string[];
  counts: { tokens: number; components: number; rules: number; localRules: number };
  ruleOptions: DsRuleOptions;
  /** Lint findings per rule id right now (PAP-A-144); absent means not counted. */
  lintCounts?: Readonly<Record<string, number>>;
  readOnly?: boolean;
  /** Id for a new rule. */
  newRuleId: string;
  onSaveRule: (rule: DesignRule, previousId: string | null) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onOpenComponent?: (id: string) => void;
  onOpenLibrary?: (libraryId: string) => void;
  className?: string;
};
