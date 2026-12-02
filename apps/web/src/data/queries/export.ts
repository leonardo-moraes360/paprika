import { ApiError, isGatewayStatus, noServer } from "../api";

/**
 * Image export never changes the workspace the server has open (that one is shared with every other editor and with
 * the MCP agents). SVG is made in the client (`exportSVG` of `@paprika/core`, see `adapters/export.ts`). PNG, JPEG,
 * WebP, AVIF and PDF are asked of `/api/image`, which reads the workspace by its id, so any workspace can be exported
 * whichever one is open.
 */
export async function fetchImage(workspaceId: string, rootId: string | null, format: string, scale: number, signal?: AbortSignal, frame = 0): Promise<Blob> {
  const query = new URLSearchParams({ workspaceId, format, scale: String(scale) });
  if (rootId) query.set("root", rootId);
  if (frame > 0) query.set("frame", String(frame));
  const path = "/api/image";
  let response: Response;
  try {
    response = await fetch(`${path}?${query.toString()}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("network", noServer(), 0, path);
  }
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !(type.startsWith("image/") || type.startsWith("application/pdf"))) {
    if (isGatewayStatus(response.status)) throw new ApiError("network", noServer(), response.status, path);
    let message = response.statusText || `HTTP ${response.status}`;
    if (type.includes("json")) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (typeof body?.error === "string" && body.error) message = body.error;
    }
    throw new ApiError("http", message, response.status, path);
  }
  return response.blob();
}
