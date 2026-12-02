import { describe, expect, it } from "vitest";
import {
  nextPlaybackStep,
  playbackSequence,
  playbackTag,
} from "./pixel-playback";

describe("pixel playback", () => {
  it("plays every frame without a tag, and each tag direction like Aseprite", () => {
    expect(playbackSequence(4, null)).toEqual([0, 1, 2, 3]);
    expect(
      playbackSequence(6, { from: 1, to: 4, direction: "forward" }),
    ).toEqual([1, 2, 3, 4]);
    expect(
      playbackSequence(6, { from: 1, to: 4, direction: "reverse" }),
    ).toEqual([4, 3, 2, 1]);
    expect(
      playbackSequence(6, { from: 1, to: 4, direction: "pingpong" }),
    ).toEqual([1, 2, 3, 4, 3, 2]);
    expect(
      playbackSequence(6, { from: 1, to: 4, direction: "pingpong_reverse" }),
    ).toEqual([4, 3, 2, 1, 2, 3]);
    expect(
      playbackSequence(3, { from: 1, to: 9, direction: "forward" }),
    ).toEqual([1, 2]);
  });

  it("plays the tag that holds the current frame", () => {
    const tags = [
      { name: "idle", from: 0, to: 1 },
      { name: "walk", from: 2, to: 5 },
    ];
    expect(playbackTag(tags, 3)?.name).toBe("walk");
    expect(playbackTag(tags, 7)).toBeNull();
  });

  it("steps along the sequence, wraps when looping and stops at the end otherwise", () => {
    const seq = [1, 2, 3, 2];
    expect(nextPlaybackStep(seq, 1, 2, true)).toEqual({ frame: 3, index: 2 });
    expect(nextPlaybackStep(seq, 3, 2, true)).toEqual({ frame: 1, index: 0 });
    expect(nextPlaybackStep(seq, 3, 2, false)).toBeNull();
    expect(nextPlaybackStep(seq, 0, 3, true)).toEqual({ frame: 2, index: 3 });
  });
});
