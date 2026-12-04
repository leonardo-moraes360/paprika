import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHttp, jsonResponse, renderRegions, serve } from "@/test/collab-harness";
import { Pages } from "./pages";

afterEach(() => vi.unstubAllGlobals());

const library = { id: "lib-1", name: "Page 1", description: "", components: 1, version: 1, publishedAt: 1, unpublishedChanges: false, loadedBy: 1, loaded: true, loadedVersion: 1, updatedAt: 1, active: false, archived: false, cover: null, preview: [] };
const move = { version: 1, workspaceId: "doc-1", workspaceVersion: 3, pages: ["page-0"], components: ["frame-0-0"], retargeted: [], tokens: [] };

describe("Pages region", () => {
  it("moves a page with components to a new library from its menu and says it is loaded here", async () => {
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [] }),
      "POST /api/libraries": () => jsonResponse({ library, move }, 201),
    });
    const view = await renderRegions({ router: true, regions: [["pages", <Pages key="p" open onOpenChange={() => {}} fill={false} headingId="pages" />]] });
    const frame = view.doc.nodes["frame-0-0"]!;
    serve(view.rig, { ...view.doc, nodes: { ...view.doc.nodes, "frame-0-0": { ...frame, component: true } as typeof frame } });
    const user = userEvent.setup();
    await user.pointer({ keys: "[MouseRight]", target: await screen.findByRole("button", { name: "Page 1" }) });
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Move to a new library…" }));
    const dialog = await screen.findByRole("dialog", { name: "Move to a new library" });
    expect(within(dialog).getByText("1 component")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Page 1", fromWorkspace: "doc-1", pages: ["page-0"] });
    expect(await screen.findByText("Page 1 created with 1 component; it is loaded here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open library" })).toBeInTheDocument();
  });

  it("keeps the dialog open with the server's refusal", async () => {
    fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [] }),
      "POST /api/libraries": () => jsonResponse({ error: "the chosen pages have no component to share" }, 422),
    });
    const view = await renderRegions({ router: true, regions: [["pages", <Pages key="p" open onOpenChange={() => {}} fill={false} headingId="pages" />]] });
    const frame = view.doc.nodes["frame-0-0"]!;
    serve(view.rig, { ...view.doc, nodes: { ...view.doc.nodes, "frame-0-0": { ...frame, component: true } as typeof frame } });
    const user = userEvent.setup();
    await user.pointer({ keys: "[MouseRight]", target: await screen.findByRole("button", { name: "Page 1" }) });
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Move to a new library…" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Move" }));
    expect(await within(screen.getByRole("dialog")).findByText("the chosen pages have no component to share")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("a library offers no move", async () => {
    fakeHttp({ "GET /api/libraries": () => jsonResponse({ libraries: [] }) });
    const view = await renderRegions({ router: true, initial: { library: true }, regions: [["pages", <Pages key="p" open onOpenChange={() => {}} fill={false} headingId="pages" />]] });
    serve(view.rig, view.doc);
    const user = userEvent.setup();
    await user.pointer({ keys: "[MouseRight]", target: await screen.findByRole("button", { name: "Page 1" }) });
    expect(within(await screen.findByRole("menu")).queryByRole("menuitem", { name: /Move to a new library/ })).toBeNull();
  });
});
