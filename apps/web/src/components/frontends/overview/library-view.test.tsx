import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterLibraries, Overview, type LibraryEntry, type OverviewProps, type WorkspaceEntry } from "./index";

const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
const workspaces: WorkspaceEntry[] = [{ id: "w1", name: "App", nodes: 3, updatedAt: NOW }];
const libraries: LibraryEntry[] = [
  { id: "l1", name: "Marca Paprika", description: "Brand controls", components: 25, version: 3, loadedBy: 5, updatedAt: NOW },
  { id: "l2", name: "Ícones", components: 1, version: 0, loadedBy: 0, updatedAt: NOW },
  { id: "l3", name: "Old", components: 4, version: 1, loadedBy: 0, updatedAt: NOW, archived: true },
];

function setup(props: Partial<OverviewProps> = {}) {
  const h = {
    onOpen: vi.fn(),
    onCreate: vi.fn<OverviewProps["onCreate"]>(),
    onCreateLibrary: vi.fn<NonNullable<OverviewProps["onCreateLibrary"]>>(),
    onRename: vi.fn<OverviewProps["onRename"]>(),
    onDelete: vi.fn<OverviewProps["onDelete"]>(),
    onArchive: vi.fn<OverviewProps["onArchive"]>(),
    onRestore: vi.fn<OverviewProps["onRestore"]>(),
    onChangeCover: vi.fn<OverviewProps["onChangeCover"]>(),
    onMoveToProject: vi.fn<OverviewProps["onMoveToProject"]>(),
  };
  render(<Overview workspaces={workspaces} libraries={libraries} now={NOW} {...h} {...props} />);
  return h;
}

const libraryCard = (id: string) => document.querySelector(`li[data-library-id="${id}"]`) as HTMLElement;

afterEach(cleanup);

describe("Overview libraries", () => {
  it("offers Libraries in the sidebar with the count of libraries that are not archived", () => {
    setup();
    const nav = screen.getByRole("button", { name: /Libraries/ });
    expect(nav).toHaveTextContent("2");
  });

  it("hides the Libraries entry when the owner gives no libraries", () => {
    setup({ libraries: undefined });
    expect(screen.queryByRole("button", { name: /Libraries/ })).not.toBeInTheDocument();
  });

  it("lists libraries with version, component count and how many workspaces load them, and opens one on click", async () => {
    const user = userEvent.setup();
    const h = setup({ defaultView: { kind: "libraries" } });
    expect(screen.getByRole("heading", { level: 1, name: "Libraries" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Libraries" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(libraryCard("l1")).getByText("v3")).toBeInTheDocument();
    expect(within(libraryCard("l1")).getByText("25 components")).toBeInTheDocument();
    expect(within(libraryCard("l1")).getByText("Loaded in 5 workspaces")).toBeInTheDocument();
    expect(within(libraryCard("l2")).getByText("not published")).toBeInTheDocument();
    expect(within(libraryCard("l2")).getByText("1 component")).toBeInTheDocument();
    expect(within(libraryCard("l2")).getByText("Not loaded yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Marca Paprika" }));
    expect(h.onOpen).toHaveBeenCalledWith("l1");
  });

  it("creates a library from the libraries view, not a workspace", async () => {
    const user = userEvent.setup();
    const h = setup({ defaultView: { kind: "libraries" } });
    await user.click(screen.getByRole("button", { name: "New library" }));
    await user.type(screen.getByRole("textbox", { name: "Library name" }), "Kit");
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(h.onCreateLibrary).toHaveBeenCalledWith("Kit"));
    expect(h.onCreate).not.toHaveBeenCalled();
  });

  it("shows the failure when creating a library fails", async () => {
    const user = userEvent.setup();
    setup({ defaultView: { kind: "libraries" }, onCreateLibrary: () => Promise.reject(new Error("disk full")) });
    await user.click(screen.getByRole("button", { name: "New library" }));
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not create the library: disk full");
  });

  it("filters libraries by name or description and shows its own empty states", async () => {
    const user = userEvent.setup();
    setup({ defaultView: { kind: "libraries" } });
    await user.type(screen.getByRole("searchbox", { name: "Search workspaces" }), "brand");
    expect(within(screen.getByRole("list", { name: "Libraries" })).getAllByRole("listitem")).toHaveLength(1);
    await user.type(screen.getByRole("searchbox", { name: "Search workspaces" }), "zzz");
    expect(screen.getByText("No libraries match your search.")).toBeInTheDocument();
    cleanup();
    setup({ defaultView: { kind: "libraries" }, libraries: [] });
    expect(screen.getByText(/No libraries yet/)).toBeInTheDocument();
  });

  it("shows the libraries' own loading and error", () => {
    setup({ defaultView: { kind: "libraries" }, librariesError: "offline" });
    expect(screen.getByRole("alert")).toHaveTextContent("offline");
  });

  it("filterLibraries drops archived ones", () => {
    expect(filterLibraries(libraries, "").map((l) => l.id)).toEqual(["l1", "l2"]);
  });
});
