import { readFileSync } from "node:fs";
import { FACES } from "../../lib/fonts";

export function getStaticPaths() {
  return FACES.map((f) => ({ params: { file: f.file }, props: { from: f.from } }));
}

export function GET({ props }: { props: { from: string } }) {
  return new Response(readFileSync(props.from), { headers: { "content-type": "font/woff2" } });
}
