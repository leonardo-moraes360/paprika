"use client";

import { createParts, type PartProps } from "@ui-sdk/react/primitive";
import { focusRing, slot } from "@/lib/utils";
import {
  sectionResize,
  type SectionResizeOptions,
  type SectionResizePlan,
} from "./section-resize";

export { sectionSizeVar, type SectionResizePlan } from "./section-resize";

const parts = createParts(sectionResize, { root: "div" });

export const sectionMinSize = 92;

export type SectionMeasure = { id: string; height: number; min: number };

export function stackPlan(
  above: SectionMeasure,
  below: readonly SectionMeasure[],
  max: number,
): SectionResizePlan {
  return {
    value: above.height,
    min: above.min,
    max: Math.max(above.min, max),
    sizes: (value) => {
      const sizes: Record<string, number> = { [above.id]: value };
      let take = value - above.height;
      for (const section of below) {
        if (take <= 0) break;
        const give = Math.min(take, Math.max(0, section.height - section.min));
        if (give <= 0) continue;
        sizes[section.id] = Math.round(section.height - give);
        take -= give;
      }
      return sizes;
    },
  };
}

export type SectionDividerProps = SectionResizeOptions &
  Omit<PartProps<"div">, "children"> & { controls: string; className?: string };

export function SectionDivider({ className, ...props }: SectionDividerProps) {
  return (
    <parts.Root
      className={slot(
        `relative z-5 -my-1 h-2 shrink-0 cursor-row-resize touch-none outline-none after:pointer-events-none after:absolute after:inset-x-0 after:top-[3px] after:h-0.5 hover:after:bg-select data-dragging:after:bg-select focus-visible:after:bg-select data-disabled:cursor-default data-disabled:hover:after:bg-transparent ${focusRing} focus-visible:outline-offset-0`,
        className,
      )}
      {...props}
    />
  );
}
