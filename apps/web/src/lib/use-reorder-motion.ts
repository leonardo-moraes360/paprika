import { useLayoutEffect, useRef, useState, type RefObject } from "react";

type Snapshot = { tops: Map<string, number>; focused: HTMLElement | null };

const items = (root: HTMLElement) =>
  root.querySelectorAll<HTMLElement>(":scope > [data-motion-key]");

const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useReorderMotion(
  root: RefObject<HTMLElement | null>,
  order: string,
  scope = "",
) {
  const previous = useRef<{ order: string; scope: string } | null>(null);
  const pending = useRef<Snapshot | null>(null);
  const el = root.current;
  if (
    el &&
    previous.current &&
    previous.current.order !== order &&
    previous.current.scope === scope &&
    !pending.current
  ) {
    const tops = new Map<string, number>();
    for (const item of items(el))
      tops.set(item.dataset.motionKey ?? "", item.getBoundingClientRect().top);
    const active = el.ownerDocument.activeElement;
    pending.current = {
      tops,
      focused:
        active instanceof HTMLElement && el.contains(active) ? active : null,
    };
  }

  useLayoutEffect(() => {
    previous.current = { order, scope };
    const move = pending.current;
    pending.current = null;
    const list = root.current;
    if (!move || !list) return;
    if (
      move.focused?.isConnected &&
      move.focused.ownerDocument.activeElement !== move.focused
    )
      move.focused.focus();
    if (reducedMotion()) return;
    for (const item of items(list)) {
      const before = move.tops.get(item.dataset.motionKey ?? "");
      if (before === undefined) continue;
      const delta = before - item.getBoundingClientRect().top;
      if (Math.abs(delta) >= 1)
        item.animate?.(
          [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
          { duration: 200, easing: "ease-out" },
        );
    }
  }, [root, order, scope]);
}

export function usePlacedOpen(open: boolean, closeMs = 200) {
  const [placed, setPlaced] = useState(open);
  useLayoutEffect(() => {
    if (open === placed) return;
    if (open || reducedMotion()) {
      setPlaced(open);
      return;
    }
    const timer = setTimeout(() => setPlaced(false), closeMs);
    return () => clearTimeout(timer);
  }, [open, placed, closeMs]);
  return open || placed;
}
