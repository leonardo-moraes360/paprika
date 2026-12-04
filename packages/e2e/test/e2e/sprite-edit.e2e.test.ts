import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { encodeCel, spriteRaster, type Document } from "@paprika/core";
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

    const row = async (y: number, frame = 0) => {
      const doc = (await session.external.doc()) as Document;
      const r = spriteRaster(doc, "hero", frame);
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

      await page.getByRole("button", { name: "Cor 2", exact: true }).click();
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

    it("asks before separating a linked cel, adds a palette color and warns once on a locked layer", async () => {
      await callTool(agent, "apply_ops", {
        ops: [{ op: "paint", id: "hero-l", frame: 1, cel: { link: 0 } }],
      });
      const hero = page.locator('[data-canvas-world] [data-paprika-id="hero"]');
      await hero.click();
      await hero.dblclick();
      await expect
        .poll(() => page.getByTestId("pixel-edit").isVisible(), POLL)
        .toBe(true);
      await page.keyboard.press("b");
      await page.keyboard.press(".");
      await page.getByRole("button", { name: "Cor 1", exact: true }).click();
      const a = await cell(0, 0);
      await page.mouse.click(a.x, a.y);
      const dialog = page.getByRole("alertdialog");
      await expect
        .poll(() => dialog.textContent(), POLL)
        .toContain("Este cel repete o frame 1");
      await dialog.waitFor({ state: "visible" });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: join(process.env.PAPRIKA_SHOTS ?? "/tmp", "sprite-unlink.png"),
      });
      await dialog.getByRole("button", { name: "Separar e pintar" }).click();
      await expect.poll(() => row(0, 1), POLL).toBe("r...");
      expect(await row(1, 1)).toBe("rrrr");
      expect(await row(0, 0)).toBe("....");
      const layer = async () =>
        ((await session.external.doc()) as Document).nodes["hero-l"] as {
          cels: Record<string, { link?: number }>;
        };
      expect((await layer()).cels["1"]?.link).toBeUndefined();

      await page.getByRole("button", { name: "Adicionar uma cor" }).click();
      const palette = async () =>
        (
          ((await session.external.doc()) as Document).nodes["hero"] as {
            palette: { color: string }[];
          }
        ).palette.map((e) => e.color);
      await expect
        .poll(palette, POLL)
        .toEqual(["#00000000", "#ff0000", "#0000ff", "#ff0000"]);
      await expect
        .poll(() => page.getByTestId("pixel-entry").textContent(), POLL)
        .toContain("#ff0000");

      await callTool(agent, "apply_ops", {
        ops: [
          { op: "update", id: "hero-l", props: { locked: true } },
          { op: "update", id: "hero", props: { name: "Hero travado" } },
        ],
      });
      await expect
        .poll(() => page.getByText("Hero travado · 4×4").count(), POLL)
        .toBe(1);
      const b = await cell(3, 3);
      await page.mouse.click(b.x, b.y);
      await page.mouse.click(b.x, b.y);
      const toast = page.getByText("Base está travada");
      await expect.poll(() => toast.count(), POLL).toBe(1);
      await page.waitForTimeout(400);
      await page.screenshot({
        path: join(process.env.PAPRIKA_SHOTS ?? "/tmp", "sprite-locked.png"),
      });
      expect(await row(3, 1)).toBe("....");
      await page.keyboard.press("Escape");
      expect(session.pageErrors).toEqual([]);
    });

    it("the timeline shows layers × frames, unlocks the layer, picks a cel and plays with Enter", async () => {
      const hero = page.locator('[data-canvas-world] [data-paprika-id="hero"]');
      await hero.click();
      await hero.dblclick();
      const timeline = page.getByTestId("pixel-timeline");
      await expect.poll(() => timeline.isVisible(), POLL).toBe(true);
      await expect
        .poll(
          () =>
            timeline
              .getByRole("button", { name: "Base, frame 2" })
              .isVisible(),
          POLL,
        )
        .toBe(true);
      await timeline.getByRole("button", { name: "Travar Base" }).click();
      const layer = async () =>
        ((await session.external.doc()) as Document).nodes["hero-l"] as {
          locked?: boolean;
        };
      await expect.poll(async () => (await layer()).locked, POLL).toBe(false);
      await timeline.getByRole("button", { name: "Base, frame 1" }).click();
      const output = timeline.locator("output");
      await expect.poll(() => output.textContent(), POLL).toBe("Frame 1 de 2");
      await page.waitForTimeout(300);
      await page.screenshot({
        path: join(process.env.PAPRIKA_SHOTS ?? "/tmp", "sprite-timeline.png"),
      });
      await page.keyboard.press("Enter");
      await expect.poll(() => output.textContent(), POLL).toBe("Frame 2 de 2");
      await expect.poll(() => output.textContent(), POLL).toBe("Frame 1 de 2");
      await page.keyboard.press("Enter");
      await expect
        .poll(
          () => timeline.getByRole("button", { name: "Tocar" }).count(),
          POLL,
        )
        .toBe(1);
      await page.keyboard.press("Escape");
      expect(session.pageErrors).toEqual([]);
    });

    it("rigs a sprite in the Rig tab, shows the skeleton overlay and pose marker, and bakes to cels (ADR 0022)", async () => {
      // Seed frame 2 with a single red pixel at (0, 0) so FK translation is unambiguous.
      await callTool(agent, "apply_ops", {
        ops: [
          {
            op: "paint",
            id: "hero-l",
            frame: 1,
            cel: {
              x: 0,
              y: 0,
              w: 1,
              h: 1,
              data: encodeCel(new Uint8Array([1]), 1),
            },
          },
        ],
      });
      await expect.poll(() => row(0, 1), POLL).toBe("r...");
      await expect.poll(() => row(1, 1), POLL).toBe("....");

      const hero = page.locator('[data-canvas-world] [data-paprika-id="hero"]');
      await hero.click();
      await hero.dblclick();
      await expect
        .poll(() => page.getByTestId("pixel-edit").isVisible(), POLL)
        .toBe(true);

      // Switch right panel from Palette to Rig and add a root bone.
      await page.getByRole("radio", { name: "Rig", exact: true }).click();
      await page.getByRole("button", { name: "Adicionar bone raiz" }).click();

      const rigOverlay = page.locator("[data-pixel-rig]");
      await expect.poll(() => rigOverlay.count(), POLL).toBe(1);
      await expect.poll(() => page.locator("[data-pixel-bone]").count(), POLL).toBe(1);

      // Toggle skeleton overlay visibility from the floating bar.
      const skeletonToggle = page.getByRole("checkbox", { name: "Esqueleto" });
      await skeletonToggle.click();
      await expect.poll(() => rigOverlay.count(), POLL).toBe(0);
      await skeletonToggle.click();
      await expect.poll(() => rigOverlay.count(), POLL).toBe(1);

      // Bind layer "Base" to the newly created Root bone.
      await page.getByRole("combobox", { name: "Bone de Base" }).click();
      await page
        .getByRole("listbox")
        .last()
        .getByRole("option", { name: "Root" })
        .click();
      const layerBone = async () =>
        ((await session.external.doc()) as Document).nodes["hero-l"] as {
          boneId?: string;
        };
      await expect
        .poll(async () => (await layerBone()).boneId, POLL)
        .toBeTruthy();

      // Move to frame 2 and pose ΔX = 1, ΔY = 1.
      const timeline = page.getByTestId("pixel-timeline");
      await timeline.getByRole("button", { name: "Base, frame 2" }).click();
      const poseDx = page.getByRole("textbox", { name: "Pose ΔX" });
      await poseDx.fill("1");
      await poseDx.press("Enter");
      const poseDy = page.getByRole("textbox", { name: "Pose ΔY" });
      await poseDy.fill("1");
      await poseDy.press("Enter");

      // Timeline shows the pose diamond on frame 2 and live FK raster shifts (0,0) -> (1,1).
      await expect
        .poll(() => timeline.locator('[data-pixel-posed="1"]').count(), POLL)
        .toBe(1);
      await expect.poll(() => row(0, 1), POLL).toBe("....");
      await expect.poll(() => row(1, 1), POLL).toBe(".r..");

      // Bake all: clears the rig and layer bindings while preserving the posed pixels.
      await page.getByRole("button", { name: "Bake geral" }).click();
      const spriteRig = async () =>
        ((await session.external.doc()) as Document).nodes["hero"] as {
          rig?: unknown;
        };
      await expect
        .poll(async () => (await spriteRig()).rig, POLL)
        .toBeUndefined();
      await expect
        .poll(async () => (await layerBone()).boneId, POLL)
        .toBeUndefined();
      await expect.poll(() => rigOverlay.count(), POLL).toBe(0);
      expect(await row(0, 1)).toBe("....");
      expect(await row(1, 1)).toBe(".r..");

      await page.keyboard.press("Escape");
      await expect
        .poll(() => page.getByTestId("pixel-edit").count(), POLL)
        .toBe(0);
      expect(session.pageErrors).toEqual([]);
    });
  },
);
