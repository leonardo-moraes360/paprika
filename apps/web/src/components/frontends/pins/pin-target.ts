import type { AppT } from "@/i18n/resources";
import type { PinRecipient, PinTarget } from "./types";

export function targetLabel(t: AppT, target: PinTarget): string {
  if (target.kind === "node") return target.name;
  if (target.kind === "area") return t("frontends.pins.area", { width: Math.round(target.width), height: Math.round(target.height) });
  return t("frontends.pins.missingTarget");
}

export function recipientLabel(t: AppT, to: PinRecipient): string {
  switch (to.kind) {
    case "any-agent":
      return t("frontends.pins.anyAgent");
    case "agent":
      return to.name;
    case "everyone":
      return to.team ? t("frontends.pins.everyone") : t("frontends.pins.note");
    case "person":
      return to.you ? t("frontends.pins.you") : to.name;
  }
}

export const forAgents = (to: PinRecipient) => to.kind === "any-agent" || to.kind === "agent";

export const recipientTone = (to: PinRecipient) => (to.kind === "person" ? to.tone : undefined);
