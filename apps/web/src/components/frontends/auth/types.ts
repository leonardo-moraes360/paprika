/** Why a step did not go through, as the owner of the screen reads it from the server's answer. */
export type AuthFailureKind = "wrong-password" | "wrong-code" | "weak-password" | "rate-limited" | "expired" | "busy" | "other";

export type AuthFailure = { kind: AuthFailureKind; message?: string; retryAfter?: number };

/** A submit answers nothing when it went through (the owner moves to the next screen) or the failure to show. */
export type AuthSubmit<A extends unknown[]> = (...args: A) => Promise<AuthFailure | undefined>;

export type SetupProfileScreenProps = {
  minPassword: number;
  /** ISO time the setup claim of this browser ends. */
  expiresAt?: string;
  onSubmit: AuthSubmit<[name: string, password: string]>;
};

export type SetupCodesScreenProps = {
  codes: string[];
  onConfirm: AuthSubmit<[code: string]>;
};

export type UnlockScreenProps = {
  /** `locked`: the server restarted; `signin`: it is open but this browser has no session. */
  variant: "locked" | "signin";
  onUnlock: AuthSubmit<[password: string]>;
  onUseCode: () => void;
  now?: number;
};

export type RecoveryScreenProps = {
  minPassword: number;
  onSubmit: AuthSubmit<[code: string, newPassword: string]>;
  onBack: () => void;
  now?: number;
};

export type SetupBusyScreenProps = {
  /** Address of the browser that holds the setup; absent when nobody started it and this browser is not on the same computer. */
  from?: string;
  startedAt?: string;
  expiresAt?: string;
};

export type SetupExpiredScreenProps = {
  onReload: () => void;
};
