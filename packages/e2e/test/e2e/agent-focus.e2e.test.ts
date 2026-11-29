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

  it("seguir: a câmera acompanha cada alvo novo do agente e um pan encerra", async () => {
    const agent = await connectAgent(session.url, "seguido", clients);
    const doc = await session.external.doc();
    const second = doc.rootIds[1] as string;
    await callTool(agent, "create_nodes", {
      parentId: second,
      nodes: [
        { type: "frame", id: "follow-1", name: "Um", x: -2000, y: -1500, width: 120, height: 80, fill: "#3b82f6" },
        { type: "frame", id: "follow-2", name: "Dois", x: 2500, y: 1800, width: 120, height: 80, fill: "#22c55e" },
      ],
    });
    await callTool(agent, "update_nodes", { updates: [{ id: "follow-1", props: { notes: "1" } }] });
    const toggle = page.getByRole("banner").getByRole("button", { name: /agentes? ativos?/ });
    await toggle.click();
    const roster = page.getByRole("dialog", { name: /agentes? ativos?/ });
    const follow = roster.getByRole("button", { name: "Seguir seguido" });
    await follow.click();
    await expect.poll(() => follow.getAttribute("aria-pressed")).toBe("true");
    await expect.poll(() => centerOff("follow-1"), { timeout: 5000 }).toBeLessThan(2);
    if (shots) await page.screenshot({ path: `${shots}/follow-roster.png` });
    await page.keyboard.press("Escape");
    await expect.poll(() => page.getByTestId("follow-chip").count()).toBe(1);
    await expect.poll(() => page.getByTestId("follow-outline").count()).toBe(1);
    const selected = await page.locator("[data-selected]").count();
    await callTool(agent, "update_nodes", { updates: [{ id: "follow-2", props: { notes: "2" } }] });
    await expect.poll(() => centerOff("follow-2"), { timeout: 5000 }).toBeLessThan(2);
    await expect.poll(() => page.getByTestId("follow-chip").innerText()).toMatch(/Seguindo seguido/);
    expect(await page.locator("[data-selected]").count()).toBe(selected);
    if (shots) await page.screenshot({ path: `${shots}/follow-chip.png` });
    const vp = (await page.getByTestId("viewport").boundingBox())!;
    await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.getByTestId("follow-chip").count()).toBe(0);
    await expect.poll(() => page.getByText("Você parou de seguir seguido").count()).toBeGreaterThan(0);
    if (shots) await page.screenshot({ path: `${shots}/follow-stopped.png` });
    await callTool(agent, "update_nodes", { updates: [{ id: "follow-1", props: { notes: "3" } }] });
    await page.waitForTimeout(600);
    expect(await centerOff("follow-1")).toBeGreaterThan(50);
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
    await row.hover();
    await expect.poll(() => page.getByText("Ir até 1 nó de historico", { exact: true }).isVisible()).toBe(true);
    await page.waitForTimeout(250);
    if (shots) await page.screenshot({ path: `${shots}/activity-tooltip.png` });
    await row.click();
    await expect.poll(() => centerOff("focus-far"), { timeout: 5000 }).toBeLessThan(2);
    if (shots) await page.screenshot({ path: `${shots}/activity-go.png` });
  }, 60_000);
});
