import { llmsTxt } from "../../lib/llms";
import { siteOrigin } from "../../lib/seo";

export const GET = ({ site }: { site?: URL }) =>
  new Response(llmsTxt(siteOrigin(site), "pt-BR"), { headers: { "content-type": "text/plain; charset=utf-8" } });
