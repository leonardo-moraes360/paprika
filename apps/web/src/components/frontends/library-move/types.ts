/** A page that can move into a new library, with how many components it holds. */
export type MovablePage = { id: string; name: string; components: number };

export type LibraryMoveDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: readonly MovablePage[];
  selected: readonly string[];
  onSelectedChange: (ids: string[]) => void;
  /** The name the field starts with (the first chosen page's). */
  defaultName: string;
  error?: string;
  pending?: boolean;
  onMove: (name: string, pages: string[]) => void;
};
