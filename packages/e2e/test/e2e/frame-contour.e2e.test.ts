import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { callTool, closeSeededCanvas, connectAgent, dismissToasts, openSeededCanvas, revealLayer, webDist, type CanvasSession } from "./seededCanvas.js";

type Probe = { type: string; contour?: string; contourPath?: { d: string; viewBox: number[] }; radius?: unknown };

const STAR = "M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z";
const TRI = "M0 40L20 0L40 40Z";

describe.skipIf(!existsSync(webDist))("E2E: seletor de contorno do frame (PAP-A-069, etapa 3)", { timeout: 60_000 }, () => {
  let session!: CanvasSession;
  let page: Page;
  let agent: Client;
  const clients: Client[] = [];

  const node = async (id: string): Promise<Probe | undefined> => {
    const r = (await agent.callTool({ name: "get_nodes", arguments: { ids: [id] } })) as { content: { text: string }[] };
    return (JSON.parse(r.content[0]!.text).nodes as Probe[])[0];
  };
  const history = async () => {
    const r = (await agent.callTool({ name: "get_history", arguments: {} })) as { content: { text: string }[] };
    return JSON.parse(r.content[0]!.text).entries as { actor: string; label: string }[];
  };
  const select = async (id: string) => {
    await revealLayer(page, id);
    await page.locator(`[data-layer-id="${id}"]`).click();
    await page.getByRole("group", { name: "Contorno", exact: true }).waitFor({ state: "visible" });
  };
  const contour = (name: string) => page.getByRole("group", { name: "Contorno", exact: true }).getByRole("radio", { name, exact: true });
  const radius = () => page.getByRole("textbox", { name: "Raio", exact: true });

  beforeAll(async () => {
    session = await openSeededCanvas("paprika-frame-contour-");
    page = session.page;
    agent = await connectAgent(session.url, "e2e-contour", clients);
    await callTool(agent, "create_nodes", {
      nodes: [
        { type: "frame", id: "badge", name: "Selo", x: 500, y: 520, width: 200, height: 100, radius: 12, fill: "#cc3322" },
        { type: "path", id: "star", name: "Estrela", x: 760, y: 520, width: 100, height: 100, d: STAR, fill: "#fbbf24" },
        { type: "path", id: "tri", name: "Triângulo", x: 900, y: 520, width: 80, height: 80, viewBox: [0, 0, 40, 40], d: TRI, fill: "#3ea75d", fillRule: "evenodd" },
      ],
    });
    await page.waitForSelector('[data-canvas-world] [data-paprika-id="tri"]');
  });

  afterAll(async () => {
    await closeSeededCanvas(session, clients);
  });

  it("Elipse esconde o raio (que fica guardado) e explica; é um passo do histórico", async () => {
    await select("badge");
    await expect.poll(() => contour("Retângulo").isChecked()).toBe(true);
    await expect.poll(() => radius().count()).toBe(1);
    const before = (await history()).length;
    await contour("Elipse").click();
    await expect.poll(async () => (await node("badge"))?.contour).toBe("ellipse");
    expect((await node("badge"))?.radius).toBe(12);
    await expect.poll(() => radius().count()).toBe(0);
    await expect.poll(() => page.getByText("Elipse ignora o raio: o oval ocupa a caixa inteira.").count()).toBe(1);
    const after = await history();
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({ actor: "user", label: "contorno" });
  });

  it("Path num frame sem contourPath fica alcançável mas não faz nada", async () => {
    const path = contour("Path");
    expect(await path.getAttribute("aria-disabled")).toBe("true");
    await path.click({ force: true });
    await page.waitForTimeout(200);
    expect((await node("badge"))?.contour).toBe("ellipse");
  });

  it("o menu das camadas converte um path em frame com contorno path", async () => {
    await dismissToasts(page);
    await revealLayer(page, "star");
    await page.locator('[data-layer-id="star"]').click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Ações da camada" });
    await expect.poll(() => menu.getByRole("menuitem", { name: "Converter em caminho" }).count()).toBe(0);
    await menu.getByRole("menuitem", { name: "Converter em frame" }).click();
    await expect.poll(async () => (await node("star"))?.type).toBe("frame");
    expect(await node("star")).toMatchObject({ contour: "path", contourPath: { d: STAR, viewBox: [0, 0, 100, 100] } });
    await page.getByRole("group", { name: "Contorno", exact: true }).waitFor({ state: "visible" });
    await expect.poll(() => contour("Path").isChecked()).toBe(true);
    await expect.poll(() => page.getByText("11 segmentos · nonzero").count()).toBe(1);
    await expect.poll(() => page.getByRole("radio", { name: "Cônico", exact: true }).isDisabled()).toBe(true);
  });

  it("Path → Retângulo → Path volta ao mesmo contorno, um passo cada", async () => {
    const before = (await history()).length;
    await contour("Retângulo").click();
    await expect.poll(async () => (await node("star"))?.contour).toBeUndefined();
    expect((await node("star"))?.contourPath?.d).toBe(STAR);
    await expect.poll(() => contour("Path").getAttribute("aria-disabled")).toBeNull();
    await contour("Path").click();
    await expect.poll(async () => (await node("star"))?.contour).toBe("path");
    expect((await node("star"))?.contourPath).toMatchObject({ d: STAR, viewBox: [0, 0, 100, 100] });
    expect((await history()).length).toBe(before + 2);
  });

  it("Esc cancela a escolha no canvas sem mudar a seleção", async () => {
    await page.getByRole("button", { name: "Trocar por path selecionado…" }).click();
    await expect.poll(() => page.getByText("Clique num path no canvas. Esc cancela.").count()).toBe(1);
    await expect.poll(() => page.getByTestId("viewport").getAttribute("data-picking")).toBe("");
    await page.keyboard.press("Escape");
    await expect.poll(() => page.getByTestId("viewport").getAttribute("data-picking")).toBeNull();
    await expect.poll(() => page.getByRole("button", { name: "Trocar por path selecionado…" }).count()).toBe(1);
    await expect.poll(() => contour("Path").isChecked()).toBe(true);
  });

  it("Trocar por path selecionado copia o path clicado num passo só e deixa o path onde estava", async () => {
    const before = (await history()).length;
    await page.getByRole("button", { name: "Trocar por path selecionado…" }).click();
    await page.locator('[data-canvas-world] [data-paprika-id="tri"]').click({ position: { x: 40, y: 60 } });
    await expect.poll(async () => (await node("star"))?.contourPath?.d).toBe(TRI);
    expect((await node("star"))?.contourPath).toMatchObject({ viewBox: [0, 0, 40, 40], fillRule: "evenodd" });
    expect(await node("tri")).toMatchObject({ type: "path", d: TRI });
    const after = await history();
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({ actor: "user", label: "trocar contorno" });
    await expect.poll(() => page.getByTestId("viewport").getAttribute("data-picking")).toBeNull();
    await expect.poll(() => page.getByText("4 segmentos · evenodd").count()).toBe(1);

    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await node("star"))?.contourPath?.d).toBe(STAR);
  });
});
