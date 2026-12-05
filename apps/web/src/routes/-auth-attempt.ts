import type { AuthFailure } from "@/components/frontends/auth";
import { ApiError } from "@/data/api";

/** Turns a refused auth request into what the screen shows; anything else is not a refusal and goes up. */
export type Refusals = { unauthorized?: AuthFailure["kind"]; badRequest?: AuthFailure["kind"] };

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

export async function attempt(run: () => Promise<unknown>, kinds: Refusals): Promise<AuthFailure | undefined> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return failure(error, kinds);
  }
}
