import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { ElementHandle, Page } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { callTool, closeSeededCanvas, connectAgent, dismissToasts, openSeededCanvas, revealLayer, webDist, type CanvasSession } from "./seededCanvas.js";

// PAP-A-108: the properties panel shows the document at most every 100 ms (`PANEL_REFRESH_MS`; these tests widen it to
// `PANEL_WINDOW_MS`, so a busy runner still lands the agent write inside it). An agent write that lands in that window
// must survive a person's click on what the panel still shows: the panel sends only what the person changed, merged
// into the live node, and when both changed the same field it keeps the newer one and offers the person's in a toast.

type Bag = Record<string, unknown>;
type Action = { kind: "click" } | { kind: "commit"; value: string };
/** What the panel shows once it caught up with the agent: `read` of the element `at` equals `shows`. */
type Shown = { at: () => Promise<ElementHandle<HTMLElement>>; read: "value" | "text" | "checked"; shows: string };

const STALE_TOAST = "Um agente mudou isto agora há pouco";
const APPLY_ANYWAY = "Aplicar o meu mesmo assim";
/** The panel's interval in these tests: a round trip through the test process on a busy runner can outlast 100 ms. */
const PANEL_WINDOW_MS = 1000;
/** Longer than the panel's interval, so the first agent write of a race is shown at once. */
const PANEL_IDLE_MS = PANEL_WINDOW_MS + 100;

