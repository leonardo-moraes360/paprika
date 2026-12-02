const AGENTS = ["*", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot", "Amazonbot", "meta-externalagent", "DuckAssistBot", "MistralAI-User"];

export function GET({ site }: { site?: URL }) {
  const rules = AGENTS.map((a) => `User-agent: ${a}\nAllow: /\nDisallow: /pagefind/`).join("\n\n");
  return new Response(`${rules}\n\nSitemap: ${new URL("sitemap.xml", site)}\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
