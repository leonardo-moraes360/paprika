import type { OpenTransitionMode } from "./open-transition-mode";

/**
 * Timing of the passage from the overview to the canvas (design "App · nova interface", page "2 · Editor",
 * "Transição da home para o canvas"). The CSS in `styles.css` (`.brand-pattern*`, `::view-transition-*`) uses the
 * same numbers.
 */
export const OPEN_TIMING = {
  /** A document shown before this opens straight from the card, and the pattern never appears. */
  threshold: 300,
  /** The pattern fades in over the screen. */
  fadeIn: 300,
  /** One full color ↔ monochrome cycle (two 300 ms swaps): the least the pattern stays after its fade-in. */
  cycle: 600,
  /** The pattern fades out and the canvas comes in (also the length of the card → canvas morph). */
  out: 250,
  /** With `prefers-reduced-motion`: a plain fade, no pattern. */
  reduced: 150,
  /** Past this the canvas route takes over and shows its own opening state. */
  settle: 5000,
  /** How long to wait for the route to be in the DOM inside a view transition. */
  commit: 1000,
} as const;

export type OpenTransitionKind = "open-fade" | "open-card" | "open-reveal";
export type OpenPath = "plain" | "fade" | "card" | "pattern" | "pattern-simple";

type ViewTransitionLike = { finished: Promise<unknown> };

export type OpenTransitionDeps = {
  /** `document.startViewTransition` bound to the document, or `null` where the browser has none. */
  startViewTransition: ((update: () => Promise<void>) => ViewTransitionLike) | null;
  /** `simple` never calls `startViewTransition` (see `open-transition-mode.ts`); absent means `view`. */
  mode?: OpenTransitionMode;
  reducedMotion: boolean;
  /** `<html>`: carries `data-view-transition` (which CSS applies) and the card's box (`--open-*`). */
  root: HTMLElement;
  /** The card that was opened, when it is on screen (a new workspace has none). */
  card: HTMLElement | null;
  /** Resolves `true` once the document of the workspace is in hand, `false` after `ms` (or when the server refuses it). */
  ready: (ms: number) => Promise<boolean>;
  /** Goes to the canvas route. */
  navigate: () => Promise<unknown>;
  /** Resolves once the canvas route is in the DOM (or after `ms`). */
  committed: (ms: number) => Promise<void>;
  showPattern: () => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

/** Where the card sits, as insets from each edge of the viewport: the shape the canvas grows from. */
export function cardInsets(card: HTMLElement | null, width: number, height: number) {
  if (!card) return { top: 0, right: 0, bottom: 0, left: 0 };
  const box = card.getBoundingClientRect();
  return {
    top: Math.max(0, box.top),
    right: Math.max(0, width - box.right),
    bottom: Math.max(0, height - box.bottom),
    left: Math.max(0, box.left),
  };
}

async function run(deps: OpenTransitionDeps, kind: OpenTransitionKind) {
  const { root } = deps;
  root.dataset.viewTransition = kind;
  try {
    const transition = (deps.startViewTransition as NonNullable<OpenTransitionDeps["startViewTransition"]>)(async () => {
      await deps.navigate();
      await deps.committed(OPEN_TIMING.commit);
    });
    await transition.finished;
  } catch {
    // A skipped or failed transition still navigated (or the route reports its own failure): nothing to undo.
  } finally {
    delete root.dataset.viewTransition;
    if (deps.card) deps.card.style.removeProperty("view-transition-name");
  }
}

/**
 * Opens a workspace from its card.
 * - No View Transitions API: navigates (the route shows its own opening state).
 * - `simple` mode (no hardware graphics, or forced), where the API exists: no view transition. With `prefers-reduced-motion` or the document in
 *   hand within 300 ms it navigates; otherwise the brand pattern covers the wait as below, and the route replaces it.
 * - `prefers-reduced-motion`: a 150 ms fade, no pattern.
 * - Document in hand within 300 ms: the card becomes the canvas (shared element `paprika-open`), 250 ms.
 * - Otherwise: the brand pattern covers the screen (300 ms fade-in), swaps colors every 300 ms while the document
 *   loads, for at least one cycle, then fades out in 250 ms while the canvas grows out of the card's box.
 */
export async function openWithTransition(deps: OpenTransitionDeps): Promise<OpenPath> {
  if (!deps.startViewTransition) {
    await deps.navigate();
    return "plain";
  }
  if (deps.mode === "simple") return openSimple(deps);
  if (deps.reducedMotion) {
    await run(deps, "open-fade");
    return "fade";
  }
  const insets = cardInsets(deps.card, deps.root.clientWidth || window.innerWidth, deps.root.clientHeight || window.innerHeight);
  for (const [side, value] of Object.entries(insets)) deps.root.style.setProperty(`--open-${side}`, `${value}px`);
  if (await deps.ready(OPEN_TIMING.threshold)) {
    if (deps.card) deps.card.style.setProperty("view-transition-name", "paprika-open");
    await run(deps, "open-card");
    return "card";
  }
  await holdPattern(deps);
  await run(deps, "open-reveal");
  return "pattern";
}

async function holdPattern(deps: OpenTransitionDeps) {
  deps.showPattern();
  const shownAt = deps.now();
  await deps.ready(OPEN_TIMING.settle);
  const least = OPEN_TIMING.fadeIn + OPEN_TIMING.cycle - (deps.now() - shownAt);
  if (least > 0) await deps.sleep(least);
}

async function openSimple(deps: OpenTransitionDeps): Promise<OpenPath> {
  if (deps.reducedMotion || (await deps.ready(OPEN_TIMING.threshold))) {
    await deps.navigate();
    return "plain";
  }
  await holdPattern(deps);
  await deps.navigate();
  return "pattern-simple";
}
