/** `page`/`node` open a place; `from`, `fromPage` and `fromNode` say where "Back to" returns (ADR 0007: "Open in library"). */
export type LinkSearch = { page?: string; node?: string; from?: string; fromPage?: string; fromNode?: string };

/** Where the "Back to" bar returns: the workspace, its page and the selection that was left. */
export type ReturnTo = { workspaceId: string; page?: string; node?: string };

const MAX_IDS = 64;

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

export function parseLinkSearch(search: Record<string, unknown>): LinkSearch {
  const page = text(search.page);
  const node = text(search.node);
  const from = text(search.from);
  const fromPage = from ? text(search.fromPage) : undefined;
  const fromNode = from ? text(search.fromNode) : undefined;
  return {
    ...(page ? { page } : {}),
    ...(node ? { node } : {}),
    ...(from ? { from } : {}),
    ...(fromPage ? { fromPage } : {}),
    ...(fromNode ? { fromNode } : {}),
  };
}

/** The "Back to" target a link carries, or `null`. */
export function returnOf(search: LinkSearch): ReturnTo | null {
  if (!search.from) return null;
  return { workspaceId: search.from, ...(search.fromPage ? { page: search.fromPage } : {}), ...(search.fromNode ? { node: search.fromNode } : {}) };
}

/** Only the "Back to" part of a link: what stays in the address once the place it opened is shown. */
export function returnSearch(search: LinkSearch): LinkSearch {
  const back = returnOf(search);
  return back ? { from: back.workspaceId, ...(back.page ? { fromPage: back.page } : {}), ...(back.node ? { fromNode: back.node } : {}) } : {};
}

/** The search of a link that opens `node` and returns to `back`. */
export function searchWithReturn(node: string, back: ReturnTo): LinkSearch {
  return { node, ...returnSearch({ from: back.workspaceId, fromPage: back.page, fromNode: back.node }) };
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

/** The workspace and first node of a link path the server writes (`/w/<id>?page=…&node=<key>`), or `null`. */
export function componentPathTarget(path: string): { workspaceId: string; node: string } | null {
  const [route = "", query = ""] = path.split("?", 2);
  const parts = route.split("/").filter(Boolean);
  if (parts.length !== 2 || parts[0] !== "w") return null;
  const node = linkNodeIds(new URLSearchParams(query).get("node") ?? undefined)[0];
  if (!node) return null;
  try {
    return { workspaceId: decodeURIComponent(parts[1]!), node };
  } catch {
    return null;
  }
}
