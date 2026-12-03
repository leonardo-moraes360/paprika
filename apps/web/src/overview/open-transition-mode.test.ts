import { afterEach, describe, expect, it, vi } from "vitest";
import { hasHardwareGraphics, parseOpenTransitionFlag, readOpenTransitionFlag, resolveOpenTransitionMode } from "./open-transition-mode";

describe("open transition mode", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("parses only the three flags", () => {
    expect(parseOpenTransitionFlag("auto")).toBe("auto");
    expect(parseOpenTransitionFlag("view")).toBe("view");
    expect(parseOpenTransitionFlag("simple")).toBe("simple");
    expect(parseOpenTransitionFlag("gpu")).toBeNull();
    expect(parseOpenTransitionFlag(null)).toBeNull();
  });

  it("auto uses view transitions only with hardware graphics; a forced flag wins", () => {
    expect(resolveOpenTransitionMode("auto", true)).toBe("view");
    expect(resolveOpenTransitionMode("auto", false)).toBe("simple");
    expect(resolveOpenTransitionMode("view", false)).toBe("view");
    expect(resolveOpenTransitionMode("simple", true)).toBe("simple");
  });

  it("counts WebGPU, or a WebGL context drawn by a GPU, as hardware graphics", () => {
    const loseContext = vi.fn();
    const gl = (renderer: string, debug = true) =>
      ({
        RENDERER: 0x1f01,
        getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext } : debug && name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
        getParameter: (key: number) => (key === (debug ? 0x9246 : 0x1f01) ? renderer : null),
      }) as unknown as WebGLRenderingContext;
    expect(hasHardwareGraphics({ gpu: true, webgl: () => null })).toBe(true);
    expect(hasHardwareGraphics({ gpu: false, webgl: () => gl("ANGLE (NVIDIA GeForce RTX 3060)") })).toBe(true);
    expect(hasHardwareGraphics({ gpu: false, webgl: () => gl("Mesa Intel(R) UHD Graphics 620", false) })).toBe(true);
    expect(loseContext).toHaveBeenCalledTimes(2);
    expect(hasHardwareGraphics({ gpu: false, webgl: () => gl("llvmpipe (LLVM 19.1.1, 256 bits)") })).toBe(false);
    expect(hasHardwareGraphics({ gpu: false, webgl: () => gl("Google SwiftShader", false) })).toBe(false);
    expect(hasHardwareGraphics({ gpu: false, webgl: () => null })).toBe(false);
  });

  it("reads ?transition=, keeps it for later navigations, and falls back to auto", () => {
    expect(readOpenTransitionFlag("")).toBe("auto");
    expect(readOpenTransitionFlag("?transition=simple")).toBe("simple");
    expect(readOpenTransitionFlag("")).toBe("simple");
    expect(readOpenTransitionFlag("?transition=bogus")).toBe("simple");
    expect(readOpenTransitionFlag("?transition=auto")).toBe("auto");
    expect(readOpenTransitionFlag("")).toBe("auto");
  });
});
