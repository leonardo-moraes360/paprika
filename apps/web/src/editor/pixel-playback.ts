import type { PixelTimelineTag } from "@/components/frontends/pixel-editor";

export function playbackSequence(
  count: number,
  tag: Pick<PixelTimelineTag, "from" | "to" | "direction"> | null,
): number[] {
  if (!tag) return Array.from({ length: count }, (_, i) => i);
  const from = Math.max(0, Math.min(count - 1, Math.min(tag.from, tag.to)));
  const to = Math.max(0, Math.min(count - 1, Math.max(tag.from, tag.to)));
  const up = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const down = [...up].reverse();
  switch (tag.direction) {
    case "reverse":
      return down;
    case "pingpong":
      return [...up, ...down.slice(1, -1)];
    case "pingpong_reverse":
      return [...down, ...up.slice(1, -1)];
    default:
      return up;
  }
}

export function playbackTag<T extends Pick<PixelTimelineTag, "from" | "to">>(
  tags: readonly T[],
  frame: number,
): T | null {
  return (
    tags.find(
      (t) => frame >= Math.min(t.from, t.to) && frame <= Math.max(t.from, t.to),
    ) ?? null
  );
}

export type PlaybackStep = { frame: number; index: number } | null;

export function nextPlaybackStep(
  sequence: readonly number[],
  index: number,
  frame: number,
  loop: boolean,
): PlaybackStep {
  const at = sequence[index] === frame ? index : sequence.indexOf(frame);
  const next = at + 1;
  if (next < sequence.length) return { frame: sequence[next]!, index: next };
  return loop && sequence.length > 0 ? { frame: sequence[0]!, index: 0 } : null;
}
