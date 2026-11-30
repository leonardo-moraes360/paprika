import { useId, type ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { BrandMark, brandSymbolShapes } from "./brand-mark";

/** Screen pixels: each symbol fits a 38 × 38 box, spaced as in the guide (page 10). */
const SYMBOL = 38;
const PITCH = 57;
const ROW = 54;
const TILE = { width: 2 * PITCH, height: 2 * ROW };
/** The symbol's visual center in its box; the tile origin sits on the middle of the screen, under the plate. */
const CENTER = { x: SYMBOL / 2, y: SYMBOL * 0.46 };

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

/** Each symbol of the staggered checkerboard, with the copies one tile away that a pattern needs to paint a symbol crossing the tile's edge. */
function tileUses(first: string, second: string) {
  const cells = [
    { href: first, x: 0, y: 0 },
    { href: second, x: PITCH, y: 0 },
    { href: second, x: PITCH / 2, y: ROW },
    { href: first, x: (3 * PITCH) / 2, y: ROW },
  ];
  const uses: { href: string; x: number; y: number }[] = [];
  for (const cell of cells) {
    for (const dx of [-TILE.width, 0, TILE.width]) {
      for (const dy of [-TILE.height, 0, TILE.height]) {
        const x = cell.x + dx - CENTER.x;
        const y = cell.y + dy - CENTER.y;
        if (x < TILE.width && x + SYMBOL > 0 && y < TILE.height && y + SYMBOL > 0) uses.push({ href: cell.href, x, y });
      }
    }
  }
  return uses;
}

function Tile({ id, color, mono }: { id: string; color: string; mono: string }) {
  return (
    <pattern id={id} x="50%" y="50%" width={TILE.width} height={TILE.height} patternUnits="userSpaceOnUse">
      {tileUses(color, mono).map((use) => (
        <use key={`${use.x},${use.y}`} href={`#${use.href}`} x={use.x} y={use.y} />
      ))}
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
      <svg aria-hidden="true" className="absolute inset-0 size-full">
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
