import { forAgents } from "./pin-target";
import type { PinAudience, PinEntry, PinFilter } from "./types";

export function inAudience(pin: PinEntry, audience: PinAudience): boolean {
  if (audience === "mine") return pin.forMe;
  if (audience === "agents") return forAgents(pin.to);
  return true;
}

export function audienceCounts(pins: readonly PinEntry[]) {
  const open = pins.filter((pin) => pin.status !== "resolved");
  return { mine: open.filter((pin) => pin.forMe).length, agents: open.filter((pin) => forAgents(pin.to)).length };
}

export function pinCounts(pins: readonly PinEntry[]) {
  const resolved = pins.filter((pin) => pin.status === "resolved").length;
  return { open: pins.length - resolved, resolved, all: pins.length };
}

export function filterPins(pins: readonly PinEntry[], filter: PinFilter, audience: PinAudience = "all"): PinEntry[] {
  const seen = pins.filter((pin) => inAudience(pin, audience));
  if (filter === "all") return seen;
  return seen.filter((pin) => (filter === "resolved") === (pin.status === "resolved"));
}
