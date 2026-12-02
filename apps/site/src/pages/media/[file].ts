import { landingMedia } from "../../lib/landing";

export function getStaticPaths() {
  return landingMedia().map(({ file, type, bytes }) => ({ params: { file }, props: { type, bytes } }));
}

export function GET({ props }: { props: { type: string; bytes: Buffer } }) {
  return new Response(new Uint8Array(props.bytes), { headers: { "content-type": props.type } });
}
