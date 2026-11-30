import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  callTool,
  closeSeededCanvas,
  connectAgent,
  openSeededCanvas,
  webDist,
  type CanvasSession,
} from "./seededCanvas.js";

type Box = { x: number; y: number; width: number; height: number };

describe.skipIf(!existsSync(webDist))(
  "E2E: get_bounds follows the CSS grid the canvas paints",
  () => {
    let session!: CanvasSession;
    let page: Page;
    let agent: Client;
    const clients: Client[] = [];

    beforeAll(async () => {
      session = await openSeededCanvas("paprika-grid-");
      page = session.page;
      agent = await connectAgent(session.url, "e2e-grid", clients);
    }, 60_000);

    afterAll(async () => {
      await closeSeededCanvas(session, clients);
    });

    const rect = (
      id: string,
      width: number | string,
      height: number | string,
      extra: Record<string, unknown> = {},
    ) => ({ type: "rect", id, width, height, fill: "#c43d27", ...extra });

    const boundsOf = async (ids: string[]) => {
      const res = await callTool(agent, "get_bounds", { ids });
      return (
        JSON.parse(res.content.map((c) => c.text ?? "").join("")) as {
          boxes: Record<string, Box>;
        }
      ).boxes;
    };

    const domBoxes = (ids: string[], rootId: string) =>
      page.evaluate(
        ([list, root]) => {
          const rect = (id: string) =>
            document
              .querySelector(`[data-paprika-id="${id}"]`)!
              .getBoundingClientRect();
          const r0 = rect(root!);
          const zoom =
            r0.width /
            (
              document.querySelector(
                `[data-paprika-id="${root}"]`,
              ) as HTMLElement
            ).offsetWidth;
          const out: Record<
            string,
            { x: number; y: number; width: number; height: number }
          > = {};
          for (const id of list as string[]) {
            const r = rect(id);
            out[id] = {
              x: (r.left - r0.left) / zoom,
              y: (r.top - r0.top) / zoom,
              width: r.width / zoom,
              height: r.height / zoom,
            };
          }
          return out;
        },
        [ids, rootId] as const,
      );

    const expectSame = async (ids: string[], rootId: string) => {
      const want = await boundsOf(ids);
      const root = want[rootId]!;
      await expect
        .poll(() =>
          page.locator(`[data-paprika-id="${ids[ids.length - 1]}"]`).count(),
        )
        .toBe(1);
      const dom = await domBoxes(ids, rootId);
      for (const id of ids) {
        const b = want[id]!;
        expect(dom[id]!.x, `${id} x`).toBeCloseTo(b.x - root.x, 0);
        expect(dom[id]!.y, `${id} y`).toBeCloseTo(b.y - root.y, 0);
        expect(dom[id]!.width, `${id} width`).toBeCloseTo(b.width, 0);
        expect(dom[id]!.height, `${id} height`).toBeCloseTo(b.height, 0);
      }
    };

    it("a bento board with spans, fixed, fr and hug tracks", async () => {
      await callTool(agent, "create_nodes", {
        place: "none",
        nodes: [
          {
            type: "frame",
            id: "bento",
            x: 40,
            y: 40,
            width: 600,
            height: "hug",
            fill: "#eeeeee",
            layout: {
              mode: "grid",
              columns: ["1fr", "1fr", "1fr"],
              gap: 12,
              padding: 16,
            },
            children: [
              rect("bn1", "fill", 200, {
                gridColumn: { span: 2 },
                gridRow: { span: 2 },
              }),
              rect("bn2", "fill", 90),
              rect("bn3", "fill", 98),
              rect("bn4", "fill", 120),
              rect("bn5", "fill", "fill", { gridColumn: { span: 2 } }),
            ],
          },
          {
            type: "frame",
            id: "tracks",
            x: 700,
            y: 40,
            width: "hug",
            height: "hug",
            fill: "#eeeeee",
            layout: {
              mode: "grid",
              columns: [120, "hug", "1fr"],
              columnGap: 8,
              rowGap: 14,
              padding: [4, 8, 4, 8],
              align: "center",
            },
            children: [
              rect("tk1", "fill", 30),
              rect("tk2", 70, 20),
              rect("tk3", 40, 50),
              rect("tk4", 240, 16, { gridColumn: { start: 2, span: 2 } }),
              rect("tk5", "fill", "fill"),
            ],
          },
        ],
      });
      await expectSame(["bento", "bn1", "bn2", "bn3", "bn4", "bn5"], "bento");
      await expectSame(["tracks", "tk1", "tk2", "tk3", "tk4", "tk5"], "tracks");
    });

    it("auto-placement, alignment in the cell and a grid inside a row", async () => {
      await callTool(agent, "create_nodes", {
        place: "none",
        nodes: [
          {
            type: "frame",
            id: "placed",
            x: 40,
            y: 500,
            width: 600,
            height: "hug",
            layout: {
              mode: "grid",
              columns: ["1fr", "1fr", "1fr", "1fr"],
              gap: 6,
            },
            children: [
              rect("pl1", "fill", 40, { gridColumn: { start: 3 } }),
              rect("pl2", "fill", 40),
              rect("pl3", "fill", 40, { gridRow: { start: 2 } }),
              rect("pl4", "fill", 40, {
                gridColumn: { start: 2, span: 2 },
                gridRow: { start: 3 },
              }),
              rect("pl5", "fill", 40, { gridColumn: { span: 3 } }),
              rect("pl6", "fill", 40),
              rect("pl7", "fill", 40, { gridColumn: { start: 1 } }),
            ],
          },
          {
            type: "frame",
            id: "aligned",
            x: 700,
            y: 500,
            width: 400,
            height: 300,
            layout: {
              mode: "grid",
              columns: [100, 100],
              rows: [80, 80],
              gap: 10,
              align: "end",
              justify: "center",
            },
            children: [
              rect("al1", 40, 30),
              rect("al2", "fill", 20),
              rect("al3", 60, "fill"),
              rect("al4", 120, 100),
            ],
          },
          {
            type: "frame",
            id: "inrow",
            x: 40,
            y: 900,
            width: 500,
            height: "hug",
            layout: { mode: "row", gap: 10, align: "stretch" },
            children: [
              rect("ir0", 100, 60),
              {
                type: "frame",
                id: "ir1",
                width: "fill",
                height: "hug",
                layout: {
                  mode: "grid",
                  columns: ["1fr", 50],
                  rows: ["hug", "1fr"],
                  gap: 8,
                },
                children: [
                  rect("ir1a", "fill", 30),
                  rect("ir1b", "fill", 50),
                  rect("ir1c", "fill", 20, { gridColumn: { span: 2 } }),
                ],
              },
            ],
          },
        ],
      });
      await expectSame(
        ["placed", "pl1", "pl2", "pl3", "pl4", "pl5", "pl6", "pl7"],
        "placed",
      );
      await expectSame(["aligned", "al1", "al2", "al3", "al4"], "aligned");
      await expectSame(
        ["inrow", "ir0", "ir1", "ir1a", "ir1b", "ir1c"],
        "inrow",
      );
    });
  },
);
