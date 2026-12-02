import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import {
  PixelBar,
  PixelPalette,
  type PixelBarProps,
  type PixelPaletteProps,
} from "./index";

function bar(props: Partial<PixelBarProps> = {}) {
  const handlers = {
    onFrameChange: vi.fn(),
    onBrushChange: vi.fn(),
    onGridChange: vi.fn(),
    onOnionChange: vi.fn(),
    onDone: vi.fn(),
  };
  render(
    <PixelBar
      name="Hero"
      width={16}
      height={16}
      mode="indexed"
      colors={9}
      frame={1}
      frames={4}
      brush={1}
      grid
      onion={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

function palette(props: Partial<PixelPaletteProps> = {}) {
  const handlers = {
    onPrimaryChange: vi.fn(),
    onSecondaryChange: vi.fn(),
    onSwap: vi.fn(),
  };
  const swatches = [
    { index: 0, color: null },
    { index: 1, color: "rgba(42, 26, 20, 1)", name: "outline" },
    { index: 2, color: "rgba(238, 74, 53, 1)" },
  ];
  render(
    <PixelPalette
      swatches={swatches}
      primary={1}
      secondary={0}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("PixelBar", () => {
  it("says what is being edited and on which frame", () => {
    bar();
    expect(
      screen.getByRole("toolbar", { name: "Pixel edit mode" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Hero · 16×16 · indexed · 9 colors"),
    ).toBeInTheDocument();
    expect(screen.getByText("Frame 2 of 4")).toBeInTheDocument();
  });

  it("steps frames, toggles the grid and the onion skin and finishes", async () => {
    const user = userEvent.setup();
    const h = bar();
    await user.click(screen.getByRole("button", { name: "Previous frame" }));
    await user.click(screen.getByRole("button", { name: "Next frame" }));
    await user.click(screen.getByRole("checkbox", { name: "Pixel grid" }));
    await user.click(screen.getByRole("checkbox", { name: "Onion skin" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(h.onFrameChange.mock.calls).toEqual([[0], [2]]);
    expect(h.onGridChange).toHaveBeenCalledWith(false);
    expect(h.onOnionChange).toHaveBeenCalledWith(true);
    expect(h.onDone).toHaveBeenCalledOnce();
  });

  it("disables the steps at the ends", () => {
    bar({ frame: 0, frames: 1 });
    expect(
      screen.getByRole("button", { name: "Previous frame" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Next frame" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("speaks Portuguese", async () => {
    await i18n.changeLanguage("pt-BR");
    bar({ mode: "rgba" });
    expect(screen.getByText("Editando pixels")).toBeInTheDocument();
    expect(
      screen.getByText("Hero · 16×16 · RGBA · 9 cores"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Concluir" }),
    ).toBeInTheDocument();
  });
});

describe("PixelPalette", () => {
  it("names the swatches and marks the primary one", () => {
    palette();
    expect(screen.getByRole("button", { name: "1 · outline" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Color 2" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      screen.getByRole("img", { name: "Primary color: 1 · outline" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Secondary color: Color 0" }),
    ).toBeInTheDocument();
  });

  it("picks the primary on click, the secondary on right click, and swaps", async () => {
    const user = userEvent.setup();
    const h = palette();
    await user.click(screen.getByRole("button", { name: "Color 2" }));
    fireEvent.contextMenu(screen.getByRole("button", { name: "1 · outline" }));
    await user.click(screen.getByRole("button", { name: "Swap colors" }));
    expect(h.onPrimaryChange).toHaveBeenCalledWith(2);
    expect(h.onSecondaryChange).toHaveBeenCalledWith(1);
    expect(h.onSwap).toHaveBeenCalledOnce();
  });

  it("offers transparency as a swatch of its own", () => {
    palette({
      swatches: [
        { index: null, color: null },
        { index: 0, color: "rgba(0, 0, 0, 1)" },
      ],
      primary: null,
      secondary: 0,
    });
    expect(screen.getByRole("button", { name: "Transparent" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
