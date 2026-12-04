import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHttp, jsonResponse, renderRegions, serve } from "@/test/collab-harness";
import { Libraries } from "./libraries";

afterEach(() => vi.unstubAllGlobals());

const lib = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, description: "", components: 2, version: 3, publishedAt: 1, unpublishedChanges: false, loadedBy: 0, loaded: false, loadedVersion: 0, updatedAt: 1, active: false, archived: false, cover: null, preview: [], ...extra });
const hit = (key: string, name: string, extra: Record<string, unknown> = {}) => ({ source: "library", libraryId: "brand", libraryName: "Marca", version: 4, loaded: true, key, name, description: "", props: [{ name: "label", type: "text" }], slots: [], link: "", ...extra });

describe("Libraries region", () => {
  it("lists the components of the loaded libraries and of the workspace, and a click inserts an instance on the page in view", async () => {
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [lib("brand", "Marca", { loaded: true, loadedVersion: 2 }), lib("icons", "Ícones")] }),
      "GET /api/components": () => jsonResponse({ components: [hit("btn", "Botão"), hit("ico", "Estrela", { libraryId: "icons", loaded: false }), hit("pay", "Pagar", { source: "local", libraryId: undefined, props: [] })] }),
      "POST /api/workspaces/doc-1/instances": () => jsonResponse({ instance: { instance: "new-1" } }, 201),
    });
    const view = await renderRegions({ regions: [["libraries", <Libraries key="l" open onOpenChange={() => {}} />]] });
    serve(view.rig, view.doc);
    const brand = await screen.findByRole("region", { name: "Marca · v2" });
    expect(within(brand).getByText("label")).toBeInTheDocument();
    expect(screen.queryByText("Estrela")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "In this workspace" })).getByText("Pagar")).toBeInTheDocument();
    expect(calls.find((c) => c.url.startsWith("/api/libraries?"))?.url).toBe("/api/libraries?workspaceId=doc-1");

    await userEvent.click(within(brand).getByRole("button", { name: "Insert Botão" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ componentId: "btn", libraryId: "brand", parentId: "page-0" });
    await waitFor(() => expect(view.handle.current?.state.selection).toEqual(["new-1"]));
  });

  it("searches after a pause, not on every key", async () => {
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [] }),
      "GET /api/components": () => jsonResponse({ components: [] }),
    });
    const view = await renderRegions({ regions: [["libraries", <Libraries key="l" open onOpenChange={() => {}} />]] });
    serve(view.rig, view.doc);
    await screen.findByText("No component to use yet.");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search components" }), "botao");
    await waitFor(() => expect(calls.some((c) => c.url.includes("q=botao"))).toBe(true));
    expect(calls.filter((c) => c.url.startsWith("/api/components")).length).toBeLessThanOrEqual(3);
  });

  it("loads a library with the conflict policy chosen in the dialog", async () => {
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [lib("brand", "Marca")] }),
      "GET /api/components": () => jsonResponse({ components: [] }),
      "GET /api/libraries/brand/load": () => jsonResponse({ load: { library: lib("brand", "Marca"), version: 3, alreadyLoaded: false, dryRun: true, conflicts: [{ token: "red", local: "#f00", library: "#e00" }] } }),
      "POST /api/libraries/brand/load": () => jsonResponse({ load: { library: lib("brand", "Marca", { loaded: true }), version: 3, alreadyLoaded: false, onConflict: "prefix", conflicts: [] } }),
    });
    const view = await renderRegions({ regions: [["libraries", <Libraries key="l" open onOpenChange={() => {}} />]] });
    serve(view.rig, view.doc);
    await userEvent.click(await screen.findByRole("button", { name: "Load library…" }));
    const dialog = await screen.findByRole("dialog", { name: "Load library" });
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Marca · v3" }));
    expect(await within(dialog).findByText(/1 token has the same name/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Load" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ workspaceId: "doc-1", onConflict: "prefix" });
    expect(await screen.findByText("Library loaded")).toBeInTheDocument();
  });

  it("offers a newer version of a loaded library and updates it from the dialog", async () => {
    const update = {
      libraryId: "brand",
      libraryName: "Marca",
      current: 2,
      latest: 3,
      skipped: 0,
      available: true,
      notes: [{ version: 3, notes: "Botão mais redondo." }],
      summary: { added: [], changed: [{ key: "btn", name: "Botão" }], removed: [], tokensChanged: [], rulesChanged: false },
      affected: [{ key: "btn", name: "Botão", instances: 2 }],
      instances: 2,
      removedHere: [],
      lostOverrides: [],
    };
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [lib("brand", "Marca", { loaded: true, loadedVersion: 2 })] }),
      "GET /api/components": () => jsonResponse({ components: [hit("btn", "Botão")] }),
      "GET /api/workspaces/doc-1/library-updates": () => jsonResponse({ libraries: [update] }),
      "POST /api/workspaces/doc-1/library-updates/brand": () => jsonResponse({ update: { from: 2, to: 3, skipped: false } }),
    });
    const view = await renderRegions({ regions: [["libraries", <Libraries key="l" open onOpenChange={() => {}} />]] });
    serve(view.rig, view.doc);
    const brand = await screen.findByRole("region", { name: "Marca · v2" });
    await userEvent.click(await within(brand).findByRole("button", { name: "v3 available" }));
    const dialog = await screen.findByRole("dialog", { name: "Update: Marca v3" });
    expect(dialog).toHaveTextContent("You use v2. 1 component changed; 2 instances in this workspace.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Update" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ version: 3 });
    expect(await screen.findByText("Marca updated to v3")).toBeInTheDocument();
  });
});
