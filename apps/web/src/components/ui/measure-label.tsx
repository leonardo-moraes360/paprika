import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function MeasureLabel({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center justify-center rounded-full bg-action px-1.5 text-xs leading-none font-semibold whitespace-nowrap text-on-action tabular-nums forced-colors:border",
        className,
      )}
      {...props}
    />
  );
}
