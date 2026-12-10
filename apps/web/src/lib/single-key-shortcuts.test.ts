import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setSingleKeyShortcuts, singleKeyShortcutsOn, useSingleKeyShortcuts } from "./single-key-shortcuts";

afterEach(() => {
  setSingleKeyShortcuts(true);
  localStorage.removeItem("paprika.single-key-shortcuts");
});

describe("single-key shortcuts preference", () => {
  it("is on by default and keeps the choice in this browser", () => {
    expect(singleKeyShortcutsOn()).toBe(true);
    setSingleKeyShortcuts(false);
    expect(localStorage.getItem("paprika.single-key-shortcuts")).toBe("0");
    expect(singleKeyShortcutsOn()).toBe(false);
  });

  it("updates every reader at once, and follows another tab", () => {
    const { result } = renderHook(() => useSingleKeyShortcuts());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    act(() => {
      localStorage.setItem("paprika.single-key-shortcuts", "1");
      window.dispatchEvent(new StorageEvent("storage", { key: "paprika.single-key-shortcuts" }));
    });
    expect(result.current[0]).toBe(true);
  });
});
