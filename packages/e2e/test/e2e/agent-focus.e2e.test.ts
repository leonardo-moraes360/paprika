import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { callTool, closeSeededCanvas, connectAgent, openSeededCanvas, webDist, type CanvasSession } from "./seededCanvas.js";

describe.skipIf(!existsSync(webDist))("E2E: ir até o agente centraliza o alvo", () => {
  let session!: CanvasSession;
  let page: Page;
  const clients: Client[] = [];
  const shots = process.env.PAPRIKA_SHOTS;

  beforeAll(async () => {
    session = await openSeededCanvas("paprika-agent-focus-");
    page = session.page;
  }, 60_000);

  afterAll(async () => {
    await closeSeededCanvas(session, clients);
  });

  const centerOff = async (id: string) => {
    const vp = (await page.getByTestId("viewport").boundingBox())!;
    const node = await page.locator(`[data-paprika-id="${id}"]`).boundingBox();
    if (!node) return Infinity;
    return Math.max(Math.abs(node.x + node.width / 2 - (vp.x + vp.width / 2)), Math.abs(node.y + node.height / 2 - (vp.y + vp.height / 2)));
  };
  const goTo = async (name: string) => {
    const toggle = page.getByRole("banner").getByRole("button", { name: /agentes? ativos?/ });
    await toggle.click();
    const roster = page.getByRole("dialog", { name: /agentes? ativos?/ });
    await roster.getByRole("button", { name: new RegExp(`Ir até ${name}$`) }).click();
    await page.keyboard.press("Escape");
  };

  it("na mesma página, com a câmera longe e com zoom", async () => {
    const agent = await connectAgent(session.url, "longe", clients);
    await callTool(agent, "create_nodes", { parentId: "plano", nodes: [{ type: "rect", id: "focus-a", x: 8, y: 8, width: 24, height: 16, fill: "#3b82f6" }] });
    const vp = (await page.getByTestId("viewport").boundingBox())!;
    await page.mouse.move(vp.x + 40, vp.y + 40);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400);
    await page.keyboard.down("Control");
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
    await page.keyboard.up("Control");
    await goTo("longe");
    await expect.poll(() => centerOff("focus-a")).toBeLessThan(2);
    if (shots) await page.screenshot({ path: `${shots}/focus-same-page.png` });
  }, 60_000);

  it("numa página que a aba ainda não carregou", async () => {
    await page.getByRole("button", { name: "Nova página" }).click();
    await expect.poll(async () => (await session.external.doc()).rootIds.length).toBe(2);
    const doc = await session.external.doc();
    const first = doc.rootIds[0] as string;
    const second = doc.rootIds[1] as string;
    const agent = await connectAgent(session.url, "outra", clients);
    await callTool(agent, "create_nodes", {
      parentId: second,
      nodes: [
        { type: "frame", id: "focus-big", name: "Grande", x: 0, y: 0, width: 400, height: 300, fill: "#ffffff" },
        { type: "frame", id: "focus-far", name: "Longe", x: 3000, y: 2000, width: 120, height: 80, fill: "#ffcc00" },
      ],
    });
    await page.getByRole("button", { name: (doc.nodes[first] as { name: string }).name, exact: true }).click();
    await page.reload();
    await page.waitForSelector('[data-paprika-id="login"]');
    await callTool(agent, "update_nodes", { updates: [{ id: "focus-far", props: { notes: "aqui" } }] });
    await goTo("outra");
    await expect.poll(() => centerOff("focus-far"), { timeout: 5000 }).toBeLessThan(2);
    if (shots) await page.screenshot({ path: `${shots}/focus-other-page.png` });
  }, 60_000);

  it("atividade: clicar numa linha vai até a página dos nós e centraliza", async () => {
    const agent = await connectAgent(session.url, "historico", clients);
    const doc = await session.external.doc();
    const first = doc.rootIds[0] as string;
    await page.getByRole("button", { name: (doc.nodes[first] as { name: string }).name, exact: true }).click();
    await page.keyboard.press("Escape");
    await callTool(agent, "update_nodes", { updates: [{ id: "focus-far", props: { notes: "atividade" } }] });
    const row = page.getByRole("list", { name: "Atividade" }).getByRole("button").first();
    await expect.poll(() => row.getAttribute("aria-label")).toMatch(/historico/);
    await row.click();
    await expect.poll(() => centerOff("focus-far"), { timeout: 5000 }).toBeLessThan(2);
    if (shots) await page.screenshot({ path: `${shots}/activity-go.png` });
  }, 60_000);
});
