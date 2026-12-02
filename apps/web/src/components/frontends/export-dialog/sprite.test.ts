import { describe, expect, it } from "vitest";
import {
  playOrder,
  sheetSize,
  spriteRun,
  spriteSummary,
  initialSpriteState,
} from "./sprite";

describe("sprite export helpers", () => {
  it("plays the directions like the server", () => {
    expect(playOrder([1, 2, 3, 4], "pingpong")).toEqual([1, 2, 3, 4, 3, 2]);
    expect(playOrder([1, 2, 3], "pingpong_reverse")).toEqual([3, 2, 1, 2]);
    expect(playOrder([1, 2], "pingpong")).toEqual([1, 2]);
    expect(playOrder([1, 2], "reverse")).toEqual([2, 1]);
  });

  it("measures the sheet like the server", () => {
    expect(sheetSize(256, 256, 10, 2, "packed")).toEqual({
      width: 4 * 256 + 3 * 2,
      height: 3 * 256 + 2 * 2,
    });
    expect(sheetSize(4, 2, 3, 1, "columns")).toEqual({ width: 4, height: 8 });
  });

  it("falls back to every frame for an unknown tag and sums the durations", () => {
    const sprite = {
      gridWidth: 2,
      gridHeight: 1,
      durations: [100, 50, 200],
      tags: [{ name: "walk", from: 1, to: 2, direction: "reverse" }],
    };
    expect(spriteRun(sprite, "run").frames).toEqual([0, 1, 2]);
    expect(
      spriteSummary(
        sprite,
        "webp",
        { ...initialSpriteState, tag: "walk" },
        "x",
      ),
    ).toEqual({ kind: "animation", count: 2, width: 2, height: 1, ms: 250 });
  });
});
