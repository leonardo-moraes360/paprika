import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeImage } from "./images";

afterEach(() => vi.unstubAllGlobals());

/** Stubs fetch, createImageBitmap and OffscreenCanvas; returns the options each 2D context was asked with. */
function stubBrowser(width: number, height: number) {
  const contextOptions: unknown[] = [];
  const close = vi.fn();
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ blob: () => Promise.resolve(new Blob([new Uint8Array([1])], { type: "image/png" })) })));
  vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width, height, close })));
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext(kind: string, options?: unknown) {
        contextOptions.push(options);
        if (kind !== "2d") return null;
        return {
          drawImage: vi.fn(),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(7) }),
        };
      }
    },
  );
  return { contextOptions, close };
}

describe("decodeImage", () => {
  it("reads the pixels from a software 2D context (willReadFrequently), which Chrome on Vulkan does not zero", async () => {
    const { contextOptions, close } = stubBrowser(3, 2);
    const img = await decodeImage("data:image/png;base64,AA==");
    expect(contextOptions).toEqual([{ willReadFrequently: true }]);
    expect(img.width).toBe(3);
    expect(img.height).toBe(2);
    expect(img.data).toHaveLength(3 * 2 * 4);
    expect(img.data[0]).toBe(7);
    expect(close).toHaveBeenCalledOnce();
  });
});
