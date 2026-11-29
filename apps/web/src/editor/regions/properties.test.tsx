import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Notifications } from "@/components/notifications";
import { LiveProvider } from "@/data/live";
import { dismissToasts } from "@/lib/notify";
import { createLiveRig, docMessage, makeDocument, nodeDelta, type LiveRig } from "@/test/live-harness";
import { EditorProvider, initialEditorState, useEditorStore, type EditorActions } from "../editor-store";
import { ACTIVITY_REFRESH_MS } from "./activity";
import { PANEL_REFRESH_MS, Properties } from "./properties";

afterEach(() => {
  vi.useRealTimers();
  dismissToasts();
});

async function mount(rig: LiveRig = createLiveRig()) {
  const doc = makeDocument(60, { perFrame: 20 });
  let actions!: EditorActions;
  let store!: ReturnType<typeof useEditorStore>;
  function Grab() {
    store = useEditorStore();
    actions = store.actions;
    return null;
  }
  const view = render(
    <LiveProvider client={rig.client}>
      <EditorProvider initial={initialEditorState}>
        <Grab />
        <Properties />
      </EditorProvider>
      <Notifications />
    </LiveProvider>,
  );
  const socket = await rig.connect();
  rig.deliver(docMessage(doc, 1));
  const ids = Object.keys(doc.nodes).filter((id) => id.startsWith("n"));
  return { ...view, rig, socket, doc, ids, select: (next: string[]) => act(() => actions.select(next)), selection: () => store.state.selection, editor: () => store.state };
}

