import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardInsets, OPEN_TIMING, openWithTransition, type OpenTransitionDeps } from "./open-transition";

type Log = string[];

function setup(over: Partial<OpenTransitionDeps> & { readyAt?: number | null } = {}) {
  const log: Log = [];
  const root = document.createElement("html");
  const card = document.createElement("li");
  card.getBoundingClientRect = () => ({ top: 100, left: 40, right: 340, bottom: 300, width: 300, height: 200, x: 40, y: 100, toJSON: () => ({}) });
  const readyAt = over.readyAt === undefined ? 0 : over.readyAt;
  const ready = (ms: number) =>
    new Promise<boolean>((resolve) => {
      const left = readyAt === null ? Infinity : Math.max(0, readyAt - Date.now());
      if (left <= ms) setTimeout(() => resolve(true), left);
      else setTimeout(() => resolve(false), ms);
    });
  const deps: OpenTransitionDeps = {
    startViewTransition: (update) => {
      log.push(`vt:${root.dataset.viewTransition}:${card.style.getPropertyValue("view-transition-name") || "-"}`);
      return { finished: update().then(() => log.push("vt:done")) };
    },
    reducedMotion: false,
    root,
    card,
    ready,
    navigate: async () => {
      log.push(`navigate@${Date.now()}`);
    },
    committed: async () => {},
    showPattern: () => log.push(`pattern@${Date.now()}`),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...over,
  };
  return { deps, log, root, card };
}

describe("openWithTransition", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it("navigates directly where the browser has no View Transitions API", async () => {
    const { deps, log } = setup({ startViewTransition: null });
    await expect(openWithTransition(deps)).resolves.toBe("plain");
    expect(log).toEqual(["navigate@0"]);
  });

  it("only fades with prefers-reduced-motion: no pattern, no shared card", async () => {
    const { deps, log, root } = setup({ reducedMotion: true, readyAt: null });
    await expect(openWithTransition(deps)).resolves.toBe("fade");
    expect(log).toEqual(["vt:open-fade:-", "navigate@0", "vt:done"]);
    expect(root.dataset.viewTransition).toBeUndefined();
  });

  it("turns the card into the canvas when the document is in hand within 300 ms, and the pattern never appears", async () => {
    const { deps, log, root, card } = setup({ readyAt: 120 });
    const done = openWithTransition(deps);
    await vi.advanceTimersByTimeAsync(120);
    await expect(done).resolves.toBe("card");
    expect(log).toEqual(["vt:open-card:paprika-open", "navigate@120", "vt:done"]);
    expect(root.dataset.viewTransition).toBeUndefined();
    expect(card.style.getPropertyValue("view-transition-name")).toBe("");
    expect(root.style.getPropertyValue("--open-top")).toBe("100px");
  });

  it("shows the pattern from 300 ms and keeps it for the fade-in plus one full cycle before revealing the canvas", async () => {
    const { deps, log } = setup({ readyAt: 400 });
    const done = openWithTransition(deps);
    await vi.advanceTimersByTimeAsync(OPEN_TIMING.threshold);
    expect(log).toEqual(["pattern@300"]);
    await vi.advanceTimersByTimeAsync(OPEN_TIMING.fadeIn + OPEN_TIMING.cycle);
    await expect(done).resolves.toBe("pattern");
    expect(log).toEqual(["pattern@300", "vt:open-reveal:-", "navigate@1200", "vt:done"]);
  });

  it("keeps the pattern while the document loads, then reveals the canvas right away", async () => {
    const { deps, log } = setup({ readyAt: 2000 });
    const done = openWithTransition(deps);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(done).resolves.toBe("pattern");
    expect(log).toEqual(["pattern@300", "vt:open-reveal:-", "navigate@2000", "vt:done"]);
  });

  it("hands over to the canvas route when the document does not come", async () => {
    const { deps, log } = setup({ readyAt: null });
    const done = openWithTransition(deps);
    await vi.advanceTimersByTimeAsync(OPEN_TIMING.threshold + OPEN_TIMING.settle);
    await expect(done).resolves.toBe("pattern");
    expect(log.at(-2)).toBe(`navigate@${OPEN_TIMING.threshold + OPEN_TIMING.settle}`);
  });

  it("clears the transition state even when the transition fails", async () => {
    const { deps, root, card } = setup({ startViewTransition: () => ({ finished: Promise.reject(new Error("skipped")) }) });
    const done = openWithTransition(deps);
    await vi.advanceTimersByTimeAsync(0);
    await expect(done).resolves.toBe("card");
    expect(root.dataset.viewTransition).toBeUndefined();
    expect(card.style.getPropertyValue("view-transition-name")).toBe("");
  });

  describe("simple mode", () => {
    it("never starts a view transition and navigates when the document is in hand within 300 ms", async () => {
      const { deps, log, root } = setup({ mode: "simple", readyAt: 120 });
      const done = openWithTransition(deps);
      await vi.advanceTimersByTimeAsync(120);
      await expect(done).resolves.toBe("plain");
      expect(log).toEqual(["navigate@120"]);
      expect(root.dataset.viewTransition).toBeUndefined();
    });

    it("covers a slow load with the pattern for the fade-in plus one cycle, then navigates without a view transition", async () => {
      const { deps, log } = setup({ mode: "simple", readyAt: 400 });
      const done = openWithTransition(deps);
      await vi.advanceTimersByTimeAsync(OPEN_TIMING.threshold);
      expect(log).toEqual(["pattern@300"]);
      await vi.advanceTimersByTimeAsync(OPEN_TIMING.fadeIn + OPEN_TIMING.cycle);
      await expect(done).resolves.toBe("pattern-simple");
      expect(log).toEqual(["pattern@300", "navigate@1200"]);
    });

    it("still navigates at once where the browser has no View Transitions API", async () => {
      const { deps, log } = setup({ mode: "simple", startViewTransition: null, readyAt: null });
      await expect(openWithTransition(deps)).resolves.toBe("plain");
      expect(log).toEqual(["navigate@0"]);
    });

    it("navigates at once with prefers-reduced-motion", async () => {
      const { deps, log } = setup({ mode: "simple", reducedMotion: true, readyAt: null });
      await expect(openWithTransition(deps)).resolves.toBe("plain");
      expect(log).toEqual(["navigate@0"]);
    });
  });
});

describe("cardInsets", () => {
  it("measures the card from each edge of the viewport, and fills it without a card", () => {
    const card = document.createElement("div");
    card.getBoundingClientRect = () => ({ top: 10, left: 20, right: 220, bottom: 110, width: 200, height: 100, x: 20, y: 10, toJSON: () => ({}) });
    expect(cardInsets(card, 1000, 800)).toEqual({ top: 10, right: 780, bottom: 690, left: 20 });
    expect(cardInsets(null, 1000, 800)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});
