import type { DecodedImage } from "@/components/frontends/canvas";

export async function decodeImage(src: string): Promise<DecodedImage> {
  const blob = await (await fetch(src)).blob();
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: "none",
    imageOrientation: "from-image",
  });
  try {
    const { width, height } = bitmap;
    const ctx = new OffscreenCanvas(width, height).getContext("2d");
    if (!ctx) throw new Error("no 2D context to read the image");
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(pixels.data.buffer) };
  } finally {
    bitmap.close();
  }
}
