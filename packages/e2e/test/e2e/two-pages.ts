import { expect } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

export type WorkspaceCall = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** Creates a workspace with pages "Um" (pg-um, frame f-um) and "Dois" (pg-dois, frame f-dois), and a call bound to it. */
export async function seedTwoPages(agent: Client, name: string): Promise<{ id: string; call: WorkspaceCall }> {
  const made = await agent.callTool({ name: "create_workspace", arguments: { name } });
  const id = (made as unknown as { structuredContent: { workspace: { id: string } } }).structuredContent.workspace.id;
  const call: WorkspaceCall = async (tool, args) => {
    const r = await agent.callTool({ name: tool, arguments: { workspaceId: id, ...args } });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    return r;
  };
  await call("create_page", { id: "pg-um", name: "Um" });
  await call("create_page", { id: "pg-dois", name: "Dois" });
  await call("create_nodes", { parentId: "pg-um", nodes: [{ type: "frame", id: "f-um", name: "Frame um", width: 200, height: 120, fill: "#ffffff" }] });
  await call("create_nodes", { parentId: "pg-dois", nodes: [{ type: "frame", id: "f-dois", name: "Frame dois", width: 200, height: 120, fill: "#ffcc00" }] });
  return { id, call };
}
