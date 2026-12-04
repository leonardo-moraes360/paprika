import type { SVGProps } from "react";

/** The Design system entry's icon: four small diamonds, the mark of a component set. */
export function DesignSystemIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M8 1.5 10 3.5 8 5.5 6 3.5Z" />
      <path d="M8 10.5 10 12.5 8 14.5 6 12.5Z" />
      <path d="M3.5 6 5.5 8 3.5 10 1.5 8Z" />
      <path d="M12.5 6 14.5 8 12.5 10 10.5 8Z" />
    </svg>
  );
}
