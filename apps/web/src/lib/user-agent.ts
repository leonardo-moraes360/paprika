/** Browser name with its major version ("Chrome 142") and OS family ("Linux") from a user-agent string; unknown pieces are empty. */
export function agentParts(userAgent: string): { browser: string; system: string } {
  const safari = userAgent.includes("Safari") ? /Version\/(\d+)/.exec(userAgent)?.[1] : undefined;
  const browser =
    /Edg\/(\d+)/.exec(userAgent)?.[0].replace("Edg/", "Edge ") ??
    /Firefox\/(\d+)/.exec(userAgent)?.[0].replace("/", " ") ??
    /(?:Chrome|Chromium)\/(\d+)/.exec(userAgent)?.[1]?.replace(/^/, "Chrome ") ??
    (safari ? `Safari ${safari}` : "");
  const system = /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Windows/.test(userAgent) ? "Windows" : /Mac OS X/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "";
  return { browser, system };
}

/** "Chrome 142 · Linux" from a user-agent string; the raw string is a line of 150 characters. Unknown pieces are left out. */
export function summarizeAgent(userAgent: string): string {
  const { browser, system } = agentParts(userAgent);
  return [browser, system].filter(Boolean).join(" · ");
}
