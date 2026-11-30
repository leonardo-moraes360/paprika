import type { GridPlace, Layout } from "@paprika/core";

export type TrackValue = number | string;
export type TrackKind = "px" | "fr" | "hug";

export const MAX_TRACKS = 24;
export const DEFAULT_COLUMNS: readonly TrackValue[] = ["1fr", "1fr"];

export function trackKind(track: TrackValue): TrackKind {
  if (track === "hug") return "hug";
  if (typeof track === "string" && !track.startsWith("$") && track.endsWith("fr")) return "fr";
  return "px";
}

export function trackAmount(track: TrackValue): number | string | undefined {
  const kind = trackKind(track);
  if (kind === "hug") return undefined;
  if (kind === "fr") return Number.parseFloat(track as string);
  return track;
}

export function withKind(track: TrackValue, kind: TrackKind, measured: number | undefined): TrackValue {
  if (trackKind(track) === kind) return track;
  if (kind === "hug") return "hug";
  if (kind === "fr") return "1fr";
  return Math.max(0, Math.round(measured ?? 100));
}

export function withAmount(track: TrackValue, amount: number | string): TrackValue {
  if (typeof amount === "string") return amount;
  return trackKind(track) === "fr" ? `${Math.max(0.01, amount)}fr` : Math.max(0, amount);
}

export function gapsLinked(layout: Layout): boolean {
  return layout.columnGap === undefined && layout.rowGap === undefined;
}

export function withoutKeys<T extends object>(value: T, keys: readonly string[]): T {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) as T;
}

export function linkGaps(layout: Layout): Layout {
  const gap = layout.columnGap ?? layout.rowGap ?? layout.gap;
  return { ...withoutKeys(layout, ["columnGap", "rowGap"]), gap };
}

export function unlinkGaps(layout: Layout): Layout {
  return { ...layout, columnGap: layout.gap, rowGap: layout.gap };
}

export function placeAfter(place: GridPlace | undefined, key: "start" | "span", value: number | undefined): GridPlace | null {
  const next: GridPlace = { ...place };
  if (value === undefined || (key === "span" && value === 1)) delete next[key];
  else next[key] = value;
  return next.start === undefined && next.span === undefined ? null : next;
}

export function spanOverflow(place: GridPlace | undefined, declared: number | undefined): number | null {
  if (declared === undefined) return null;
  const end = (place?.start ?? 1) + (place?.span ?? 1) - 1;
  return end > declared ? end : null;
}
