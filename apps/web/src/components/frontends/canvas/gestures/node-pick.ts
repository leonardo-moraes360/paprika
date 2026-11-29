import type { Gesture } from "../types";

/**
 * While the node picker is armed, the next click hands the deepest layer under the pointer (or `null` on empty canvas) to the
 * owner instead of selecting it, so nothing moves and the selection stays. It acts on `pointerdown` and has nothing to follow.
 */
export const nodePick: Gesture = {
  id: "node-pick",
  accepts: (rt, event) => event.button === 0 && rt.picking(),
  start: (rt, event) => {
    event.preventDefault();
    rt.pick(rt.nodeAt(event.target));
    return undefined;
  },
};
