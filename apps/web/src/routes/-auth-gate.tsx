import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  RecoveryScreen,
  SetupBusyScreen,
  SetupCodesScreen,
  SetupExpiredScreen,
  SetupProfileScreen,
  UnlockScreen,
  type AuthFailure,
} from "@/components/frontends/auth";
import { ApiError } from "@/data/api";
import { useAuthActions, useAuthState } from "@/data/queries/auth";
import { showStatusToast } from "@/lib/notify";

const setupWindowMs = 30 * 60 * 1000;

/** Turns a refused auth request into what the screen shows; anything else is not a refusal and goes up. */
type Refusals = { unauthorized?: AuthFailure["kind"]; badRequest?: AuthFailure["kind"] };

function failure(error: unknown, kinds: Refusals): AuthFailure {
  if (!(error instanceof ApiError) || error.code !== "http") return { kind: "other", message: error instanceof Error ? error.message : undefined };
  switch (error.status) {
    case 401:
      return { kind: kinds.unauthorized ?? "other", message: error.message };
    case 400:
      return { kind: kinds.badRequest ?? "other", message: error.message };
    case 409:
      return { kind: "busy" };
    case 410:
      return { kind: "expired" };
    case 429:
      return { kind: "rate-limited", retryAfter: error.retryAfter ?? 1 };
    default:
      return { kind: "other", message: error.message };
  }
}

async function attempt(run: () => Promise<unknown>, kinds: Refusals): Promise<AuthFailure | undefined> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return failure(error, kinds);
  }
}

/**
 * The login of the owner (ADR 0015, PAP-A-185). Without `serve --login` it renders the app as it is; with it, only these screens open
 * until the first setup ends or the password unlocks, so the canvas and its socket never start against a 423.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const auth = useAuthState();
  const actions = useAuthActions();
  const [codes, setCodes] = useState<string[]>();
  const [recovery, setRecovery] = useState(false);

  const data = auth.data;
  if (!data) return auth.isError ? <>{children}</> : null;
  if (!data.login) return <>{children}</>;
  if (data.state === "unlocked" && data.authenticated) return <>{children}</>;

  const minPassword = data.setup?.minPassword ?? 12;
  const codesLeft = (left: number) =>
    showStatusToast({ status: "warning", title: t("frontends.auth.codesLeft.title", { count: left }), description: t("frontends.auth.codesLeft.text") });

  if (data.state === "setup") {
    const setup = data.setup;
    if (setup?.expired) return <SetupExpiredScreen onReload={() => void actions.refresh()} />;
    if (setup?.claimed && !setup.mine) {
      const startedAt = setup.expiresAt ? new Date(Date.parse(setup.expiresAt) - setupWindowMs).toISOString() : undefined;
      return <SetupBusyScreen from={setup.from} startedAt={startedAt} expiresAt={setup.expiresAt} />;
    }
    if (!setup?.claimed) return <SetupBusyScreen />;
    if (codes)
      return (
        <SetupCodesScreen
          codes={codes}
          onConfirm={(code) =>
            attempt(async () => {
              await actions.confirm(code);
              setCodes(undefined);
            }, { badRequest: "wrong-code" })
          }
        />
      );
    return (
      <SetupProfileScreen
        minPassword={minPassword}
        expiresAt={setup.expiresAt}
        onSubmit={(name, password) =>
          attempt(async () => {
            const result = await actions.setup(name, password);
            setCodes(result.codes);
          }, {})
        }
      />
    );
  }

  if (recovery)
    return (
      <RecoveryScreen
        minPassword={minPassword}
        onBack={() => setRecovery(false)}
        onSubmit={(code, newPassword) =>
          attempt(async () => {
            const result = await actions.unlockWithCode(code, newPassword);
            setRecovery(false);
            codesLeft(result.recoveryCodesLeft);
          }, { unauthorized: "wrong-code" })
        }
      />
    );

  return (
    <UnlockScreen
      variant={data.state === "locked" ? "locked" : "signin"}
      onUseCode={() => setRecovery(true)}
      onUnlock={(password) =>
        attempt(async () => {
          const result = await actions.unlock(password);
          if (result.recoveryCodesLeft <= 2) codesLeft(result.recoveryCodesLeft);
        }, { unauthorized: "wrong-password" })
      }
    />
  );
}