describe("Properties region", () => {
  it("shows the document panel with nothing selected and the node panel for a selected node", async () => {
    const view = await mount();
    expect(screen.getByTestId("document-panel")).toBeInTheDocument();
    view.select([view.ids[0] as string]);
    expect(screen.getByTestId("node-panel")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(view.doc.nodes[view.ids[0] as string]?.name);
    view.unmount();
  });

  it("remembers the collapsed sections under paprika.properties.sections (one prefix, not paprika.paprika.)", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    const view = await mount();
    view.select([view.ids[0] as string]);
    await user.click(screen.getByRole("button", { name: "Position and size" }));
    expect(window.localStorage.getItem("paprika.properties.sections")).toBe(JSON.stringify({ position: false }));
    expect(window.localStorage.getItem("paprika.paprika.properties.sections")).toBeNull();
    window.localStorage.clear();
    view.unmount();
  });

  it("moves the sections stored under the doubled prefix to the current key once, and keeps the current one when both exist", async () => {
    window.localStorage.clear();
    window.localStorage.setItem("paprika.paprika.properties.sections", JSON.stringify({ position: false }));
    const first = await mount();
    expect(window.localStorage.getItem("paprika.properties.sections")).toBe(JSON.stringify({ position: false }));
    expect(window.localStorage.getItem("paprika.paprika.properties.sections")).toBeNull();
    first.unmount();
    window.localStorage.setItem("paprika.paprika.properties.sections", JSON.stringify({ position: true }));
    const second = await mount();
    expect(window.localStorage.getItem("paprika.properties.sections")).toBe(JSON.stringify({ position: false }));
    expect(window.localStorage.getItem("paprika.paprika.properties.sections")).toBeNull();
    second.unmount();
    window.localStorage.clear();
  });

  it("sends an edit as an `update` op with its label and follows the delta the server answers with", async () => {
    const user = userEvent.setup();
    const view = await mount();
    const id = view.ids[0] as string;
    view.select([id]);
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Hero{Enter}");
    const [sent] = view.socket.sentOf("ops");
    expect(sent?.ops).toEqual([{ op: "update", id, props: { name: "Hero" } }]);
    expect(sent?.label).toBeTruthy();
    view.socket.ack(sent?.reqId, 2);
    view.rig.deliver(nodeDelta(view.doc, id, { name: "Hero" }, 2));
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Hero");
    view.unmount();
  });

  it("groups the selection and selects the group once the server accepted it, not before", async () => {
    const user = userEvent.setup();
    const view = await mount();
    const [a, b] = view.ids as [string, string];
    view.select([a, b]);
    await user.click(screen.getByRole("button", { name: "Group" }));
    const [sent] = view.socket.sentOf("ops");
    const op = sent?.ops[0] as { op: string; id: string; ids: string[] };
    expect(op).toMatchObject({ op: "group", ids: [a, b] });
    expect(view.selection()).toEqual([a, b]);
    view.socket.ack(sent?.reqId, 2);
    await waitFor(() => expect(view.selection()).toEqual([op.id]));
    view.unmount();
  });

  it("does not select and shows an error toast when the server refuses, and the editor keeps its selection", async () => {
    const user = userEvent.setup();
    const view = await mount();
    const [a, b] = view.ids as [string, string];
    view.select([a, b]);
    await user.click(screen.getByRole("button", { name: "Group" }));
    const reqId = view.socket.lastReqId("ops");
    act(() => view.socket.receive({ type: "error", reqId: reqId as string, message: "node is locked" }));
    expect(await screen.findByText("Could not apply the change")).toBeInTheDocument();
    expect(screen.getByText("node is locked")).toBeInTheDocument();
    expect(view.selection()).toEqual([a, b]);
    view.unmount();
  });

  it("a rejected plain edit (nobody awaits it) is reported too, once", async () => {
    const user = userEvent.setup();
    const view = await mount();
    view.select([view.ids[0] as string]);
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "X{Enter}");
    act(() => view.socket.receive({ type: "error", reqId: view.socket.lastReqId("ops") as string, message: "refused" }));
    expect(await screen.findByText("refused")).toBeInTheDocument();
    expect(screen.getAllByText("Could not apply the change")).toHaveLength(1);
    view.unmount();
  });

  it("says the connection is down when the edit cannot be sent", async () => {
    const user = userEvent.setup();
    const view = await mount();
    view.select([view.ids[0] as string]);
    act(() => view.socket.drop());
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Y{Enter}");
    expect(await screen.findByText(/Connection lost/)).toBeInTheDocument();
    view.unmount();
  });

  it("says the change may have been applied when the connection dropped after it was sent", async () => {
    const user = userEvent.setup();
    const view = await mount();
    view.select([view.ids[0] as string]);
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Z{Enter}");
    expect(view.socket.lastReqId("ops")).toBeTruthy();
    act(() => view.socket.drop());
    expect(await screen.findByText(/may have been applied/)).toBeInTheDocument();
    expect(screen.queryByText(/cannot be sent/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Could not apply the change")).toHaveLength(1);
    view.unmount();
  });

  it("hints the group shortcuts the way the platform spells them", async () => {
    const view = await mount();
    const [a, b] = view.ids as [string, string];
    view.select([a, b]);
    expect(screen.getByRole("button", { name: "Group" }).getAttribute("title")).toMatch(/G$/);
    view.unmount();
  });

  it("drops a selected node the server deleted: the panel goes back to the document", async () => {
    const view = await mount();
    const id = view.ids[0] as string;
    view.select([id]);
    const nodes = { ...view.rig.client.store.state.doc!.nodes };
    const parent = nodes[id]!.parentId as string;
    view.rig.deliver({ ...nodeDelta(view.doc, parent, {}, 2), nodes: { del: [id] } });
    expect(await screen.findByTestId("document-panel")).toBeInTheDocument();
    view.unmount();
  });

  it("lists the activity in the document panel: you, the agent, and a step as undone", async () => {
    const view = await mount();
    // The panel lists new entries at most every ACTIVITY_REFRESH_MS: time is the test's, so three edits in a row show after it passes.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    view.rig.deliver(nodeDelta(view.doc, view.ids[0] as string, { x: 1 }, 2, { actor: "user", label: "move" }));
    view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, view.ids[1] as string, { x: 1 }, 3, { actor: "agent:claude", label: "update_nodes" }));
    view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, view.ids[1] as string, { x: 2 }, 4, { actor: "user", label: "undo: move", kind: "undo" }));
    act(() => void vi.advanceTimersByTime(ACTIVITY_REFRESH_MS + 20));
    const list = screen.getByRole("list", { name: "Activity" });
    expect(list.textContent).toContain("claude");
    expect(list.textContent).toContain("You");
    expect(list.textContent).toContain("move");
    view.unmount();
  });

  it("an activity row goes to the nodes of its step: their page, selected and centred, as a click on an agent does", async () => {
    const view = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const target = view.ids[25] as string;
    view.rig.deliver(nodeDelta(view.doc, target, { x: 9 }, 2, { actor: "agent:node", label: "update 1 node(s)" }));
    act(() => void vi.advanceTimersByTime(ACTIVITY_REFRESH_MS + 20));
    vi.useRealTimers();
    expect(view.rig.client.store.state.activity[0]?.nodes).toEqual([target]);
    await userEvent.setup().click(screen.getByRole("button", { name: "Go to update 1 node(s) by node" }));
    await waitFor(() => expect(view.editor().focusRequest).toMatchObject({ nodes: [target] }));
    expect(view.selection()).toEqual([target]);
    const page = (id: string): string => {
      const node = view.doc.nodes[id] as { parentId?: string | null; type: string };
      return node.type === "page" ? id : page(node.parentId as string);
    };
    expect(view.editor().pageId ?? "page-0").toBe(page(target));
    view.unmount();
  });

  describe("a panel that still shows an older value (PAP-A-108)", () => {
    /** Selects a rect, then has an agent move it twice: the first move shows at once, the second waits for the rest of the interval. */
    async function stale() {
      const view = await mount();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const id = view.ids[0] as string;
      view.select([id]);
      act(() => void vi.advanceTimersByTime(PANEL_REFRESH_MS + 20));
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { x: 50 }, 2, { actor: "agent:claude", label: "update_nodes" }));
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { x: 77 }, 3, { actor: "agent:claude", label: "update_nodes" }));
      return { ...view, id, x: () => screen.getByRole("textbox", { name: "X" }) as HTMLInputElement };
    }

    it("shows the latest document as soon as the person presses anywhere, without waiting for the interval", async () => {
      const view = await stale();
      expect(view.x().value).toBe("50");
      fireEvent.pointerDown(view.x());
      expect(view.x().value).toBe("77");
      view.unmount();
    });

    it("shows it on a key press and on focus too", async () => {
      const view = await stale();
      fireEvent.focusIn(view.x());
      expect(view.x().value).toBe("77");
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, view.id, { x: 90 }, 4, { actor: "agent:claude", label: "update_nodes" }));
      expect(view.x().value).toBe("77");
      fireEvent.keyDown(view.x(), { key: "Shift" });
      expect(view.x().value).toBe("90");
      view.unmount();
    });

    it("keeps the newer value when the field the person committed changed meanwhile, says so, and applies theirs on request", async () => {
      const view = await stale();
      // A commit that reaches the panel without a press, a key or a focus first (the delta came in between): the control still holds 50.
      fireEvent.change(view.x(), { target: { value: "5" } });
      fireEvent.blur(view.x());
      expect(view.socket.sentOf("ops")).toEqual([]);
      expect(screen.getByText("An agent changed this a moment ago")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Apply mine anyway" }));
      const [sent] = view.socket.sentOf("ops");
      expect(sent?.ops).toEqual([{ op: "update", id: view.id, props: { x: 5 } }]);
      view.unmount();
    });

    it("sends only what the person changed when the agent changed another field", async () => {
      const view = await mount();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const id = view.ids[0] as string;
      view.select([id]);
      act(() => void vi.advanceTimersByTime(PANEL_REFRESH_MS + 20));
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { y: 3 }, 2, { actor: "agent:claude", label: "update_nodes" }));
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { y: 30 }, 3, { actor: "agent:claude", label: "update_nodes" }));
      const x = screen.getByRole("textbox", { name: "X" });
      fireEvent.change(x, { target: { value: "12" } });
      fireEvent.blur(x);
      const [sent] = view.socket.sentOf("ops");
      expect(sent?.ops).toEqual([{ op: "update", id, props: { x: 12 } }]);
      expect(screen.queryByText("An agent changed this a moment ago")).toBeNull();
      view.unmount();
    });

    it("does not take the echo of its own edit for an agent's change (two edits before the panel shows the first)", async () => {
      const view = await mount();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const id = view.ids[0] as string;
      view.select([id]);
      act(() => void vi.advanceTimersByTime(PANEL_REFRESH_MS + 20));
      const x = () => screen.getByRole("textbox", { name: "X" });
      fireEvent.change(x(), { target: { value: "10" } });
      fireEvent.blur(x());
      const [first] = view.socket.sentOf("ops");
      view.socket.ack(first?.reqId, 2);
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { y: 1 }, 2, { actor: "agent:claude", label: "update_nodes" }));
      view.rig.deliver(nodeDelta(view.rig.client.store.state.doc!, id, { x: 10 }, 3, { actor: "user", label: "move" }));
      fireEvent.change(x(), { target: { value: "11" } });
      fireEvent.blur(x());
      const sent = view.socket.sentOf("ops");
      expect(sent.at(-1)?.ops).toEqual([{ op: "update", id, props: { x: 11 } }]);
      expect(screen.queryByText("An agent changed this a moment ago")).toBeNull();
      view.unmount();
    });
  });
});
