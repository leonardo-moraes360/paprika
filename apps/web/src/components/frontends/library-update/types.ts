/** A component of the library that changed or went away, with how many instances of it this workspace has. */
export type LibraryUpdateComponent = { name: string; instances: number; removed?: boolean };

export type LibraryUpdateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  libraryName: string;
  /** The version this workspace uses and the one on offer. */
  current: number;
  latest: number;
  /** Components that changed or were removed and that this workspace has copies of. */
  components: readonly LibraryUpdateComponent[];
  /** Instances of those components in this workspace. */
  instances: number;
  /** Components added since `current` (they arrive when first used). */
  added: number;
  /** Token names that change. */
  tokens: readonly string[];
  /** The notes of each newer version, oldest first. */
  notes: readonly { version: number; notes: string }[];
  /** Overrides that updating drops: "Button › Icon" with the reason. */
  lostOverrides: readonly { path: string; reason: string }[];
  error?: string;
  /** Which button is working. */
  pending?: "skip" | "update" | null;
  onSkip: () => void;
  onUpdate: () => void;
};
