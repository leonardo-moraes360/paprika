import { readPersisted, writePersisted } from "@/lib/persist";

/**
 * How the overview → canvas passage is animated.
 * - `view`: View Transitions (the card becomes the canvas, the canvas grows out of the card).
 * - `simple`: no View Transitions; the brand pattern (plain CSS opacity) covers a slow load, then the route opens.
 * `auto` picks `view` with hardware graphics and `simple` without them (software GL, no WebGL): WebKitGTK under
 * software rendering crashes taking the view transition snapshots (desktop spike, F1).
 */
export type OpenTransitionMode = "view" | "simple";
export type OpenTransitionFlag = OpenTransitionMode | "auto";

const key = "open-transition";

export function parseOpenTransitionFlag(value: string | null): OpenTransitionFlag | null {
  return value === "auto" || value === "view" || value === "simple" ? value : null;
}

export function resolveOpenTransitionMode(flag: OpenTransitionFlag, hardwareGraphics: boolean): OpenTransitionMode {
  if (flag === "auto") return hardwareGraphics ? "view" : "simple";
  return flag;
}

type GraphicsProbe = {
  gpu: boolean;
  webgl: () => WebGLRenderingContext | null;
};

function browserProbe(): GraphicsProbe {
  const gpu = typeof navigator !== "undefined" && Boolean((navigator as { gpu?: unknown }).gpu);
  return {
    gpu,
    webgl: () => {
      if (typeof document === "undefined") return null;
      try {
        return document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
      } catch {
        return null;
      }
    },
  };
}

const softwareRenderer = /llvmpipe|softpipe|lavapipe|swiftshader|software|basic render/i;

function rendererName(gl: WebGLRenderingContext): string {
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const name: unknown = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return typeof name === "string" ? name : "";
}

/**
 * WebGPU, or a WebGL context that is neither flagged as a major performance caveat nor drawn by a known software
 * rasterizer (WebKitGTK hands out WebGL on llvmpipe without the caveat).
 */
export function hasHardwareGraphics(probe: GraphicsProbe = browserProbe()): boolean {
  if (probe.gpu) return true;
  const gl = probe.webgl();
  if (!gl) return false;
  const software = softwareRenderer.test(rendererName(gl));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !software;
}

/**
 * `?transition=auto|view|simple` wins and is kept, so a shell that opens the app once with it (the desktop app) keeps
 * it across navigations; then the saved flag; then `auto`. Never throws.
 */
export function readOpenTransitionFlag(search: string = typeof window === "undefined" ? "" : window.location.search): OpenTransitionFlag {
  try {
    const fromUrl = parseOpenTransitionFlag(new URLSearchParams(search).get("transition"));
    if (fromUrl) {
      writePersisted(key, fromUrl === "auto" ? null : fromUrl);
      return fromUrl;
    }
  } catch {
    // fall through to the saved flag
  }
  return parseOpenTransitionFlag(readPersisted(key)) ?? "auto";
}
