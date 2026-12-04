/** One line of "what changed since the last version": a component added, changed or removed, a token changed, or the design rules. */
export type LibraryChange = { kind: "added" | "changed" | "removed"; name: string } | { kind: "token"; name: string } | { kind: "rules" };

export type LibraryPublishDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  libraryName: string;
  /** The version this dialog publishes (last published + 1). */
  version: number;
  changes: readonly LibraryChange[];
  /** False while the library shares no component: nothing can go out yet. */
  ready: boolean;
  /** How many workspaces load the library and will see the update. */
  loadedBy: number;
  loading?: boolean;
  /** The preview could not be fetched. */
  loadError?: string;
  /** Publishing failed; the dialog stays open with the notes. */
  error?: string;
  publishing?: boolean;
  onPublish: (notes: string) => void;
};
