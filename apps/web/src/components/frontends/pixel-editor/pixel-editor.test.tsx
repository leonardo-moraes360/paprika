import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import {
  PixelBar,
  PixelPalette,
  PixelUnlinkDialog,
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
    { index: 1, color: "rgba(42, 26, 20, 1)", name: "outline", value: "#2a1a14" },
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

  it("edits the color of the primary entry and adds a color", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    palette({ onColorCommit: vi.fn(), onAdd });
    const field = screen.getByTestId("pixel-entry");
    expect(field).toHaveTextContent("Color of 1 · outline");
    expect(field).toHaveTextContent("#2a1a14");
    expect(field).toHaveTextContent(
      "Changing an entry's color repaints every pixel that uses it, in every frame.",
    );
    await user.click(screen.getByRole("button", { name: "Add a color" }));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("has no color field for the transparent entry nor without a handler", () => {
    palette({ onColorCommit: vi.fn(), primary: 0 });
    expect(screen.queryByTestId("pixel-entry")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a color" })).toBeNull();
  });
});

describe("PixelUnlinkDialog", () => {
  it("asks before separating a linked cel", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <PixelUnlinkDialog
        frame={1}
        link={0}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("This cel repeats frame 1");
    expect(dialog).toHaveTextContent(
      "Painting on frame 2 separates the cel: it gets a copy of the pixels of frame 1 and stops following its changes.",
    );
    await user.click(screen.getByRole("button", { name: "Separate and paint" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("cancels with the button", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    await i18n.changeLanguage("pt-BR");
    render(
      <PixelUnlinkDialog
        frame={3}
        link={1}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Este cel repete o frame 2",
    );
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
