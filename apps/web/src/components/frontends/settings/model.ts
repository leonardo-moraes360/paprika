import type { AgentScope } from "./types";

export const expiryChoices = [30, 90, 365, 0] as const;

export const agentNamePattern = /^[\p{L}\p{N} ._@:/+-]+$/u;

export const validAgentName = (name: string) => {
  const trimmed = name.trim();
  return trimmed.length > 0 && [...trimmed].length <= 64 && agentNamePattern.test(trimmed);
};

export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => [...part][0]?.toUpperCase() ?? "")
    .join("") || "?";

export function httpConfig(url: string, token: string) {
  return JSON.stringify({ mcpServers: { paprika: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
}

export function stdioConfig(token: string) {
  return JSON.stringify({ mcpServers: { paprika: { command: "paprika", args: ["mcp"], env: { PAPRIKA_AGENT_TOKEN: token } } } }, null, 2);
}

export const scopeTones = { editor: "green", commenter: "yellow", viewer: "select" } as const satisfies Record<AgentScope, string>;

/** A short browser and system name out of a user agent, for the session list; the raw text when nothing matches. */
export function deviceLabel(agent: string): string {
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "";
  const system = /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Linux/.test(agent) ? "Linux" : "";
  if (!browser && !system) return agent.trim();
  return [browser, system].filter(Boolean).join(" · ");
}

/** Sizes as `paprika backup` prints them (binary units, one decimal). */
export function backupSize(bytes: number, locale?: string) {
  const units = [
    [1 << 30, "GiB"],
    [1 << 20, "MiB"],
    [1 << 10, "KiB"],
  ] as const;
  for (const [size, unit] of units) {
    if (bytes >= size) return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(bytes / size)} ${unit}`;
  }
  return `${bytes} B`;
}

/** The interval split into the largest whole unit: 86400 → 24 h, 1800 → 30 min. */
export function backupEvery(seconds: number): { unit: "hours" | "minutes"; count: number } {
  if (seconds >= 3600 && seconds % 3600 === 0) return { unit: "hours", count: seconds / 3600 };
  return { unit: "minutes", count: Math.max(1, Math.round(seconds / 60)) };
}

/** "today", "tomorrow" or "yesterday" for a moment relative to `now` in local time; `null` for any other day. */
export function nearDay(at: number, now: number): "today" | "tomorrow" | "yesterday" | null {
  const day = (ms: number) => {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  };
  const diff = day(at) - day(now);
  return diff === 0 ? "today" : diff === 1 ? "tomorrow" : diff === -1 ? "yesterday" : null;
}

export const restoreCommand = (file: string) => `paprika restore ${file} --db ~/paprika/paprika.db`;
