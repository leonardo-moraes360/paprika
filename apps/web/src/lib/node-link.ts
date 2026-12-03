export type LinkSearch = { page?: string; node?: string };

const MAX_IDS = 64;

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

export function parseLinkSearch(search: Record<string, unknown>): LinkSearch {
  const page = text(search.page);
  const node = text(search.node);
  return { ...(page ? { page } : {}), ...(node ? { node } : {}) };
}

export function linkNodeIds(node: string | undefined): string[] {
  if (!node) return [];
  const ids: string[] = [];
  for (const part of node.split(",")) {
    const id = part.trim();
    if (id && !ids.includes(id)) ids.push(id);
    if (ids.length === MAX_IDS) break;
  }
  return ids;
}

export function nodeLinkPath(
  workspaceId: string,
  pageId: string | null | undefined,
  ids: readonly string[] = [],
): string {
  const params: string[] = [];
  if (pageId) params.push(`page=${encodeURIComponent(pageId)}`);
  if (ids.length) params.push(`node=${ids.map(encodeURIComponent).join(",")}`);
  const path = `/w/${encodeURIComponent(workspaceId)}`;
  return params.length ? `${path}?${params.join("&")}` : path;
}

export function nodeLinkUrl(
  origin: string,
  workspaceId: string,
  pageId: string | null | undefined,
  ids: readonly string[] = [],
): string {
  let end = origin.length;
  while (end > 0 && origin[end - 1] === "/") end -= 1;
  return `${origin.slice(0, end)}${nodeLinkPath(workspaceId, pageId, ids)}`;
}

export type NodeLink = LinkSearch & { workspaceId: string };

export function parseNodeLink(href: string): NodeLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || parts[0] !== "w") return null;
  let workspaceId: string;
  try {
    workspaceId = decodeURIComponent(parts[1]!);
  } catch {
    return null;
  }
  return {
    workspaceId,
    ...parseLinkSearch(Object.fromEntries(url.searchParams)),
  };
}