describe.skipIf(!existsSync(webDist))("E2E: o painel nunca grava por cima de uma escrita mais nova de agente (PAP-A-108)", { timeout: 60_000 }, () => {
  let session!: CanvasSession;
  let page: Page;
  let agent: Client;
  const clients: Client[] = [];
  let mark = 0;

  const node = async (id: string): Promise<Bag> => {
    const r = (await agent.callTool({ name: "get_nodes", arguments: { ids: [id] } })) as { content: { text: string }[] };
    return JSON.parse(r.content[0]!.text).nodes[0] as Bag;
  };
  const update = (id: string, props: Bag) => callTool(agent, "update_nodes", { updates: [{ id, props }] });
  const staleToast = () => page.locator('[data-slot="toast"]').filter({ hasText: STALE_TOAST });
  const nameField = () => page.getByRole("textbox", { name: "Nome", exact: true });

  const select = async (id: string) => {
    await revealLayer(page, id);
    await page.locator(`[data-layer-id="${id}"]`).click();
    const { name } = await node(id);
    await expect.poll(() => nameField().inputValue()).toBe(name);
  };

  /**
   * Makes the panel stale and acts on it inside that window. Everything else that talks to the page (finding the control,
   * opening a combobox, arming the observer) happens first, while the panel is idle; then two agent writes go out: the
   * name, which the panel shows at once and which starts its interval, and, as soon as the page shows it, `props` plus a
   * unique opacity the canvas paints without waiting. Waiting for the name keeps the two writes in different frames (one
   * batch would be shown at once); nothing else runs between them, so the second reaches the page inside the interval
   * even on a slow runner. The moment the canvas paints that opacity, the page runs `action` on `control` in
   * the same task, before the panel's timer can fire, and reports whether the panel still showed the old value then.
   * Runs again with a fresh write when the canvas painted too late to be inside the window.
   */
  const raceAgent = async (
    id: string,
    props: Bag,
    control: () => Promise<ElementHandle<HTMLElement>>,
    action: Action,
    caughtUp: Shown,
    reset: () => Promise<void>,
  ) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await reset();
      await select(id);
      const name = `w-${++mark}`;
      const opacity = Number((0.9 + (mark % 9) / 100).toFixed(2));
      const nameInput = (await nameField().elementHandle()) as ElementHandle<HTMLInputElement>;
      const el = await control();
      const shownEl = await caughtUp.at();
      const { read, shows } = caughtUp;
      await el.evaluate(
        (target, { nodeId, opacity, action, shownEl, read, shows }) => {
          (window as unknown as { __staleRace?: Promise<boolean> }).__staleRace = new Promise<boolean>((resolve, reject) => {
            const stale = () => {
              const el = shownEl;
              const checked = el.querySelector('[aria-checked="true"], [data-state="on"], [aria-pressed="true"]');
              const shown = read === "value" ? (el as HTMLInputElement).value : read === "text" ? (el.textContent ?? "").trim() : (checked?.getAttribute("aria-label") ?? checked?.textContent?.trim() ?? "");
              return shown !== shows;
            };
            const painted = () => {
              const box = document.querySelector<HTMLElement>(`[data-canvas-world] [data-paprika-id="${nodeId}"]`);
              return !!box && Math.abs(Number(getComputedStyle(box).opacity) - opacity) < 0.001;
            };
            const run = () => {
              if (!target.isConnected) return reject(new Error("the control left the page before the agent write was painted"));
              const wasStale = stale();
              if (action.kind === "click") target.click();
              else {
                const input = target as HTMLInputElement;
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, action.value);
                input.dispatchEvent(new Event("input", { bubbles: true }));
                input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
              }
              resolve(wasStale);
            };
            const world = document.querySelector("[data-canvas-world]");
            if (!world) return reject(new Error("no canvas world"));
            const observer = new MutationObserver(() => {
              if (!painted()) return;
              observer.disconnect();
              run();
            });
            observer.observe(world, { attributes: true, subtree: true, childList: true, characterData: true });
            setTimeout(() => {
              observer.disconnect();
              reject(new Error("the canvas never painted the agent write"));
            }, 10_000);
          });
        },
        { nodeId: id, opacity, action, shownEl, read, shows },
      );
      await page.waitForTimeout(PANEL_IDLE_MS);
      await update(id, { name });
      await page.waitForFunction(([input, n]) => input.value === n, [nameInput, name] as const, { polling: "raf", timeout: 5000 }).catch(async (error) => {
        throw new Error(`name never shown: ${await nameField().inputValue().catch(() => "?")} (${error})`);
      });
      await update(id, { ...props, opacity });
      if (await page.evaluate(() => (window as unknown as { __staleRace: Promise<boolean> }).__staleRace)) return;
    }
    throw new Error("the agent write never landed inside the panel's interval in 5 tries");
  };

  beforeAll(async () => {
    session = await openSeededCanvas("paprika-stale-panel-");
    page = session.page;
    await page.addInitScript((ms) => void ((window as unknown as { __paprikaPanelRefreshMs: number }).__paprikaPanelRefreshMs = ms), PANEL_WINDOW_MS);
    await page.reload();
    await page.waitForSelector('[data-testid="viewport"] [data-paprika-id="login"]');
    agent = await connectAgent(session.url, "e2e-stale", clients);
    await callTool(agent, "create_nodes", {
      nodes: [
        {
          type: "frame",
          id: "st-row",
          name: "Linha",
          x: 500,
          y: 520,
          width: 240,
          height: 120,
          fill: "#2563eb",
          layout: { mode: "row", justify: "start", align: "start", gap: 4, padding: 8 },
          children: [{ type: "rect", id: "st-row-a", name: "Item", width: 40, height: 40, fill: "#fbbf24" }],
        },
        { type: "rect", id: "st-border", name: "Borda", x: 800, y: 520, width: 160, height: 100, fill: "#7c3aed", stroke: { color: "#1e1b4b", width: 1, style: "solid" } },
        { type: "rect", id: "st-corners", name: "Cantos", x: 1000, y: 520, width: 160, height: 100, fill: "#0f766e", radius: [4, 4, 4, 4] },
        { type: "shape", id: "st-shape", name: "Forma", text: "Passo", x: 500, y: 700, width: 160, height: 90, shape: "rect" },
        { type: "shape", id: "st-pick", name: "Escolha", text: "Escolha", x: 700, y: 700, width: 160, height: 90, shape: "rect" },
      ],
    });
    await page.waitForSelector('[data-canvas-world] [data-paprika-id="st-pick"]');
  }, 60_000);

  afterAll(async () => {
    await closeSeededCanvas(session, clients);
  });

  it("alinhamento: Direita no painel atrasado mantém o alinhamento vertical que o agente acabou de mudar", async () => {
    await select("st-row");
    await raceAgent(
      "st-row",
      { layout: { mode: "row", justify: "start", align: "end", gap: 4, padding: 8 } },
      async () => (await page.getByRole("radiogroup", { name: "Horizontal", exact: true }).getByRole("radio", { name: "Direita" }).elementHandle()) as ElementHandle<HTMLElement>,
      { kind: "click" },
      { at: async () => (await page.getByRole("radiogroup", { name: "Vertical", exact: true }).elementHandle()) as ElementHandle<HTMLElement>, read: "checked", shows: "Base" },
      () => update("st-row", { layout: { mode: "row", justify: "start", align: "start", gap: 4, padding: 8 } }).then(() => undefined),
    );
    await expect.poll(async () => (await node("st-row")).layout).toMatchObject({ justify: "end", align: "end" });
    expect(await staleToast().count()).toBe(0);
  });

  it("layout auto: o gap digitado no painel atrasado não desfaz o padding do agente", async () => {
    await select("st-row");
    await raceAgent(
      "st-row",
      { layout: { mode: "row", justify: "start", align: "start", gap: 4, padding: 24 } },
      async () => (await page.getByRole("textbox", { name: "Gap", exact: true }).elementHandle()) as ElementHandle<HTMLElement>,
      { kind: "commit", value: "12" },
      { at: async () => (await page.getByRole("textbox", { name: "Padding", exact: true }).elementHandle()) as ElementHandle<HTMLElement>, read: "value", shows: "24" },
      () => update("st-row", { layout: { mode: "row", justify: "start", align: "start", gap: 4, padding: 8 } }).then(() => undefined),
    );
    await expect.poll(async () => (await node("st-row")).layout).toMatchObject({ gap: 12, padding: 24 });
  });

  it("traço: o estilo escolhido no painel atrasado mantém a largura do agente", async () => {
    await select("st-border");
    await raceAgent(
      "st-border",
      { stroke: { color: "#1e1b4b", width: 4, style: "solid" } },
      async () => {
        await page.getByRole("combobox", { name: "Estilo da borda" }).click();
        return (await page.getByRole("option", { name: "tracejado" }).elementHandle()) as ElementHandle<HTMLElement>;
      },
      { kind: "click" },
      { at: async () => (await page.getByRole("textbox", { name: "Espessura da borda" }).elementHandle()) as ElementHandle<HTMLElement>, read: "value", shows: "4" },
      async () => {
        await update("st-border", { stroke: { color: "#1e1b4b", width: 1, style: "solid" } });
      },
    );
    await expect.poll(async () => (await node("st-border")).stroke).toMatchObject({ width: 4, style: "dashed" });
  });

  it("raio: o canto editado no painel atrasado mantém o canto que o agente mudou", async () => {
    await select("st-corners");
    await raceAgent(
      "st-corners",
      { radius: [4, 4, 16, 4] },
      async () => (await page.getByRole("textbox", { name: "Raio do canto superior esquerdo" }).elementHandle()) as ElementHandle<HTMLElement>,
      { kind: "commit", value: "8" },
      { at: async () => (await page.getByRole("textbox", { name: "Raio do canto inferior direito" }).elementHandle()) as ElementHandle<HTMLElement>, read: "value", shows: "16" },
      () => update("st-corners", { radius: [4, 4, 4, 4] }).then(() => undefined),
    );
    await expect.poll(async () => (await node("st-corners")).radius).toEqual([8, 4, 16, 4]);
  });

  it("tipo de forma: o mesmo campo mudado pelos dois mantém o do agente, avisa e aplica o da pessoa no toast", async () => {
    await select("st-shape");
    await raceAgent(
      "st-shape",
      { shape: "diamond" },
      async () => {
        await page.getByRole("combobox", { name: "Tipo de forma" }).click();
        return (await page.getByRole("option", { name: "triângulo" }).elementHandle()) as ElementHandle<HTMLElement>;
      },
      { kind: "click" },
      { at: async () => (await page.getByRole("combobox", { name: "Tipo de forma" }).elementHandle()) as ElementHandle<HTMLElement>, read: "text", shows: "losango (decisão)" },
      async () => {
        await dismissToasts(page);
        await update("st-shape", { shape: "rect" });
      },
    );
    await staleToast().waitFor({ state: "visible" });
    expect((await node("st-shape")).shape).toBe("diamond");
    await page.getByRole("button", { name: APPLY_ANYWAY }).click();
    await expect.poll(async () => (await node("st-shape")).shape).toBe("triangle");
    await dismissToasts(page);
  });

  it("seletor de forma com cliques de verdade: o painel mostra a escrita do agente antes de abrir e a escolha vale", async () => {
    await dismissToasts(page);
    await expect.poll(() => staleToast().count()).toBe(0);
    await select("st-pick");
    await update("st-pick", { name: "Escolha 2" });
    await expect.poll(() => nameField().inputValue()).toBe("Escolha 2");
    await update("st-pick", { shape: "diamond" });
    await page.getByRole("combobox", { name: "Tipo de forma" }).click();
    await page.getByRole("option", { name: "triângulo" }).click();
    await expect.poll(async () => (await node("st-pick")).shape).toBe("triangle");
    expect(await staleToast().count()).toBe(0);
  });
});
