import { cn } from "@/lib/utils";

/** A dot and a line of text: green when on, grey when off. */
export function StatusLine({ on, text, className }: { on: boolean; text: string; className?: string }) {
  return (
    <p role="status" className={cn("flex items-center gap-2 text-sm text-fg", className)}>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full forced-colors:bg-[CanvasText]", on ? "bg-green-ink" : "bg-field")} />
      {text}
    </p>
  );
}
