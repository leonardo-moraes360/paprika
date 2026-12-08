import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveRig, docMessage, makeDocument, nodeDelta } from "@/test/live-harness";
import { memoryDocCache } from "./doc-cache";

const doc = makeDocument(120, { id: "w1" });
const ids = Object.keys(doc.nodes);
const [a, b] = [ids[10] as string, ids[11] as string];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const flushMicrotasks = () => act(async () => void (await Promise.resolve()));

async function openAndCache(cache: ReturnType<typeof memoryDocCache>) {
  const rig = createLiveRig({ cache, cacheDelayMs: 100 });
  const socket = await rig.connect();
  const viewed = rig.client.view("w1");
  await flushMicrotasks();
  rig.deliver(docMessage(doc, 7));
  act(() => socket.ack(socket.lastReqId("view"), 7, { workspaceId: "w1", epoch: 1234 }));
  await viewed;
  rig.deliver(nodeDelta(doc, a, { x: 42 }, 8));
  await act(async () => void vi.advanceTimersByTime(150));
  return { rig, socket };
}

describe("cache of the last version (PAP-A-073)", () => {
  it("saves the document once it is still, with the epoch of the view ack", async () => {
    const cache = memoryDocCache();
    const { rig } = await openAndCache(cache);
    const entry = cache.entries.get("w1");
    expect(entry).toMatchObject({ id: "w1", epoch: 1234, version: 8, loadedPages: null });
    expect((entry?.doc.nodes[a] as { x: number }).x).toBe(42);
    rig.client.stop();
  });

  it("a new tab shows the cached version at once and asks only for what changed since", async () => {
    const cache = memoryDocCache();
    (await openAndCache(cache)).rig.client.stop();

    const rig = createLiveRig({ cache, cacheDelayMs: 100 });
    const socket = await rig.connect();
    const viewed = rig.client.view("w1");
    await flushMicrotasks();
    expect(rig.client.store.state.doc?.id).toBe("w1");
    expect(rig.client.store.state.version).toBe(8);
    expect(socket.sentOf("view").at(-1)).toMatchObject({ workspaceId: "w1", since: 8, epoch: 1234 });
    expect(socket.sentOf("view").at(-1)).not.toHaveProperty("cachedPages");

    rig.deliver({ ...nodeDelta(rig.client.store.state.doc!, b, { x: 5 }, 11), base: 8, actor: "server", kind: "reload", label: "" });
    act(() => socket.ack(socket.lastReqId("view"), 11, { workspaceId: "w1", epoch: 1234, resumed: true }));
    await viewed;
    const state = rig.client.store.state;
    expect(state.version).toBe(11);
    expect((state.doc?.nodes[a] as { x: number }).x).toBe(42);
    expect((state.doc?.nodes[b] as { x: number }).x).toBe(5);
    expect(state.activity).toEqual([]);
    expect(socket.sentOf("view")).toHaveLength(1);
  });

  it("a snapshot of the same version replaces the cached document: the server did not resume it", async () => {
    const cache = memoryDocCache();
    (await openAndCache(cache)).rig.client.stop();

    const rig = createLiveRig({ cache });
    const socket = await rig.connect();
    rig.client.view("w1").catch(() => {});
    await flushMicrotasks();
    const fresh = makeDocument(120, { id: "w1", name: "Made again" });
    rig.deliver(docMessage(fresh, 8));
    expect(rig.client.store.state.doc?.name).toBe("Made again");
    expect(socket.sentOf("view")).toHaveLength(1);
  });

  it("a snapshot of the active workspace sent before the view does not replace the cached one", async () => {
    const cache = memoryDocCache();
    (await openAndCache(cache)).rig.client.stop();

    const rig = createLiveRig({ cache });
    const socket = await rig.connect();
    const viewed = rig.client.view("w1");
    await flushMicrotasks();
    rig.deliver(docMessage(makeDocument(10, { id: "active", name: "Active" }), 3));
    expect(rig.client.store.state.doc?.id).toBe("w1");
    rig.deliver({ ...nodeDelta(rig.client.store.state.doc!, b, { x: 5 }, 9), base: 8, actor: "server", kind: "reload", label: "" });
    act(() => socket.ack(socket.lastReqId("view"), 9, { workspaceId: "w1", epoch: 1234, resumed: true }));
    await viewed;
    expect(rig.client.store.state.doc?.id).toBe("w1");
    expect(rig.client.store.state.version).toBe(9);
    expect((rig.client.store.state.doc?.nodes[b] as { x: number }).x).toBe(5);
    rig.client.stop();
  });

  it("a reconnection resumes from the version in hand", async () => {
    const cache = memoryDocCache();
    const { rig, socket } = await openAndCache(cache);
    act(() => socket.drop());
    await act(async () => void vi.advanceTimersByTime(1000));
    const second = rig.sockets.last;
    act(() => second.open());
    expect(second.sentOf("view").at(-1)).toMatchObject({ workspaceId: "w1", since: 8, epoch: 1234 });
    rig.client.stop();
  });

  it("a missed delta asks again from the version in hand, not for a whole snapshot", async () => {
    const cache = memoryDocCache();
    const { rig, socket } = await openAndCache(cache);
    rig.deliver({ ...nodeDelta(rig.client.store.state.doc!, b, { x: 9 }, 12), base: 11 });
    expect(socket.sentOf("view").at(-1)).toMatchObject({ since: 8, epoch: 1234 });
    rig.client.stop();
  });

  it("sends the cached pages of a partial document", async () => {
    const cache = memoryDocCache();
    await cache.save({ id: "w1", epoch: 9, version: 3, doc, loadedPages: [ids[0] as string], savedAt: 1 });
    const rig = createLiveRig({ cache });
    const socket = await rig.connect();
    rig.client.view("w1").catch(() => {});
    await flushMicrotasks();
    expect(rig.client.store.state.loadedPages).toEqual([ids[0]]);
    expect(socket.sentOf("view").at(-1)).toMatchObject({ since: 3, epoch: 9, cachedPages: [ids[0]] });
    rig.client.stop();
  });

  it("adopts loaded from a resume delta when the cache held a full document", async () => {
    const cache = memoryDocCache();
    const paged = {
      id: "w1",
      name: "W",
      tokens: {},
      modes: {},
      assets: {},
      rootIds: ["p1", "p2"],
      nodes: {
        p1: { id: "p1", type: "page", name: "Page 1", parentId: null, children: [] },
        p2: { id: "p2", type: "page", name: "Page 2", parentId: null, children: [] },
      },
    } as never;
    await cache.save({ id: "w1", epoch: 9, version: 3, doc: paged, loadedPages: null, savedAt: 1 });
    const rig = createLiveRig({ cache });
    const socket = await rig.connect();
    const viewed = rig.client.view("w1");
    await flushMicrotasks();
    expect(rig.client.store.state.loadedPages).toBeNull();
    rig.deliver({ type: "delta", id: "w1", base: 3, version: 3, actor: "server", kind: "reload", label: "", canUndo: false, canRedo: false, loaded: ["p1"] });
    act(() => socket.ack(socket.lastReqId("view"), 3, { workspaceId: "w1", epoch: 9, resumed: true }));
    await viewed;
    expect(rig.client.store.state.loadedPages).toEqual(["p1"]);
    rig.client.showPage("p2");
    expect(socket.sentOf("page")).toEqual([{ type: "page", pageId: "p2", reqId: expect.any(String) }]);
    rig.client.stop();
  });

  it("forgets a workspace that was deleted", async () => {
    const cache = memoryDocCache();
    const { rig } = await openAndCache(cache);
    rig.push({ type: "workspaceOp", op: { at: 1, actor: "user", op: "delete", workspaceId: "w1", workspaceName: "W", detail: {} } });
    await flushMicrotasks();
    expect(cache.entries.has("w1")).toBe(false);
    rig.client.stop();
  });

  it("keeps at most five workspaces, dropping the ones saved least recently", async () => {
    const cache = memoryDocCache();
    for (let i = 0; i < 7; i += 1) await cache.save({ id: `w${i}`, epoch: 1, version: 1, doc, loadedPages: null, savedAt: i });
    expect([...cache.entries.keys()].sort()).toEqual(["w2", "w3", "w4", "w5", "w6"]);
  });
});
