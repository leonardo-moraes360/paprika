export type PageEntry = {
  id: string;
  name: string;
  agents?: number;
  hasContent?: boolean;
  /** The page is open and its content is on its way from the server (ADR 0008). */
  loading?: boolean;
};

export type PagesPanelProps = {
  pages: readonly PageEntry[];
  activePageId?: string | null;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onCopyLink?: (id: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  storageKey?: string;
  listMaxHeight?: number;
  fill?: boolean;
  headingId?: string;
  className?: string;
};
