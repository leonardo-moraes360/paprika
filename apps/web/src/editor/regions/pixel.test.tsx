import {
  applyOps,
  createDocument,
  encodeCel,
  type Document,
  type Op,
} from "@paprika/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LiveProvider } from "@/data/live";
import {
  createLiveRig,
  deltaMessage,
  docMessage,
  nodeDelta,
} from "@/test/live-harness";
import {
  EditorProvider,
  initialEditorState,
  useEditorStore,
} from "../editor-store";
import { useEditorShortcuts } from "../shortcuts";
import {
  PixelBarRegion,
  PixelGuard,
  PixelPaletteRegion,
  PixelPreviewRegion,
  PixelRigRegion,
  PixelTimelineRegion,
  PixelUnlinkRegion,
} from "./pixel";

function spriteDoc(): Document {
  const ops: Op[] = [
    { op: "add_page", id: "page", name: "Page" } as unknown as Op,
    {
      op: "create",
      parentId: "page",
      node: {
        type: "rect",
        id: "box",
        name: "Box",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      },
    } as unknown as Op,
    {
      op: "create",
      parentId: "page",
      node: {
        type: "sprite",
        id: "s",
        name: "Hero",
        x: 100,
        y: 50,
        width: 80,
        height: 40,
        gridWidth: 4,
        gridHeight: 2,
        palette: [
          { color: "#00000000" },
          { color: "#ff0000", name: "red" },
          { color: "#0000ff" },
        ],
        frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
      },
    } as unknown as Op,
    {
      op: "create",
      parentId: "s",
      node: {
        type: "sprite_layer",
        id: "l0",
        name: "base",
        cels: {
          "0": { x: 0, y: 0, w: 1, h: 1, data: encodeCel(Uint8Array.of(1), 1) },
        },
      },
    } as unknown as Op,
    {
      op: "create",
      parentId: "s",
      node: { type: "sprite_layer", id: "l1", name: "top" },
    } as unknown as Op,
  ];
  return applyOps(createDocument("Sprites", "doc-s"), ops).doc;
}

async function mount() {
  const rig = createLiveRig();
  const doc = spriteDoc();
  let store!: ReturnType<typeof useEditorStore>;
  function Shell() {
    store = useEditorStore();
    useEditorShortcuts();
    return (
      <>
        <PixelGuard />
        <PixelBarRegion />
        <PixelPaletteRegion />
        <PixelPreviewRegion />
        <PixelRigRegion />
        <PixelTimelineRegion />
        <PixelUnlinkRegion />
      </>
    );
  }
  const view = render(
    <LiveProvider client={rig.client}>
      <EditorProvider initial={initialEditorState}>
        <Shell />
      </EditorProvider>
    </LiveProvider>,
  );
  await rig.connect();
  act(() => rig.deliver(docMessage(doc, 1)));
  const key = (k: string) =>
    act(() => void fireEvent.keyDown(document.body, { key: k }));
  const unmount = () => {
    const socket = rig.sockets.last;
    const version = rig.client.store.state.version || 1;
    act(() => {
      for (const msg of socket.sentOf("ops")) {
        if (msg.reqId) socket.ack(msg.reqId, version);
      }
    });
    view.unmount();
  };
  return {
    ...view,
    unmount,
    rig,
    doc,
    state: () => store.state,
    actions: () => store.actions,
    key,
  };
}

