import {
  ScrollArea as ScrollAreaPrimitive,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { ComponentProps, Ref } from "react";
import { cn, focusRing } from "@/lib/utils";

export type ScrollAreaProps = ComponentProps<typeof ScrollAreaPrimitive> & {
  label?: string;
  viewportClassName?: string;
  viewportRef?: Ref<HTMLDivElement>;
};

export function ScrollArea({ className, viewportClassName, viewportRef, label, children, type = "auto", ...props }: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive type={type} className={cn("relative min-h-0 overflow-hidden", className)} {...props}>
      <ScrollAreaViewport ref={viewportRef} role={label ? "region" : undefined} aria-label={label} className={cn("size-full rounded-sm", focusRing, viewportClassName)}>
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar
        orientation="vertical"
        className="group absolute inset-y-0.5 end-0.5 w-1.5 transition-opacity motion-reduce:transition-none not-data-visible:opacity-0"
      >
        <ScrollAreaThumb className="w-full rounded-[3px] bg-field hover:bg-muted group-data-dragging:bg-muted forced-colors:bg-[CanvasText]" />
      </ScrollAreaScrollbar>
    </ScrollAreaPrimitive>
  );
}
