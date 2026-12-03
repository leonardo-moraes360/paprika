import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Browser, type Page, type WebSocketRoute } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { pinLocale } from "./locale.js";
import { startServer, type ExternalServer } from "../harness.js";

const root = resolve(import.meta.dirname, "../../../..");
const webRoot = join(root, "apps/web/dist/client");
const POLL = { timeout: 10_000 };
const LATE_VIEW_MS = 600;

describe.skipIf(!existsSync(webRoot))("E2E: reconectar não leva para a primeira página", () => {
  let external: ExternalServer;
  let browser: Browser;
  let agent: Client;
  let active: string;
  let ws: string;

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await agent.callTool({ name, arguments: { workspaceId: ws, ...args } });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    return r;
  };

  beforeAll(async () => {
    external = await startServer({ webRoot });
    active = (await external.doc()).id;
    browser = await chromium.launch(process.env.PAPRIKA_CHROMIUM ? { executablePath: process.env.PAPRIKA_CHROMIUM } : {});
    agent = new Client({ name: "reconnect-agent", version: "0" });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${external.url}/mcp`)));
    await agent.callTool({ name: "create_nodes", arguments: { nodes: [{ type: "frame", id: "ativo-frame", name: "Frame ativo", width: 200, height: 120, fill: "#ffffff" }] } });
    const made = await agent.callTool({ name: "create_workspace", arguments: { name: "Outro" } });
    ws = (made as unknown as { structuredContent: { workspace: { id: string } } }).structuredContent.workspace.id;
    await call("create_page", { id: "pg-um", name: "Um" });
    await call("create_page", { id: "pg-dois", name: "Dois" });
    await call("create_nodes", { parentId: "pg-um", nodes: [{ type: "frame", id: "f-um", name: "Frame um", width: 200, height: 120, fill: "#ffffff" }] });
    await call("create_nodes", { parentId: "pg-dois", nodes: [{ type: "frame", id: "f-dois", name: "Frame dois", width: 200, height: 120, fill: "#ffcc00" }] });
  }, 60_000);

  afterAll(async () => {
    await agent?.close();
    await browser?.close();
    await external?.stop();
  });

  const pageButton = (page: Page, name: string) => page.getByRole("list", { name: "Páginas" }).getByRole("button", { name, exact: true });

  it("um view atrasado na reconexão (a página ocupada) não troca o workspace na tela nem volta para a primeira página", async () => {
    expect((await external.doc()).id).toBe(active);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await pinLocale(page, "pt-BR");
    const routes: WebSocketRoute[] = [];
    const docIds: string[] = [];
    await page.routeWebSocket(/\/ws$/, (route) => {
      const late = routes.length > 0;
      routes.push(route);
      const upstream = route.connectToServer();
      upstream.onMessage((m) => {
        if (late && typeof m === "string" && m.startsWith('{"type":"doc"')) docIds.push((JSON.parse(m) as { doc: { id: string } }).doc.id);
        route.send(m);
      });
      route.onMessage((m) => {
        // A busy tab answers the open late: its `view` reaches the server after the server's short wait.
        if (late && typeof m === "string" && m.includes('"type":"view"')) setTimeout(() => upstream.send(m), LATE_VIEW_MS);
        else upstream.send(m);
      });
    });
    let unmounted = 0;
    await page.exposeFunction("__editorGone", () => void (unmounted += 1));
    await page.goto(`${external.url}/w/${ws}`);
    await page.waitForSelector('[data-paprika-id="f-um"]', POLL);
    await pageButton(page, "Dois").click();
    await page.waitForSelector('[data-paprika-id="f-dois"]', POLL);
    await expect.poll(() => pageButton(page, "Dois").getAttribute("aria-current"), POLL).toBe("page");
    await page.evaluate(() => {
      const target = document.querySelector('[data-workspace-route="editor"]')?.parentElement;
      if (!target) throw new Error("editor not mounted");
      new MutationObserver(() => {
        if (!document.querySelector('[data-workspace-route="editor"]')) (window as unknown as { __editorGone: () => void }).__editorGone();
      }).observe(document.body, { childList: true, subtree: true });
    });

    await routes[0]!.close();
    await expect.poll(() => routes.length, POLL).toBe(2);
    await page.waitForTimeout(LATE_VIEW_MS + 1500);

    expect(await pageButton(page, "Dois").getAttribute("aria-current")).toBe("page");
    expect(await page.locator('[data-paprika-id="f-dois"]').count()).toBe(1);
    expect(await page.locator('[data-paprika-id="ativo-frame"]').count()).toBe(0);
    expect(unmounted).toBe(0);
    expect(docIds, "o servidor mandou o workspace ativo antes do view atrasado").toContain(active);
    await context.close();
  }, 60_000);
});
