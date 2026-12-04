import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { LibraryPublishDialog, type LibraryChange, type LibraryPublishDialogProps } from "./index";

const changes: LibraryChange[] = [
  { kind: "added", name: "Date field" },
  { kind: "changed", name: "Button" },
  { kind: "removed", name: "Old label" },
  { kind: "token", name: "red.strong" },
  { kind: "rules" },
];

function setup(props: Partial<LibraryPublishDialogProps> = {}) {
  const handlers = { onOpenChange: vi.fn(), onPublish: vi.fn() };
  const view = render(<LibraryPublishDialog open libraryName="Brand" version={4} changes={changes} ready loadedBy={5} {...handlers} {...props} />);
  return { ...handlers, ...view };
}

afterEach(() => i18n.changeLanguage("en"));

describe("LibraryPublishDialog", () => {
  it("lists what changed since the last version and publishes with the notes", async () => {
    const { onPublish } = setup();
    const dialog = screen.getByRole("dialog", { name: "Publish version 4 of Brand" });
    const list = within(dialog).getByRole("region", { name: "What changed since v3" });
    const rows = within(list).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual(["Date fieldadded", "Buttonchanged", "Old labelremoved", "Token red.strongchanged", "Design system ruleschanged"]);
    expect(within(dialog).getByText(/The 5 workspaces that load the library see Update available/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Version notes" }), "  Rounder button  ");
    expect(within(dialog).getByText("18/500")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Publish v4" }));
    expect(onPublish).toHaveBeenCalledWith("Rounder button");
  });

  it("the first version says so, and nothing goes out while no component is shared", () => {
    setup({ version: 1, changes: [{ kind: "added", name: "Button" }], loadedBy: 0 });
    expect(screen.getByRole("region", { name: "What goes into the first version" })).toBeInTheDocument();
    expect(screen.getByText(/No workspace loads this library yet/)).toBeInTheDocument();
  });

  it("cannot publish without a shared component, without changes, while loading or after a failed preview", () => {
    const { rerender, onOpenChange, onPublish } = setup({ ready: false, changes: [] });
    const button = () => screen.getByRole("button", { name: "Publish v4" });
    expect(screen.getByText(/No component is shared yet/)).toBeInTheDocument();
    expect(button()).toBeDisabled();
    const base = { open: true, libraryName: "Brand", version: 4, ready: true, loadedBy: 1, onOpenChange, onPublish };
    rerender(<LibraryPublishDialog {...base} changes={[]} />);
    expect(screen.getByText("Nothing changed since v3.")).toBeInTheDocument();
    expect(button()).toBeDisabled();
    rerender(<LibraryPublishDialog {...base} changes={[]} loading />);
    expect(button()).toBeDisabled();
    rerender(<LibraryPublishDialog {...base} changes={changes} loadError="Server down" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Server down");
    expect(button()).toBeDisabled();
  });

  it("shows a failed publish and keeps the notes; publishing disables the button", async () => {
    const { rerender, onOpenChange, onPublish } = setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Version notes" }), "Keep me");
    const base = { open: true, libraryName: "Brand", version: 4, changes, ready: true, loadedBy: 5, onOpenChange, onPublish };
    rerender(<LibraryPublishDialog {...base} publishing />);
    expect(screen.getByRole("button", { name: "Publish v4" })).toBeDisabled();
    rerender(<LibraryPublishDialog {...base} error="nothing changed since the last published version" />);
    expect(screen.getByRole("alert")).toHaveTextContent("nothing changed");
    expect(screen.getByRole("textbox", { name: "Version notes" })).toHaveValue("Keep me");
  });

  it("starts with empty notes each time it opens, and Cancel closes it", async () => {
    const { rerender, onOpenChange, onPublish } = setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Version notes" }), "Draft");
    const base = { libraryName: "Brand", version: 4, changes, ready: true, loadedBy: 5, onOpenChange, onPublish };
    rerender(<LibraryPublishDialog {...base} open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(<LibraryPublishDialog {...base} open />);
    expect(screen.getByRole("textbox", { name: "Version notes" })).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it("speaks Portuguese", async () => {
    await i18n.changeLanguage("pt-BR");
    setup({ loadedBy: 1 });
    expect(screen.getByRole("dialog", { name: "Publicar versão 4 de Brand" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "O que mudou desde a v3" })).toBeInTheDocument();
    expect(screen.getByText(/O 1 workspace que carrega a biblioteca vê Atualização disponível/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar v4" })).toBeInTheDocument();
  });
});
