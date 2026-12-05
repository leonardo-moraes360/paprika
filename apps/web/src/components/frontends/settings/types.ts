export type SettingsSection = "profile" | "security" | "agents" | "backups" | "team";

export const settingsSections: readonly SettingsSection[] = ["profile", "security", "agents", "backups", "team"];

export type AgentScope = "viewer" | "commenter" | "editor";

export type AgentTokenEntry = {
  id: string;
  name: string;
  hint: string;
  scope: AgentScope;
  createdAt: string;
  expiresAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
  active: boolean;
};

export type SessionEntry = { id: string; agent: string; from: string; createdAt: string; lastSeenAt: string; current: boolean };

export type SettingsFailure = { kind: "wrong-password" | "weak-password" | "rate-limited" | "conflict" | "other"; message?: string; retryAfter?: number };

/** A step that went through gives its value; a refused one, what to show. */
export type Outcome<T = undefined> = { ok: true; value: T } | { ok: false; failure: SettingsFailure };

export type TeamSummary = {
  name: string;
  founder: boolean;
  role: "admin" | "editor" | "commenter" | "viewer" | null;
  members: number;
  online: number;
  agentCap: "editor" | "commenter" | "viewer" | null;
};

/** `GET /api/backup/status`; `configured: false` without `serve --backup-to`. */
export type BackupStatus = {
  configured: boolean;
  destination?: string;
  everySeconds?: number;
  retention?: { daily: number; weekly: number };
  running: boolean;
  next?: string;
  last?: { at: string; ok: boolean; file?: string; size?: number; error?: string };
};

export type SettingsProps = {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onBack: () => void;
  profileName: string;
  onRenameProfile: (name: string) => Promise<Outcome>;
  /** Fingerprint of this instance's key in the team; absent without team mode. */
  deviceFingerprint?: string;
  minPassword: number;
  recoveryCodesLeft: number;
  recoveryCodesTotal: number;
  onChangePassword: (current: string, next: string) => Promise<Outcome>;
  onRegenerateCodes: (password: string) => Promise<Outcome<string[]>>;
  sessions?: readonly SessionEntry[];
  sessionsError?: string | null;
  onEndSession: (id: string) => Promise<Outcome>;
  onEndOtherSessions: () => Promise<Outcome>;
  onLockNow: () => Promise<Outcome>;
  agents?: readonly AgentTokenEntry[];
  agentsError?: string | null;
  onCreateAgent: (name: string, scope: AgentScope, expiresInDays: number) => Promise<Outcome<{ token: string; agent: AgentTokenEntry }>>;
  onRevokeAgent: (id: string) => Promise<Outcome>;
  /** Address agents use over HTTP, shown in the configuration that comes with a new token. */
  mcpUrl: string;
  /** `undefined` while unknown; `null` when the server runs without `--team`; `team: null` when there is no team yet. */
  team?: { team: TeamSummary | null } | null;
  onOpenWorkspaces: () => void;
  /** `undefined` while loading. */
  backup?: BackupStatus;
  backupError?: string | null;
  onBackupNow: () => Promise<Outcome>;
  /** Where the backup docs live, for "How to set it up". */
  backupDocsUrl: string;
  now?: number;
};
