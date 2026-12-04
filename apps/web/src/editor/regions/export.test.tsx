import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHttp, jsonResponse, renderRegions, serve } from "@/test/collab-harness";
import { Export } from "./export";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The editor mounts the dialog only after the document is in, so the flag is raised once it is served. */
async function setup(initial: Record<string, unknown> = {}, routes: Parameters<typeof fakeHttp>[0] = {}, flag = true, edit?: (doc: Awaited<ReturnType<typeof renderRegions>>["doc"]) => void) {
  const downloads: Blob[] = [];
  // The download is a click on a link with a blob URL: jsdom would try to navigate to it and print "Not implemented: navigation".
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => (downloads.push(blob), "blob:x"), revokeObjectURL: () => {} }));
  const calls = fakeHttp({
    "GET /api/health": () => jsonResponse({ ok: true, docId: "doc-1" }),
    "GET /api/image": (call) => {
      const format = new URL(call.url, "http://x").searchParams.get("format") ?? "png";
      return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": format === "pdf" ? "application/pdf" : `image/${format}` } });
    },
    ...routes,
  });
  const view = await renderRegions({ regions: [["export", <Export key="e" />]], initial });
  edit?.(view.doc);
  serve(view.rig, view.doc);
  if (flag) act(() => view.handle.current!.actions.openDialog("export"));
  return { ...view, calls, downloads };
}

