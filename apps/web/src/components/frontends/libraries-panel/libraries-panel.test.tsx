import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { COMPONENT_DRAG_TYPE, readComponentDrag } from "../_shared";
import { LibrariesPanel, type ComponentGroup, type LibrariesPanelProps } from "./index";

const groups: ComponentGroup[] = [
  { id: "brand", title: "Marca Paprika · v3", items: [{ key: "btn", name: "Botão", detail: "label, size", libraryId: "brand" }, { key: "menu", name: "Botão de menu", libraryId: "brand" }] },
  { id: "empty", title: "Ícones · v1", items: [] },
  { id: "local", title: "In this workspace", items: [{ key: "pay", name: "Botão do checkout" }] },
];

function setup(props: Partial<LibrariesPanelProps> = {}) {
  const handlers = { onOpenChange: vi.fn(), onQueryChange: vi.fn(), onLoadLibrary: vi.fn(), onInsert: vi.fn() };
  const view = render(<LibrariesPanel open query="" groups={groups} noLibraries={false} {...handlers} {...props} />);
  return { ...handlers, ...view };
}

afterEach(() => i18n.changeLanguage("en"));

describe("LibrariesPanel", () => {
  it("groups the components by library, then this workspace's, and leaves out empty groups", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Libraries", level: 2 })).toBeInTheDocument();
    const brand = screen.getByRole("region", { name: "Marca Paprika · v3" });
    expect(within(brand).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Insert Botão", "Insert Botão de menu"]);
    expect(within(brand).getByText("label, size")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ícones · v1" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "In this workspace" })).getByRole("button", { name: "Insert Botão do checkout" })).toBeInTheDocument();
  });

  it("offers a newer version of a library only with a handler, and opens it", async () => {
    const onReviewUpdate = vi.fn();
    const withUpdate = groups.map((group) => (group.id === "brand" ? { ...group, update: 4 } : group));
    const { unmount } = setup({ groups: withUpdate });
    expect(screen.queryByRole("button", { name: "v4 available" })).toBeNull();
    unmount();
    setup({ groups: withUpdate, onReviewUpdate });
    await userEvent.click(within(screen.getByRole("region", { name: "Marca Paprika · v3" })).getByRole("button", { name: "v4 available" }));
    expect(onReviewUpdate).toHaveBeenCalledWith("brand");
    expect(within(screen.getByRole("region", { name: "In this workspace" })).queryByRole("button", { name: /available/ })).toBeNull();
  });

  it("a click inserts; a drag carries the component for the canvas", async () => {
    const { onInsert } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Insert Botão" }));
    expect(onInsert).toHaveBeenCalledWith(groups[0]?.items[0]);
    const store = new Map<string, string>();
    const dataTransfer = {
      get types() {
        return [...store.keys()];
      },
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? "",
      effectAllowed: "none",
    } as unknown as DataTransfer;
    fireEvent.dragStart(screen.getByRole("button", { name: "Insert Botão" }), { dataTransfer });
    expect(store.has(COMPONENT_DRAG_TYPE)).toBe(true);
    expect(readComponentDrag(dataTransfer)).toEqual({ componentId: "btn", libraryId: "brand" });
    fireEvent.dragStart(screen.getByRole("button", { name: "Insert Botão do checkout" }), { dataTransfer });
    expect(readComponentDrag(dataTransfer)).toEqual({ componentId: "pay" });
  });

  it("searches, says when nothing matches, and offers to load a library when none is loaded", async () => {
    const { onQueryChange, onLoadLibrary, rerender } = setup({ groups: [{ id: "local", title: "In this workspace", items: [] }], noLibraries: true });
    expect(screen.getByText("No component to use yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load library…" }));
    await userEvent.click(screen.getByRole("button", { name: "Load library" }));
    expect(onLoadLibrary).toHaveBeenCalledTimes(2);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search components" }), "x");
    expect(onQueryChange).toHaveBeenCalledWith("x");
    rerender(<LibrariesPanel open query="zz" groups={[]} noLibraries onOpenChange={vi.fn()} onQueryChange={onQueryChange} onLoadLibrary={onLoadLibrary} onInsert={vi.fn()} />);
    expect(screen.getByText("No component matches.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load library…" })).not.toBeInTheDocument();
  });

  it("shows an error and speaks Portuguese", async () => {
    await i18n.changeLanguage("pt-BR");
    setup({ error: "Servidor fora" });
    expect(screen.getByRole("alert")).toHaveTextContent("Servidor fora");
    expect(screen.getByRole("heading", { name: "Bibliotecas" })).toBeInTheDocument();
    expect(screen.getByText("Clique para inserir, ou arraste para o canvas.")).toBeInTheDocument();
  });
});

describe("readComponentDrag", () => {
  it("ignores drags without a component and malformed payloads", () => {
    const of = (types: Record<string, string>) => ({ types: Object.keys(types), getData: (t: string) => types[t] ?? "" }) as unknown as DataTransfer;
    expect(readComponentDrag(of({ Files: "" }))).toBeNull();
    expect(readComponentDrag(of({ [COMPONENT_DRAG_TYPE]: "{" }))).toBeNull();
    expect(readComponentDrag(of({ [COMPONENT_DRAG_TYPE]: JSON.stringify({ libraryId: "x" }) }))).toBeNull();
    expect(readComponentDrag(null)).toBeNull();
  });
});
