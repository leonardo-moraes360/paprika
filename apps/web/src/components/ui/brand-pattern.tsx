import { useId, type ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { BrandMark, brandSymbolShapes } from "./brand-mark";

/** Drawn in a 1280 × 800 box that slices to the screen, so the pattern keeps the design's scale (five symbols per row). */
const VIEW = { width: 1280, height: 800 };
const SYMBOL = 170;
const PITCH = 256;
const ROW = 240;
/** Puts a symbol's center on the middle of the screen, in a staggered row: the plate sits on it. */
const ORIGIN = { x: -SYMBOL / 2, y: VIEW.height / 2 - ROW - SYMBOL * 0.46 };

const toneClass = { stem: "fill-stem", yellow: "fill-yellow", red: "fill-red", green: "fill-green", glow: "fill-glow" } as const;

function PatternSymbol({ id, mono }: { id: string; mono: boolean }) {
  return (
    <g id={id} transform={`scale(${SYMBOL / 100})`} className={mono ? "fill-line" : undefined}>
      {brandSymbolShapes.map((shape) => (
        <path key={shape.tone} d={shape.d} className={mono ? undefined : toneClass[shape.tone]} />
      ))}
    </g>
  );
}

function Tile({ id, color, mono }: { id: string; color: string; mono: string }) {
  return (
    <pattern id={id} x={ORIGIN.x} y={ORIGIN.y} width={2 * PITCH} height={2 * ROW} patternUnits="userSpaceOnUse">
      <use href={`#${color}`} x={0} y={0} />
      <use href={`#${mono}`} x={PITCH} y={0} />
      <use href={`#${mono}`} x={PITCH / 2} y={ROW} />
      <use href={`#${color}`} x={(3 * PITCH) / 2} y={ROW} />
    </pattern>
  );
}

export type BrandPatternProps = Omit<ComponentProps<"div">, "children"> & {
  /** Names the screen for assistive technology (a `status`); without it the pattern is decoration. */
  label?: string;
};

/**
 * The brand pattern (guide, page 10): the symbol in a staggered checkerboard, half in color and half monochrome,
 * with the lockup on a solid plate (text never sits on the pattern itself). `.brand-pattern` fades it in and
 * `.brand-pattern-swap` swaps color and monochrome every 300 ms after that; both stop under `prefers-reduced-motion`.
 */
export function BrandPattern({ className, label, ...props }: BrandPatternProps) {
  const base = `bp${useId().replace(/[^\w-]/g, "")}`;
  const color = `${base}-c`;
  const mono = `${base}-m`;
  return (
    <div
      role={label ? "status" : undefined}
      aria-label={label}
      className={cn("brand-pattern relative overflow-hidden bg-bg", className)}
      {...props}
    >
      <svg aria-hidden="true" viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
        <defs>
          <PatternSymbol id={color} mono={false} />
          <PatternSymbol id={mono} mono />
          <Tile id={`${base}-a`} color={color} mono={mono} />
          <Tile id={`${base}-b`} color={mono} mono={color} />
        </defs>
        <rect width="100%" height="100%" fill={`url(#${base}-a)`} />
        <g className="brand-pattern-swap" data-testid="brand-pattern-swap">
          <rect width="100%" height="100%" className="fill-bg" />
          <rect width="100%" height="100%" fill={`url(#${base}-b)`} />
        </g>
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="rounded-2xl border border-line bg-panel px-14 py-12">
          <BrandMark height={64} selection={false} />
        </div>
      </div>
    </div>
  );
}
