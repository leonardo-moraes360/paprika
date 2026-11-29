import { createContext, useContext } from "react";

/**
 * Arms the owner's node picker over the canvas: the next click on the canvas hands the id of the layer under the pointer (or
 * `null` on empty canvas) to `onNode`, which answers `true` when it took it (the picker disarms) or `false` to keep waiting.
 * Escape disarms it. `active` says that a pick is waiting. Absent, the panel shows no button that picks on the canvas.
 */
export type PickNode = {
  begin: (onNode: (id: string | null) => boolean) => void;
  cancel: () => void;
  active: boolean;
};

export const PickNodeContext = createContext<PickNode | undefined>(undefined);

export const usePickNode = () => useContext(PickNodeContext);
