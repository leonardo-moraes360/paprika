import { describe, expect, it } from "vitest";
import { toVersionInfo } from "./version";

describe("toVersionInfo", () => {
  it("maps the server status", () => {
    expect(
      toVersionInfo({
        version: "0.1.0+src",
        install: "compose",
        check: { enabled: true, locked: "" },
        latest: { version: "0.2.0", url: "https://github.com/leonardo-moraes360/paprika/releases/tag/v0.2.0" },
        checkedAt: "2026-12-03T12:00:00Z",
        updateAvailable: true,
      }),
    ).toEqual({
      version: "0.1.0+src",
      install: "compose",
      enabled: true,
      locked: "",
      latest: { version: "0.2.0", url: "https://github.com/leonardo-moraes360/paprika/releases/tag/v0.2.0" },
      checkedAt: Date.parse("2026-12-03T12:00:00Z"),
      updateAvailable: true,
    });
  });

  it("drops a link that is not GitHub and falls back on unknown values", () => {
    const info = toVersionInfo({
      version: "0.1.0",
      install: "spaceship",
      check: { enabled: true, locked: "???" },
      latest: { version: "0.2.0", url: "https://evil.example/paprika" },
      updateAvailable: true,
    });
    expect(info).toMatchObject({ install: "source", locked: "dev", updateAvailable: false });
    expect(info?.latest).toBeUndefined();
  });

  it("has nothing without a version", () => {
    expect(toVersionInfo(undefined)).toBeUndefined();
  });
});
