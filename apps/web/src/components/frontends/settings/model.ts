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
