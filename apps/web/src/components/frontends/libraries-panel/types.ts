export type ComponentEntry = {
  /** Component id in its source (a library's key, or a node id here). */
  key: string;
  name: string;
  /** Short line under the name (its props, or "local"). */
  detail?: string;
  /** Set for a library's component; absent for one of this workspace. */
  libraryId?: string;
};

export type ComponentGroup = {
  id: string;
  title: string;
  items: readonly ComponentEntry[];
  /** A newer version of this library is on offer (not skipped): its number. */
  update?: number;
};

export type LibrariesPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headingId?: string;
  query: string;
  onQueryChange: (query: string) => void;
  groups: readonly ComponentGroup[];
  loading?: boolean;
  error?: string;
  /** No library is loaded here: the panel offers to load one. */
  noLibraries: boolean;
  onLoadLibrary: () => void;
  /** Puts an instance in the page in view (the keyboard way to what dragging does). */
  onInsert: (entry: ComponentEntry) => void;
  /** Opens the update of a group's library (`ComponentGroup.update`). Absent, no button. */
  onReviewUpdate?: (groupId: string) => void;
  className?: string;
};
