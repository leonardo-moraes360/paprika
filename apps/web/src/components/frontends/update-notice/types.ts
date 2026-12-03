export type UpdateInstall = "compose" | "image" | "source";

export type UpdateLock = "" | "env" | "dev";

export type VersionInfo = {
  version: string;
  install: UpdateInstall;
  enabled: boolean;
  locked: UpdateLock;
  latest?: { version: string; url: string };
  checkedAt?: number;
  error?: string;
  updateAvailable: boolean;
};

export type AboutDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: VersionInfo;
  onEnabledChange: (enabled: boolean) => Promise<unknown>;
  onCheckNow: () => Promise<unknown>;
  /** Opens the suggestion dialog; without it the block is not shown. */
  onOpenSuggestion?: () => void;
};

export type UpdateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: VersionInfo;
  onSkip: (version: string) => void;
};
