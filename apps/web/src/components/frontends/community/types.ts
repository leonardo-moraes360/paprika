export type CommunityFeature = "explore" | "federation";

/** What the app knows about one opt-in feature (ADR 0020 section 7). */
export type FeatureInfo = {
  on: boolean;
  /** Locked off by PAPRIKA_EXPLORE=off or PAPRIKA_FEDERATION=off. */
  locked: boolean;
  /** The consent text in force; the consent screen sends it back. */
  version: number;
  /** Who turned it on and when; `current: false` when the text changed since. */
  consent: { by: string; at: number; version: number; current: boolean } | null;
  /** False for a member who is not a team admin (or anything but a signed-in person). */
  canChange: boolean;
};

export type FederationPublished = { libraryId: string; name: string; handle: string; license: string; publishedAt: number; withdrawnAt?: number; followers: number };
export type FederationFollowed = { actor: string; acct: string; state: string; libraryId?: string; lastVersion: number; lastError?: string; polledAt?: number; withdrawnAt?: number };
export type FederationBlock = { kind: "domain" | "actor"; value: string; at: number };
/** A local library that can be published outside. */
export type PublishableLibrary = { id: string; name: string; version: number };

export type FederationInfo = FeatureInfo & {
  listening: string;
  publicUrl: string;
  published: readonly FederationPublished[];
  following: readonly FederationFollowed[];
  blocks: readonly FederationBlock[];
  queued: number;
};

export type ActionResult = void | Promise<unknown>;

export type ConsentDialogProps = {
  feature: CommunityFeature;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: FeatureInfo;
  /** Federation only: the listener and the public address of `paprika serve`, shown before turning it on. */
  listening?: string;
  publicUrl?: string;
  onAccept: (version: number) => ActionResult;
};

export type FederationsPageProps = {
  info: FederationInfo;
  libraries: readonly PublishableLibrary[];
  now?: number;
  onFollow: (acct: string) => ActionResult;
  onUnfollow: (actor: string) => ActionResult;
  onPoll: (actor: string) => ActionResult;
  onPublish: (libraryId: string, handle: string, license: string) => ActionResult;
  onWithdraw: (libraryId: string) => ActionResult;
  onBlock: (kind: "domain" | "actor", value: string) => ActionResult;
  onUnblock: (kind: "domain" | "actor", value: string) => ActionResult;
  onTurnOff: () => ActionResult;
  onTurnOn: () => void;
};
