import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHttp, jsonResponse, renderRegions, serve } from "@/test/collab-harness";
import { nodeDelta } from "@/test/live-harness";
import { useLibraryHeader } from "./library";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const row = (id: string, version: number) => ({ id, name: "Brand", description: "", components: 2, version, publishedAt: 1, unpublishedChanges: true, loadedBy: 3, loaded: false, loadedVersion: 0, updatedAt: 1, active: true, archived: false, cover: null, preview: [] });
const preview = (version: number, changed: string[]) => ({
  publish: { libraryId: "doc-1", version, dryRun: true, components: 2, summary: { added: [], changed: changed.map((name) => ({ key: name, name })), removed: [], tokensChanged: [], rulesChanged: false } },
  ready: true,
});

function Probe() {
  const { library, dialog } = useLibraryHeader();
  return (
    <>
      <span data-testid="probe">{library ? `library v${library.version} changes:${library.changes ?? "…"}` : "workspace"}</span>
      {library?.onPublish ? (
        <button type="button" onClick={library.onPublish}>
          open publish
        </button>
      ) : null}
      {dialog}
    </>
  );
}

describe("library header", () => {
  it("a workspace has no library header and never asks for a publish preview", async () => {
    const calls = fakeHttp({ "GET /api/libraries": () => jsonResponse({ libraries: [row("other", 1)] }) });
    const view = await renderRegions({ regions: [["library", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/api/libraries?"))).toBe(true));
    expect(screen.getByTestId("probe")).toHaveTextContent("workspace");
    expect(calls.some((c) => c.url.includes("/publish"))).toBe(false);
  });

  it("counts the changes of an open library, recounts as it is edited, and publishes a version with the notes", async () => {
    let version = 3;
    let changed = ["Button"];
    const calls = fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [row("doc-1", version)] }),
      "GET /api/libraries/doc-1/publish": () => jsonResponse(preview(version + 1, changed)),
      "POST /api/libraries/doc-1/publish": () => {
        version += 1;
        changed = [];
        return jsonResponse({ publish: { ...preview(version, []).publish, dryRun: false } });
      },
    });
    const view = await renderRegions({ regions: [["library", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    expect(await screen.findByText("library v3 changes:1")).toBeInTheDocument();

    changed = ["Button", "Card"];
    view.rig.deliver(nodeDelta(view.doc, Object.keys(view.doc.nodes)[3] as string, { x: 5 }, 2));
    expect(await screen.findByText("library v3 changes:2", undefined, { timeout: 3000 })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "open publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish version 4 of Brand" });
    expect(within(dialog).getByText("Card")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Version notes" }), "Cards");
    await userEvent.click(within(dialog).getByRole("button", { name: "Publish v4" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ notes: "Cards" });
    expect(await screen.findByText("Version 4 of Brand published")).toBeInTheDocument();
    expect(await screen.findByText("library v4 changes:0")).toBeInTheDocument();
  });

  it("a refused publish stays in the dialog with the server's reason", async () => {
    fakeHttp({
      "GET /api/libraries": () => jsonResponse({ libraries: [row("doc-1", 1)] }),
      "GET /api/libraries/doc-1/publish": () => jsonResponse(preview(2, ["Button"])),
      "POST /api/libraries/doc-1/publish": () => jsonResponse({ error: "nothing changed since the last published version" }, 409),
    });
    const view = await renderRegions({ regions: [["library", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    await userEvent.click(await screen.findByRole("button", { name: "open publish" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Publish v2" })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole("button", { name: "Publish v2" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("nothing changed");
  });
});
