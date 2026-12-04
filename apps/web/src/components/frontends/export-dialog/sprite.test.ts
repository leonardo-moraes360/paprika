import { describe, expect, it } from "vitest";
import {
  filmstripSize,
  playOrder,
  sheetSize,
  spriteFileNames,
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

  it("names Godot .tres metadata and filmstrip PNG files", () => {
    expect(spriteFileNames("Hero", "sheet", "paprika")).toEqual([
      "Hero-sheet.png",
      "Hero-sheet.json",
    ]);
    expect(spriteFileNames("Hero", "sheet", "godot")).toEqual([
      "Hero-sheet.png",
      "Hero.tres",
    ]);
    expect(spriteFileNames("Hero", "filmstrip")).toEqual([
      "Hero-filmstrip.png",
    ]);
  });

  it("measures filmstrips and expands ping-pong frames when playOrder is enabled", () => {
    expect(filmstripSize(32, 32, 4, 1, "rows")).toEqual({
      width: 16 + 4 * 76 + 3 * 8,
      height: 16 + (32 + 18),
    });
    const sprite = {
      gridWidth: 32,
      gridHeight: 32,
      durations: [100, 100, 100, 100],
      tags: [{ name: "walk", from: 0, to: 3, direction: "pingpong" }],
    };
    expect(
      spriteSummary(
        sprite,
        "filmstrip",
        { ...initialSpriteState, tag: "walk", playOrder: true },
        "Hero",
      ),
    ).toMatchObject({ kind: "filmstrip", count: 6 });
    expect(
      spriteSummary(
        sprite,
        "filmstrip",
        { ...initialSpriteState, tag: "walk", playOrder: false },
        "Hero",
      ),
    ).toMatchObject({ kind: "filmstrip", count: 4 });
  });
});
