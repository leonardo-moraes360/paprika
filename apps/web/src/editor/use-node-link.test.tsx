import { act, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { dismissToasts } from "@/lib/notify";
import { renderRegions, serve } from "@/test/collab-harness";
import { makeDocument } from "@/test/live-harness";
import type { LinkSearch } from "@/lib/node-link";
import { OpenLink, useCopyLink, usePinLinks } from "./use-node-link";

const writeText = vi.fn<(text: string) => Promise<void>>();

afterEach(async () => {
  dismissToasts();
  writeText.mockReset();
  Reflect.deleteProperty(navigator, "clipboard");
  await i18n.changeLanguage("en");
});

function stubClipboard() {
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

let copy: ReturnType<typeof useCopyLink> | null = null;
function Probe() {
  copy = useCopyLink();
  return null;
}

async function setup(extra: [string, ReactNode][] = []) {
  const view = await renderRegions({
    regions: [["probe", <Probe key="p" />], ...extra],
  });
  const doc = makeDocument(120, { id: "doc-1", pageCount: 2 });
  serve(view.rig, doc);
  await waitFor(() =>
    expect(view.rig.client.store.state.doc?.id).toBe("doc-1"),
  );
  return { ...view, doc };
}

describe("copying a link", () => {
  it("copies the page and the nodes and says so", async () => {
    stubClipboard();
    await setup();
    await act(async () => void (await copy!.nodes(["n2", "n3"])));
    const url = `${window.location.origin}/w/doc-1?page=page-0&node=n2,n3`;
    expect(writeText).toHaveBeenCalledWith(url);
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
    expect(screen.getByText(url)).toBeInTheDocument();
  });

  it("drops the ids that are not there", async () => {
    stubClipboard();
    await setup();
    await act(async () => void (await copy!.nodes(["gone", "n2"])));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/w/doc-1?page=page-0&node=n2`,
    );
  });

  it("copies the page in view when nothing is selected", async () => {
    stubClipboard();
    const view = await setup();
    act(() => view.handle.current!.actions.setPage("page-1"));
    await act(async () => void (await copy!.selectionOrPage()));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/w/doc-1?page=page-1`,
    );
  });

  it("copies the selection when there is one", async () => {
    stubClipboard();
    const view = await setup();
    act(() => view.handle.current!.actions.select(["n4"]));
    await act(async () => void (await copy!.selectionOrPage()));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/w/doc-1?page=page-0&node=n4`,
    );
  });

  it("shows the link to copy by hand when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const execCommand = vi.fn(() => false);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    await setup();
    await act(async () => void (await copy!.page("page-1")));
    expect(await screen.findByText("Copy the link")).toBeInTheDocument();
    expect(
      screen.getByText(`${window.location.origin}/w/doc-1?page=page-1`),
    ).toBeInTheDocument();
    Reflect.deleteProperty(document, "execCommand");
  });

  it("in Brazilian Portuguese too", async () => {
    await i18n.changeLanguage("pt-BR");
    stubClipboard();
    await setup();
    await act(async () => void (await copy!.page("page-0")));
    expect(await screen.findByText("Link copiado")).toBeInTheDocument();
  });
});

async function openWith(link: LinkSearch) {
  const onOpened = vi.fn();
  const view = await renderRegions({ regions: [] });
  serve(view.rig, makeDocument(120, { id: "doc-1", pageCount: 2 }));
  await waitFor(() =>
    expect(view.rig.client.store.state.doc?.id).toBe("doc-1"),
  );
  view.rerender(<></>);
  const again = await renderRegions({
    rig: view.rig,
    regions: [["open", <OpenLink key="o" link={link} onOpened={onOpened} />]],
  });
  await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
  return { ...again, onOpened };
}

describe("opening a link", () => {
  it("goes to the page, selects the nodes and focuses on them", async () => {
    const nodes = makeDocument(120, { id: "doc-1", pageCount: 2 })
      .nodes as Record<string, { children?: string[] }>;
    const frame = nodes["page-1"]!.children![0]!;
    const ids = nodes[frame]!.children!.slice(0, 2);
    const { handle } = await openWith({ page: "page-0", node: ids.join(",") });
    const state = handle.current!.state;
    expect(state.pageId).toBe("page-1");
    expect(state.selection).toEqual(ids);
    expect(state.focusRequest?.nodes).toEqual(ids);
  });

  it("opens the page it was on and warns when the node is gone", async () => {
    const { handle } = await openWith({ page: "page-1", node: "gone" });
    expect(handle.current!.state.pageId).toBe("page-1");
    expect(handle.current!.state.selection).toEqual([]);
    expect(
      await screen.findByText("This element no longer exists"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("We opened the page Page 2, where it was."),
    ).toBeInTheDocument();
  });

  it("opens the first page when the page is gone too", async () => {
    const { handle } = await openWith({ page: "nope", node: "gone" });
    expect(handle.current!.state.pageId).toBeNull();
    expect(
      await screen.findByText("We opened the first page."),
    ).toBeInTheDocument();
  });

  it("opens a page link without selecting anything", async () => {
    const { handle } = await openWith({ page: "page-1" });
    expect(handle.current!.state.pageId).toBe("page-1");
    expect(handle.current!.state.selection).toEqual([]);
  });

  it("warns about a page that is gone", async () => {
    await openWith({ page: "nope" });
    expect(
      await screen.findByText("This page no longer exists"),
    ).toBeInTheDocument();
  });
});

let pinLinks: ReturnType<typeof usePinLinks> | null = null;
function PinProbe() {
  pinLinks = usePinLinks();
  return null;
}

describe("links in pins", () => {
  it("names the node, the nodes or the page of a link to this workspace, and nothing for another one", async () => {
    await setup([["pin", <PinProbe key="pin" />]]);
    const base = `${window.location.origin}/w/doc-1`;
    expect(pinLinks!.describe(`${base}?page=page-0&node=n2`)).toBe("Rect 2");
    expect(pinLinks!.describe(`${base}?page=page-0&node=n2,n3`)).toBe(
      "Rect 2 +1",
    );
    expect(pinLinks!.describe(`${base}?page=page-1`)).toBe("Page 2");
    expect(pinLinks!.describe(`${base}?node=gone`)).toBe("Element");
    expect(
      pinLinks!.describe(`${window.location.origin}/w/other?node=n2`),
    ).toBeNull();
    expect(pinLinks!.describe("https://example.com/")).toBeNull();
  });

  it("opens a link to this workspace like the address bar does", async () => {
    const view = await setup([["pin", <PinProbe key="pin" />]]);
    act(() => pinLinks!.open(`${window.location.origin}/w/doc-1?node=n2`));
    await waitFor(() =>
      expect(view.handle.current!.state.selection).toEqual(["n2"]),
    );
  });
});
