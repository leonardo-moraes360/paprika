import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { closeSeededCanvas, openSeededCanvas, webDist, type CanvasSession } from "./seededCanvas.js";

const TITLE = "Posição e tamanho";
const section = (page: Page) => page.locator('[data-slot="collapsible"]').filter({ has: page.getByRole("heading", { name: TITLE, level: 3 }) });

type Sample = { t: number; sectionH: number; siblingY: number; bodyH: number };

function trace(samples: Sample[], i: number): string {
  const s = samples[i]!;
  return `#${i} section=${s.sectionH.toFixed(1)} siblingY=${s.siblingY.toFixed(1)} body=${s.bodyH.toFixed(1)}`;
}

function assertNoBackwardJump(samples: Sample[], direction: "close" | "open", slides = true) {
  expect(samples.length).toBeGreaterThan(2);
  const first = samples[0]!;
  const last = samples[samples.length - 1]!;
  const cap = direction === "open" ? last : first;
  const travel = Math.abs(last.siblingY - first.siblingY);
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1]!;
    const cur = samples[i]!;
    const dH = cur.sectionH - prev.sectionH;
    if (direction === "close") expect(dH, trace(samples, i)).toBeLessThanOrEqual(0.75);
    else expect(dH, trace(samples, i)).toBeGreaterThanOrEqual(-0.75);
    if (slides && travel > 8) expect(Math.abs(cur.siblingY - prev.siblingY), trace(samples, i)).toBeLessThanOrEqual(travel * 0.75 + 0.75);
    expect(cur.sectionH, trace(samples, i)).toBeLessThanOrEqual(cap.sectionH + 0.75);
    expect(cur.bodyH, trace(samples, i)).toBeLessThanOrEqual(cap.bodyH + 0.75);
  }
  if (direction === "close") expect(last.sectionH).toBeLessThan(first.sectionH - 8);
  else expect(last.sectionH).toBeGreaterThan(first.sectionH + 8);
}

async function arm(page: Page) {
  await page.evaluate((title) => {
    const heading = [...document.querySelectorAll("h3")].find((h) => h.textContent?.trim() === title);
    const section = heading?.closest("[data-slot='collapsible']");
    const slot = heading?.closest("[data-section-slot]");
    const parent = slot?.parentElement;
    const slots = parent ? [...parent.querySelectorAll(":scope > [data-section-slot]")] : [];
    const next = slot ? slots[slots.indexOf(slot) + 1] : undefined;
    if (!section || !parent || !next) throw new Error("missing section");
    const samples: Sample[] = [];
    let stop = false;
    const take = () => {
      const box = section.getBoundingClientRect();
      const sib = next.getBoundingClientRect();
      const body = section.querySelector("[data-slot='collapsible-panel']");
      const bodyBox = body ? body.getBoundingClientRect() : null;
      samples.push({
        t: performance.now(),
        sectionH: box.height,
        siblingY: sib.top,
        bodyH: bodyBox ? bodyBox.height : 0,
      });
      if (!stop) requestAnimationFrame(take);
    };
    requestAnimationFrame(take);
    (window as unknown as { __collapse: { samples: Sample[]; stop: () => Sample[] } }).__collapse = {
      samples,
      stop: () => {
        stop = true;
        return samples;
      },
    };
  }, TITLE);
}

async function stop(page: Page): Promise<Sample[]> {
  return page.evaluate(() => (window as unknown as { __collapse: { stop: () => Sample[] } }).__collapse.stop());
}

async function toggle(page: Page, direction: "close" | "open") {
  const root = section(page);
  await root.scrollIntoViewIfNeeded();
  const trigger = root.getByRole("button").first();
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe(direction === "close" ? "true" : "false");
  await arm(page);
  await trigger.click();
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe(direction === "close" ? "false" : "true");
  await page.waitForTimeout(450);
  return stop(page);
}

async function selectLogin(page: Page) {
  await page.locator('[data-layer-id="login"]').click({ position: { x: 70, y: 14 } });
  await section(page).waitFor();
}

describe.skipIf(!existsSync(webDist))("E2E: colapso das seções do inspector", () => {
  let session: CanvasSession | undefined;
  let page: Page;

  beforeAll(async () => {
    session = await openSeededCanvas("paprika-collapse-");
    page = session.page;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await selectLogin(page);
  }, 60_000);

  afterAll(async () => {
    await closeSeededCanvas(session, []);
  });

  it("fechar e abrir desliza sem voltar e sem passar da altura final", async () => {
    const closing = await toggle(page, "close");
    const closeHeights = new Set(closing.map((s) => Math.round(s.sectionH)));
    expect(closeHeights.size, [...closeHeights].join(",")).toBeGreaterThanOrEqual(3);
    assertNoBackwardJump(closing, "close");

    const opening = await toggle(page, "open");
    const openHeights = new Set(opening.map((s) => Math.round(s.sectionH)));
    expect(openHeights.size).toBeGreaterThanOrEqual(3);
    assertNoBackwardJump(opening, "open");
  }, 20_000);

  it("movimento reduzido fecha sem animação e sem salto", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => localStorage.removeItem("paprika.properties.sections"));
    await page.reload();
    await page.waitForSelector('[data-paprika-id="login"]');
    await selectLogin(page);

    const closing = await toggle(page, "close");
    assertNoBackwardJump(closing, "close", false);
    const first = closing[0]!;
    const last = closing[closing.length - 1]!;
    const moved = closing.filter((s) => s.sectionH < first.sectionH - 1 && s.sectionH > last.sectionH + 1);
    expect(moved.length).toBeLessThanOrEqual(1);
    const left = Math.max(0, closing.findIndex((s) => Math.abs(s.sectionH - first.sectionH) > 1));
    const arrived = closing.findIndex((s, i) => i >= left && Math.abs(s.sectionH - last.sectionH) <= 1);
    expect(arrived).toBeGreaterThanOrEqual(0);
    expect(closing[arrived]!.t - closing[left]!.t).toBeLessThan(80);
  }, 20_000);
});
