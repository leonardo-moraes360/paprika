import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandPattern } from "./brand-pattern";

describe("BrandPattern", () => {
  it("is a status named by its label, with the lockup on a plate", () => {
    render(<BrandPattern label="Opening workspace" />);
    const status = screen.getByRole("status", { name: "Opening workspace" });
    expect(status.querySelectorAll("pattern")).toHaveLength(2);
    expect(status.querySelector(".brand-pattern-swap")).not.toBeNull();
    expect(status.querySelector(".bg-panel svg")).not.toBeNull();
  });

  it("swaps color and monochrome between its two tiles", () => {
    const { container } = render(<BrandPattern />);
    const [a, b] = Array.from(container.querySelectorAll("pattern"));
    const kinds = (tile: Element | undefined) =>
      Array.from(tile?.querySelectorAll("use") ?? []).map((use) => `${use.getAttribute("x")},${use.getAttribute("y")}:${use.getAttribute("href")?.slice(-2)}`);
    const swapped = kinds(a).map((k) => k.replace(/-c$/, "-x").replace(/-m$/, "-c").replace(/-x$/, "-m"));
    expect(kinds(b)).toEqual(swapped);
  });

  it("keeps each symbol within 38 × 38 px and whole where it crosses the tile's edge", () => {
    const { container } = render(<BrandPattern />);
    const symbol = container.querySelector("defs > g");
    expect(symbol?.getAttribute("transform")).toBe("scale(0.38)");
    for (const tile of Array.from(container.querySelectorAll("pattern"))) {
      const width = Number(tile.getAttribute("width"));
      const height = Number(tile.getAttribute("height"));
      const uses = Array.from(tile.querySelectorAll("use")).map((use) => ({ href: use.getAttribute("href"), x: Number(use.getAttribute("x")), y: Number(use.getAttribute("y")) }));
      const has = (href: string | null, x: number, y: number) => uses.some((u) => u.href === href && Math.abs(u.x - x) < 1e-6 && Math.abs(u.y - y) < 1e-6);
      for (const use of uses) {
        if (use.x < 0) expect(has(use.href, use.x + width, use.y)).toBe(true);
        if (use.x + 38 > width) expect(has(use.href, use.x - width, use.y)).toBe(true);
        if (use.y < 0) expect(has(use.href, use.x, use.y + height)).toBe(true);
        if (use.y + 38 > height) expect(has(use.href, use.x, use.y - height)).toBe(true);
      }
    }
  });

  it("is decoration without a label", () => {
    render(<BrandPattern />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
