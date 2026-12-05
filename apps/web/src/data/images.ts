import type { DecodedImage } from "@/components/frontends/canvas";

export async function decodeImage(src: string): Promise<DecodedImage> {
  const blob = await (await fetch(src)).blob();
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: "none",
    imageOrientation: "from-image",
  });
  try {
    const { width, height } = bitmap;
    // A software context: on a GPU-accelerated one, Chrome with its Vulkan backend (Linux) returns all-zero pixels from
    // `getImageData`, so every embedded image reached the WASM layer transparent and vanished from the canvas.
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2D context to read the image");
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(pixels.data.buffer) };
  } finally {
    bitmap.close();
  }
}