describe("pixel edit mode in the editor", () => {
  it("Enter on a selected sprite enters the mode on its top layer, with the first colour and transparency", async () => {
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    expect(m.state().pixel).toMatchObject({
      spriteId: "s",
      layerId: "l1",
      frame: 0,
      tool: "pencil",
      primary: 1,
      secondary: 0,
      brush: 1,
      grid: true,
    });
    expect(
      screen.getByText("Hero · 4×2 · indexed · 3 colors"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("pixel-palette")).toBeInTheDocument();
    m.unmount();
  });

  it("the letters pick the pixel tools, X swaps, the comma and the period step frames and Esc leaves", async () => {
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const tools = (["B", "E", "G", "I", "L", "U"] as const).map((k) => {
      m.key(k.toLowerCase());
      return m.state().pixel?.tool;
    });
    expect(tools).toEqual([
      "pencil",
      "eraser",
      "bucket",
      "eyedropper",
      "line",
      "rect",
    ]);
    expect(m.state().tool).toBe("select");
    m.key("x");
    expect(m.state().pixel).toMatchObject({ primary: 0, secondary: 1 });
    m.key(",");
    expect(m.state().pixel?.frame).toBe(2);
    m.key(".");
    m.key(".");
    expect(m.state().pixel?.frame).toBe(1);
    m.key("Delete");
    expect(m.state().selection).toEqual(["s"]);
    m.key("Escape");
    expect(m.state().pixel).toBeNull();
    m.key("r");
    expect(m.state().tool).toBe("rect");
    m.unmount();
  });

  it("the palette and the bar drive the mode, and the tool and brush are remembered for the next time", async () => {
    const user = userEvent.setup();
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    await user.click(screen.getByRole("button", { name: "Color 2" }));
    fireEvent.contextMenu(screen.getByRole("button", { name: "1 · red" }));
    expect(m.state().pixel).toMatchObject({ primary: 2, secondary: 1 });
    await user.click(screen.getByRole("checkbox", { name: "Onion skin" }));
    await user.click(screen.getByRole("button", { name: "Next frame" }));
    expect(m.state().pixel).toMatchObject({ onion: true, frame: 1 });
    act(() => m.actions().setPixel({ tool: "eraser" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(m.state().pixel).toBeNull();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    expect(m.state().pixel).toMatchObject({
      tool: "eraser",
      onion: true,
      frame: 0,
    });
    m.unmount();
  });

  it("follows the layer picked in the layers panel and leaves when something else is picked or the sprite goes away", async () => {
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    act(() => m.actions().select(["l0"]));
    expect(m.state().pixel?.layerId).toBe("l0");
    act(() => m.actions().select(["box"]));
    expect(m.state().pixel).toBeNull();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const gone = applyOps(m.doc, [{ op: "delete", id: "s" } as Op]).doc;
    act(() =>
      m.rig.deliver(
        deltaMessage(gone, 2, {
          nodes: { set: { page: gone.nodes.page! }, del: ["s", "l0", "l1"] },
        }),
      ),
    );
    expect(m.state().pixel).toBeNull();
    m.unmount();
  });

  it("adds a palette color as one step and picks it, and edits the color of an entry", async () => {
    const user = userEvent.setup();
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    await user.click(screen.getByRole("button", { name: "Add a color" }));
    const socket = m.rig.sockets.last;
    const [sent] = socket.sentOf("ops");
    expect(sent?.ops).toEqual([
      {
        op: "update",
        id: "s",
        props: {
          palette: [
            { color: "#00000000" },
            { color: "#ff0000", name: "red" },
            { color: "#0000ff" },
            { color: "#ff0000" },
          ],
        },
      },
    ]);
    expect(sent?.label).toBe("add palette color");
    const palette = [
      { color: "#00000000" },
      { color: "#ff0000", name: "red" },
      { color: "#0000ff" },
      { color: "#ff0000" },
    ];
    await act(async () => {
      socket.ack(sent?.reqId, 2);
      m.rig.deliver(nodeDelta(m.doc, "s", { palette }, 2));
    });
    expect(m.state().pixel?.primary).toBe(3);
    expect(screen.getByTestId("pixel-entry")).toHaveTextContent("#ff0000");
    m.unmount();
  });

  it("asks before painting a linked cel and answers the canvas", async () => {
    const user = userEvent.setup();
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const answers: boolean[] = [];
    act(() =>
      m.actions().askUnlink({ frame: 2, link: 0, answer: (ok) => answers.push(ok) }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Separate and paint" }),
    );
    expect(answers[0]).toBe(true);
    expect(m.state().pixelUnlink).toBeNull();
    act(() =>
      m.actions().askUnlink({ frame: 2, link: 0, answer: (ok) => answers.push(ok) }),
    );
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "This cel repeats frame 1",
    );
    await user.keyboard("{Escape}");
    expect(answers).toEqual([true, false]);
    expect(m.state().pixelUnlink).toBeNull();
    expect(m.state().pixel).not.toBeNull();
    m.unmount();
  });

  it("the timeline plays the frames with their durations, Enter pauses, and it edits durations and layer flags", async () => {
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const timeline = screen.getByTestId("pixel-timeline");
    expect(
      screen.getByRole("button", { name: "base, frame 1" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "top, frame 1, empty" }),
    ).toHaveAttribute("tabindex", "0");
    vi.useFakeTimers();
    m.key("Enter");
    expect(m.state().pixelPlaying).toBe(true);
    act(() => void vi.advanceTimersByTime(100));
    expect(m.state().pixel?.frame).toBe(1);
    act(() => void vi.advanceTimersByTime(200));
    expect(m.state().pixel?.frame).toBe(0);
    act(() => m.actions().setPixelLoop(false));
    act(() => void vi.advanceTimersByTime(300));
    expect(m.state().pixel?.frame).toBe(2);
    expect(m.state().pixelPlaying).toBe(false);
    act(() => m.actions().setPixelPlaying(true));
    m.key("Enter");
    expect(m.state().pixelPlaying).toBe(false);
    vi.useRealTimers();
    const socket = m.rig.sockets.last;
    fireEvent.click(
      within(timeline).getByRole("button", { name: "Lock base" }),
    );
    const field = within(timeline).getByRole("textbox", {
      name: "Duration of frame 3",
    });
    fireEvent.change(field, { target: { value: "250" } });
    fireEvent.blur(field);
    const sent = socket.sentOf("ops").map((o) => [o.ops, o.label]);
    expect(sent).toContainEqual([
      [{ op: "update", id: "l0", props: { locked: true } }],
      "lock",
    ]);
    expect(sent).toContainEqual([
      [
        {
          op: "update",
          id: "s",
          props: {
            frames: [{ duration: 100 }, { duration: 100 }, { duration: 250 }],
          },
        },
      ],
      "change frame duration",
    ]);
    m.unmount();
  });

  it("adds a root bone from PixelRigRegion and toggles the skeleton overlay from PixelBarRegion", async () => {
    const user = userEvent.setup();
    const m = await mount();
    act(() =>
      m.actions().enterPixels({
        spriteId: "s",
        layerId: "l0",
        frame: 0,
        primary: 1,
        secondary: 0,
      }),
    );

    const skelToggle = screen.getByRole("checkbox", { name: "Skeleton" });
    expect(skelToggle).toBeChecked();
    await user.click(skelToggle);
    expect(m.state().pixel?.rig).toBe(false);

    const socket = m.rig.sockets.last;
    await user.click(screen.getByRole("button", { name: "Add root bone" }));
    const sent = socket.sentOf("ops");
    const addCall = sent.find((o) => o.label === "add bone");
    expect(addCall).toBeDefined();
    expect(addCall?.ops).toEqual([
      {
        op: "update",
        id: "s",
        props: {
          rig: {
            bones: [
              {
                id: "bone-1",
                name: "Root",
                parentId: null,
                x: 2,
                y: 1,
                rotation: -90,
                length: 2,
              },
            ],
            poses: {},
          },
        },
      },
    ]);
    m.unmount();
  });

  it("adds, duplicates and deletes frames via sprite_frames ops and scales playback timer by speed", async () => {
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const timeline = screen.getByTestId("pixel-timeline");
    const socket = m.rig.sockets.last;

    fireEvent.click(within(timeline).getByRole("button", { name: "Add frame" }));
    fireEvent.click(within(timeline).getByRole("button", { name: "Duplicate frame" }));
    fireEvent.click(within(timeline).getByRole("button", { name: "Delete frame" }));

    const sent = socket.sentOf("ops").map((o) => [o.ops, o.label]);
    expect(sent).toContainEqual([
      [{ op: "sprite_frames", id: "s", action: "insert", at: 1, count: 1 }],
      "add frame",
    ]);
    expect(sent).toContainEqual([
      [{ op: "sprite_frames", id: "s", action: "duplicate", at: 0, count: 1 }],
      "duplicate frame",
    ]);
    expect(sent).toContainEqual([
      [{ op: "sprite_frames", id: "s", action: "delete", at: 0, count: 1 }],
      "delete frame",
    ]);

    act(() => m.actions().setPixelOnion({ before: 2, after: 0, loop: true }));
    expect(m.state().pixel?.onionSettings).toMatchObject({ before: 2, after: 0, loop: true });

    vi.useFakeTimers();
    act(() => m.actions().setPixel({ frame: 0 }));
    act(() => m.actions().setPixelSpeed(2));
    act(() => m.actions().setPixelPlaying(true));
    act(() => void vi.advanceTimersByTime(50));
    expect(m.state().pixel?.frame).toBe(1);
    act(() => m.actions().setPixelPlaying(false));
    vi.useRealTimers();
    m.unmount();
  });

  it("edits tags via update op, honors tag repeat on playback and toggles floating preview", async () => {
    const user = userEvent.setup();
    const m = await mount();
    act(() => m.actions().select(["s"]));
    m.key("Enter");
    const timeline = screen.getByTestId("pixel-timeline");
    const socket = m.rig.sockets.last;

    await user.click(within(timeline).getByRole("button", { name: "Add tag" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "dash");
    await user.click(screen.getByRole("button", { name: "Save tag" }));
    const sent = socket.sentOf("ops").map((o) => [o.ops, o.label]);
    expect(sent).toContainEqual([
      [
        {
          op: "update",
          id: "s",
          props: {
            tags: [{ name: "dash", from: 0, to: 0, direction: "forward" }],
          },
        },
      ],
      "edit animation tags",
    ]);

    const tagged = [
      { name: "dash", from: 0, to: 1, direction: "forward" as const, repeat: 1 },
    ];
    act(() => m.rig.deliver(nodeDelta(m.doc, "s", { tags: tagged }, 2)));
    act(() => m.actions().setPixelTag("dash"));

    vi.useFakeTimers();
    act(() => m.actions().setPixelPlaying(true));
    act(() => void vi.advanceTimersByTime(100));
    expect(m.state().pixel?.frame).toBe(1);
    act(() => void vi.advanceTimersByTime(100));
    expect(m.state().pixelPlaying).toBe(false);
    vi.useRealTimers();

    await user.click(within(timeline).getByRole("button", { name: "Animation preview" }));
    expect(screen.getByTestId("pixel-preview")).toBeInTheDocument();
    expect(screen.getByTestId("pixel-preview")).toHaveTextContent("dash");
    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(screen.queryByTestId("pixel-preview")).toBeNull();
    m.unmount();
  });
});