describe("Export region", () => {
  it("is not mounted until the editor flag opens it", async () => {
    const view = await setup({}, {}, false);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => view.handle.current!.actions.openDialog("export"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("offers every image format the server exports, and scope is the selection or the page", async () => {
    await setup({ selection: ["n3"] });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("tab", { name: /image/i })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: /code/i })).toBeInTheDocument();
    for (const name of ["PNG", "JPEG", "WEBP", "AVIF", "PDF", "SVG"]) expect(within(dialog).getByRole("radio", { name })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("combobox", { name: "What" }));
    expect(await screen.findByRole("option", { name: "Selection" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Page" })).toBeInTheDocument();
  });

  it("exports the selected node as PNG at the scale chosen, from the server, by the workspace's id", async () => {
    const view = await setup({ selection: ["n3"] });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("radio", { name: "2x" }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    await waitFor(() => expect(view.downloads).toHaveLength(1));
    expect(view.calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET /api/image?workspaceId=${view.doc.id}&format=png&scale=2&root=n3`]);
    expect(view.downloads[0]!.type).toBe("image/png");
  });

  it.each([
    ["JPEG", "jpeg", "image/jpeg", "scale=2"],
    ["WEBP", "webp", "image/webp", "scale=2"],
    ["AVIF", "avif", "image/avif", "scale=2"],
    ["PDF", "pdf", "application/pdf", "scale=1"],
  ])("exports %s from the server even when another workspace is the open one, and never opens or switches one", async (label, format, type, scale) => {
    const view = await setup({ selection: ["n3"] }, { "GET /api/health": () => jsonResponse({ ok: true, docId: "someone-else" }) });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("radio", { name: "2x" }));
    await user.click(within(dialog).getByRole("radio", { name: label }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    await waitFor(() => expect(view.downloads).toHaveLength(1));
    // PDF is vector: the scale is hidden and sent as 1.
    expect(view.calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET /api/image?workspaceId=${view.doc.id}&format=${format}&${scale}&root=n3`]);
    expect(view.calls.some((c) => c.method === "POST")).toBe(false);
    expect(view.downloads[0]!.type).toBe(type);
  });

  it("exports a selected sprite's sheet from /api/sprite as the PNG and its JSON", async () => {
    const view = await setup({ selection: ["hero"] }, { "GET /api/sprite": () => new Response("x", { headers: { "content-type": "image/png" } }) }, true, (doc) => {
      const parent = doc.nodes.n3!.parentId!;
      const sprite = { id: "hero", type: "sprite", name: "Hero", parentId: parent, children: [], x: 0, y: 0, width: 32, height: 32, rotation: 0, opacity: 1, visible: true, locked: false, gridWidth: 8, gridHeight: 8, palette: [], frames: [{ duration: 100 }, { duration: 100 }], tags: [] };
      (doc.nodes as Record<string, unknown>).hero = sprite;
      (doc.nodes[parent] as { children: string[] }).children.push("hero");
    });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("combobox", { name: "Format" }));
    await user.click(await screen.findByRole("option", { name: "Sprite sheet (PNG + metadata)" }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    await waitFor(() => expect(view.downloads).toHaveLength(2));
    const urls = view.calls.map((c) => c.url).sort();
    expect(urls).toEqual([
      `/api/sprite?workspaceId=${view.doc.id}&id=hero&name=Hero&format=sheet&part=image&layout=rows&padding=1&scale=1&json=paprika`,
      `/api/sprite?workspaceId=${view.doc.id}&id=hero&name=Hero&format=sheet&part=json&layout=rows&padding=1&scale=1&json=paprika`,
    ]);
  });

  it("exports a sprite filmstrip and Godot .tres metadata via /api/sprite", async () => {
    const view = await setup(
      { selection: ["hero"] },
      {
        "GET /api/sprite": (req) =>
          req.url.includes("part=json")
            ? new Response("[gd_resource type=\"SpriteFrames\"]\n", { headers: { "content-type": "text/plain; charset=utf-8" } })
            : new Response("x", { headers: { "content-type": "image/png" } }),
      },
      true,
      (doc) => {
        const parent = doc.nodes.n3!.parentId!;
        const sprite = { id: "hero", type: "sprite", name: "Hero", parentId: parent, children: [], x: 0, y: 0, width: 32, height: 32, rotation: 0, opacity: 1, visible: true, locked: false, gridWidth: 8, gridHeight: 8, palette: [], frames: [{ duration: 100 }, { duration: 100 }], tags: [], rig: { bones: [{ id: "root", name: "root", pivot: [0, 0], length: 4 }] } };
        (doc.nodes as Record<string, unknown>).hero = sprite;
        (doc.nodes[parent] as { children: string[] }).children.push("hero");
      },
    );
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("combobox", { name: "Format" }));
    await user.click(await screen.findByRole("option", { name: "Filmstrip (PNG contact sheet)" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Include onion skin overlay" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Draw rig skeleton overlay" }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    await waitFor(() => expect(view.downloads).toHaveLength(1));
    expect(view.calls[0]?.url).toContain("format=filmstrip");
    expect(view.calls[0]?.url).toContain("playOrder=true");
    expect(view.calls[0]?.url).toContain("onion=true");
    expect(view.calls[0]?.url).toContain("showRig=true");
  });

  it("exports SVG made here with @paprika/core, with no request to the server, even when another workspace is the open one", async () => {
    const view = await setup({ selection: ["n3"] }, { "GET /api/health": () => jsonResponse({ ok: true, docId: "someone-else" }) });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("radio", { name: "SVG" }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    await waitFor(() => expect(view.downloads).toHaveLength(1));
    expect(view.calls).toEqual([]);
    expect(view.downloads[0]!.type).toBe("image/svg+xml");
    const text = await view.downloads[0]!.text();
    expect(text).toMatch(/^<svg /);
    expect(text).toContain('data-paprika-id="n3"');
  });

  it("shows the server's error in the dialog, naming the format, and keeps it open", async () => {
    await setup({ selection: ["n3"] }, { "GET /api/image": () => jsonResponse({ error: "avif encoder failed" }, 500) });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("radio", { name: "AVIF" }));
    await user.click(within(dialog).getByRole("button", { name: /export/i }));
    expect(await within(dialog).findByText(/The server could not make the AVIF\. Server detail: avif encoder failed/)).toBeInTheDocument();
  });

  it("generates the React code of the selected node with @paprika/core, and of the first frame when nothing is selected", async () => {
    await setup({ selection: ["n3"] });
    const dialog = await screen.findByRole("dialog");
    await userEvent.setup().click(within(dialog).getByRole("tab", { name: /code/i }));
    expect(await screen.findByText(/export function Rect3\(\)/)).toBeInTheDocument();
  });

  it("with nothing selected the code is the first frame of the page", async () => {
    await setup({ selection: [] });
    const dialog = await screen.findByRole("dialog");
    await userEvent.setup().click(within(dialog).getByRole("tab", { name: /code/i }));
    expect(await screen.findByText(/export function Frame\(\)/)).toBeInTheDocument();
  });

  it("offers the eight code formats, and a format that writes several files gets a file picker for what is shown, copied and downloaded", async () => {
    const view = await setup({ selection: ["n3"] });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("tab", { name: /code/i }));
    await user.click(within(dialog).getByRole("combobox", { name: "Format" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["React", "HTML", "SVG", "Tailwind", "Tailwind HTML", "CSS Modules", "Angular", "Svelte"]);
    await user.click(screen.getByRole("option", { name: "Angular" }));
    const file = await within(dialog).findByRole("combobox", { name: "File" });
    expect(file).toHaveTextContent("Rect3.component.ts");
    expect(await within(dialog).findByText(/export class Rect3 \{\}/)).toBeInTheDocument();
    await user.click(file);
    await user.click(await screen.findByRole("option", { name: "Rect3.component.html" }));
    expect(within(dialog).getByRole("button", { name: "Download .html" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Download .html" }));
    await waitFor(() => expect(view.downloads).toHaveLength(1));
    expect(await view.downloads[0]!.text()).toContain('data-paprika-id="n3"');
    expect(view.calls).toEqual([]);
  });

  it("names a one-file format's download after the node, and has no file picker", async () => {
    await setup({ selection: ["n3"] });
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("tab", { name: /code/i }));
    await user.click(within(dialog).getByRole("combobox", { name: "Format" }));
    await user.click(await screen.findByRole("option", { name: "Tailwind HTML" }));
    expect(await within(dialog).findByRole("button", { name: "Download .html" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "File" })).toBeNull();
  });
});
