import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { spriteRaster, type Document } from "@paprika/core";
import {
  callTool,
  closeSeededCanvas,
  connectAgent,
  openSeededCanvas,
  webDist,
  type CanvasSession,
} from "./seededCanvas.js";

const POLL = { timeout: 15_000 };

describe.skipIf(!existsSync(webDist))(
  "E2E: editing a sprite's pixels (PAP-A-114)",
  { timeout: 120_000 },
  () => {
    let session!: CanvasSession;
    let page: Page;
    let agent: Client;
    const clients: Client[] = [];

    const row = async (y: number) => {
      const doc = (await session.external.doc()) as Document;
      const r = spriteRaster(doc, "hero", 0);
      return Array.from({ length: 4 }, (_, x) => {
        const i = (y * 4 + x) * 4;
        return r.data[i + 3] === 0
          ? "."
          : r.data[i] === 255
            ? "r"
            : r.data[i + 2] === 255
              ? "b"
              : "?";
      }).join("");
    };
    const cell = async (x: number, y: number) => {
      const box = (await page
        .locator('[data-canvas-world] [data-paprika-id="hero"]')
        .boundingBox())!;
      return {
        x: box.x + ((x + 0.5) * box.width) / 4,
        y: box.y + ((y + 0.5) * box.height) / 4,
      };
    };

    beforeAll(async () => {
      session = await openSeededCanvas("paprika-sprite-edit-");
      page = session.page;
      agent = await connectAgent(session.url, "e2e-sprite-edit", clients);
      const doc = await session.external.doc();
      const login = doc.nodes["login"] as {
        x: number;
        y: number;
        width: number;
        parentId: string | null;
      };
      await callTool(agent, "apply_ops", {
        ops: [
          {
            op: "create",
            parentId: login.parentId,
            node: {
              type: "sprite",
              id: "hero",
              name: "Hero",
              x: login.x + login.width + 40,
              y: login.y + 320,
              width: 128,
              height: 128,
              gridWidth: 4,
              gridHeight: 4,
              palette: [
                { color: "#00000000" },
                { color: "#ff0000" },
                { color: "#0000ff" },
              ],
              frames: [{ duration: 100 }, { duration: 100 }],
              children: [{ type: "sprite_layer", id: "hero-l", name: "Base" }],
            },
          },
        ],
      });
      await page.waitForSelector(
        '[data-canvas-world] [data-paprika-id="hero"]',
        { state: "attached" },
      );
    }, 60_000);

    afterAll(async () => {
      await closeSeededCanvas(session, clients);
    });

    it("a double click enters the mode; a drag paints one stroke, the eraser clears, Ctrl+Z takes the stroke back and Esc leaves", async () => {
      const hero = page.locator('[data-canvas-world] [data-paprika-id="hero"]');
      await hero.click();
      await hero.dblclick();
      await expect
        .poll(() => page.getByTestId("pixel-edit").isVisible(), POLL)
        .toBe(true);
      await expect
        .poll(
          () =>
            page
              .getByRole("toolbar", { name: "Modo de edição de pixels" })
              .isVisible(),
          POLL,
        )
        .toBe(true);
      await expect
        .poll(() => page.getByTestId("pixel-palette").isVisible(), POLL)
        .toBe(true);

      const a = await cell(0, 1);
      const b = await cell(3, 1);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, a.y, { steps: 4 });
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
      await expect.poll(() => row(1), POLL).toBe("rrrr");

      await page.getByRole("button", { name: "Cor 2" }).click();
      const c = await cell(2, 2);
      await page.mouse.click(c.x, c.y);
      await expect.poll(() => row(2), POLL).toBe("..b.");

      await page.keyboard.press("e");
      const d = await cell(1, 1);
      await page.mouse.click(d.x, d.y);
      await expect.poll(() => row(1), POLL).toBe("r.rr");

      await page.keyboard.press("Control+z");
      await expect.poll(() => row(1), POLL).toBe("rrrr");
      await page.screenshot({
        path: join(process.env.PAPRIKA_SHOTS ?? "/tmp", "sprite-edit-dom.png"),
      });

      await page.keyboard.press("Escape");
      await expect
        .poll(() => page.getByTestId("pixel-edit").count(), POLL)
        .toBe(0);
      expect(session.pageErrors).toEqual([]);
    });
  },
);
