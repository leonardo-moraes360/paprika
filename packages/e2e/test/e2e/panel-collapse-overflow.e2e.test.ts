import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { closeSeededCanvas, openSeededCanvas, webDist, type CanvasSession } from "./seededCanvas.js";

// Hiding a side panel puts its resize separator on the edge of the window. Its hit area (`after:-inset-x-[0.5px]`)
// then sticks out by half a pixel, which used to give the document a horizontal scrollbar and, with classic
// scrollbars, a vertical one too (the shell is `h-dvh`). The editor must never scroll the document.

describe.skipIf(!existsSync(webDist))("E2E: hiding a side panel never scrolls the document", { timeout: 60_000 }, () => {
  let session!: CanvasSession;
  let page: Page;

  const overflow = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      return { x: root.scrollWidth - root.clientWidth, y: root.scrollHeight - root.clientHeight };
    });
  const handle = (name: RegExp) => page.getByRole("button", { name });
  const toggle = async (name: RegExp, expanded: "true" | "false") => {
    await handle(name).click();
    await expect.poll(() => handle(name).getAttribute("aria-expanded")).toBe(expanded);
    await page.waitForTimeout(200);
  };

  beforeAll(async () => {
    session = await openSeededCanvas("paprika-panel-overflow-");
    page = session.page;
  }, 120_000);

  afterAll(async () => {
    await closeSeededCanvas(session, []);
  });

  it("keeps the document unscrolled with the properties panel hidden, alone and with the layers panel", async () => {
    expect(await overflow()).toEqual({ x: 0, y: 0 });
    await toggle(/painel de propriedades/, "false");
    expect(await overflow()).toEqual({ x: 0, y: 0 });
    await toggle(/painel de camadas/, "false");
    expect(await overflow()).toEqual({ x: 0, y: 0 });
    await toggle(/painel de camadas/, "true");
    await toggle(/painel de propriedades/, "true");
    expect(await overflow()).toEqual({ x: 0, y: 0 });
  });

  it("keeps the canvas as wide as the window once both panels are hidden", async () => {
    await toggle(/painel de propriedades/, "false");
    await toggle(/painel de camadas/, "false");
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    const box = (await page.getByTestId("viewport").boundingBox())!;
    expect(Math.abs(box.width - width)).toBeLessThan(3);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await toggle(/painel de camadas/, "true");
    await toggle(/painel de propriedades/, "true");
  });
});
