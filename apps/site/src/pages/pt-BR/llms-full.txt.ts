import { llmsFullTxt } from "../../lib/llms";
import { siteOrigin } from "../../lib/seo";

export const GET = ({ site }: { site?: URL }) =>
  new Response(llmsFullTxt(siteOrigin(site), "pt-BR"), { headers: { "content-type": "text/plain; charset=utf-8" } });
