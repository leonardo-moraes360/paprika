import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dismissToasts } from "@/lib/notify";
import { renderRegions, serve } from "@/test/collab-harness";
import { deltaMessage } from "@/test/live-harness";
import { useApplyOps } from "./use-apply";

afterEach(() => dismissToasts());

let apply: ReturnType<typeof useApplyOps> | null = null;
function Probe() {
  apply = useApplyOps();
  return null;
}

describe("the toast of an action that did not go through", () => {
  it("says the change was not sent when the socket was down, and that it MAY HAVE BEEN APPLIED when the connection dropped with it in flight", async () => {
    const view = await renderRegions({ regions: [["probe", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    const pending = apply!([{ op: "noop" } as never], "x");
    await act(async () => {
      await Promise.resolve();
      view.socket.drop();
      await pending;
    });
    expect(await screen.findByText("Connection lost while sending. The change may have been applied: check before trying again.")).toBeInTheDocument();
    dismissToasts();
    await act(async () => void (await apply!([{ op: "noop" } as never], "y")));
    expect(await screen.findByText("Connection lost. Changes cannot be sent until it is back.")).toBeInTheDocument();
  });
});

describe("an action that went through", () => {
  it("resolves only once the page shows the version the ack announced, not on the ack alone", async () => {
    const view = await renderRegions({ regions: [["probe", <Probe key="p" />]] });
    serve(view.rig, view.doc, 4);
    let settled: boolean | null = null;
    const pending = apply!([{ op: "noop" } as never], "x").then((ok) => (settled = ok));
    await act(async () => void (await Promise.resolve()));
    view.rig.push({ type: "ack", reqId: view.socket.lastReqId("ops") as string, version: 5 });
    await act(async () => void (await Promise.resolve()));
    expect(settled).toBeNull();
    view.rig.deliver(deltaMessage(view.doc, 5, { base: 4, name: "echo" }));
    await act(async () => void (await pending));
    expect(settled).toBe(true);
  });
});

describe("a write the team refused by role", () => {
  const refuse = async (message: string) => {
    const view = await renderRegions({ regions: [["probe", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    let ok: boolean | null = null;
    const pending = apply!([{ op: "noop" } as never], "x").then((result) => (ok = result));
    await act(async () => void (await Promise.resolve()));
    await act(async () => {
      view.rig.push({ type: "error", reqId: view.socket.lastReqId("ops") as string, message });
      await pending;
    });
    return () => ok;
  };

  it("warns a commenter with what the role allows instead of a red failure", async () => {
    const ok = await refuse("read only: your role in the team is commenter, so only comments and replies can be added in this shared workspace; ask a team admin to change your role");
    expect(ok()).toBe(false);
    expect(await screen.findByText("You cannot edit this workspace")).toBeInTheDocument();
    expect(screen.getByText(/Use Comment \(I\) to ask for the change/)).toBeInTheDocument();
    expect(screen.queryByText("Could not apply the change")).not.toBeInTheDocument();
  });

  it("names the cap when the refused write came from an agent of this instance", async () => {
    await refuse("read only: agents of this instance are capped at viewer, so this shared workspace is read only; the person running this Paprika can lift the cap");
    expect(await screen.findByText("Agents of this Paprika are capped at viewing. Whoever runs this Paprika can lift the cap in the Team tab.")).toBeInTheDocument();
  });
});

describe("a write to a library component's linked copy", () => {
  it("warns that it cannot be edited here, names the library and offers to open it there", async () => {
    const view = await renderRegions({ regions: [["probe", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    const pending = apply!([{ op: "noop" } as never], "x");
    await act(async () => void (await Promise.resolve()));
    await act(async () => {
      view.rig.push({
        type: "error",
        reqId: view.socket.lastReqId("ops") as string,
        message: `"Button" is a read-only copy of a component from library "Brand" v3: edit it in the library (/w/lib1?node=btn&page=p9), publish a version and update this workspace (update_library); instances keep their own props, overrides and slots`,
      });
      await pending;
    });
    expect(await screen.findByText("You cannot edit “Button” here")).toBeInTheDocument();
    expect(screen.getByText("It comes from Brand.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in library" })).toBeInTheDocument();
    expect(screen.queryByText("Could not apply the change")).not.toBeInTheDocument();
  });

  it("says library tokens change only in the library", async () => {
    const view = await renderRegions({ regions: [["probe", <Probe key="p" />]] });
    serve(view.rig, view.doc);
    const pending = apply!([{ op: "noop" } as never], "x");
    await act(async () => void (await Promise.resolve()));
    await act(async () => {
      view.rig.push({ type: "error", reqId: view.socket.lastReqId("ops") as string, message: "tokens that came from a library are read-only here: change them in the library, publish a version and update this workspace (update_library)" });
      await pending;
    });
    expect(await screen.findByText("Tokens that came from a library change only in the library")).toBeInTheDocument();
  });
});
