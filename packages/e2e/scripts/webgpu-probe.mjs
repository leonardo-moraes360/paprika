// Temporary diagnostic (PAP-A-092): which headless Chromium setup keeps a WebGPU device on a canvas on this machine.
import { chromium } from "playwright";
import http from "node:http";
import { existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";

const page = `<canvas width=64 height=64></canvas><script>
window.probe = (async () => {
  if (!navigator.gpu) return "no navigator.gpu";
  const a = await navigator.gpu.requestAdapter();
  if (!a) return "no adapter";
  const d = await a.requestDevice();
  let lost = "";
  d.lost.then((i) => (lost = i.reason));
  const ctx = document.querySelector("canvas").getContext("webgpu");
  ctx.configure({ device: d, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: "premultiplied" });
  for (let i = 0; i < 30; i++) {
    const e = d.createCommandEncoder();
    e.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", clearValue: [1, 0, 0, 1], storeOp: "store" }] }).end();
    d.queue.submit([e.finish()]);
    await new Promise((r) => setTimeout(r, 33));
  }
  return (lost ? "LOST " + lost : "ok") + " " + [a.info.vendor, a.info.architecture, a.info.description].join("/");
})().catch((e) => "error " + e);
</script>`;
const server = http.createServer((_, res) => res.writeHead(200, { "content-type": "text/html" }).end(page)).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = `http://127.0.0.1:${server.address().port}/`;

const full = chromium.executablePath();
const icd = join(dirname(full), "vk_swiftshader_icd.json");
const base = ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"];
const sets = {
  none: [],
  vulkanAngle: ["--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan", "--use-angle=vulkan"],
  vulkanFromAngle: ["--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan,VulkanFromANGLE", "--use-angle=vulkan"],
  useVulkanSS: ["--use-webgpu-adapter=swiftshader", "--use-vulkan=swiftshader", "--enable-features=Vulkan", "--use-angle=vulkan"],
  noSurface: ["--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan", "--use-angle=vulkan", "--disable-vulkan-surface"],
  angleSS: ["--use-webgpu-adapter=swiftshader", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  gpuCompositing: ["--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan", "--use-angle=vulkan", "--enable-gpu-rasterization", "--disable-software-rasterizer"],
};
const binaries = { full: { channel: "chromium" }, shell: {}, chrome: existsSync("/usr/bin/google-chrome") ? { executablePath: "/usr/bin/google-chrome" } : null };
console.log("icd", icd, existsSync(icd), "files", readdirSync(dirname(full)).filter((f) => /vk|vulkan|swiftshader/i.test(f)).join(","));
for (const env of [{}, { VK_ICD_FILENAMES: icd }]) {
  for (const [bn, opts] of Object.entries(binaries)) {
    if (!opts) continue;
    for (const [sn, args] of Object.entries(sets)) {
      let r;
      try {
        const b = await chromium.launch({ headless: true, ...opts, args: [...base, ...args], env: { ...process.env, ...env } });
        const p = await b.newPage();
        await p.goto(url);
        r = await p.evaluate(() => window.probe);
        await b.close();
      } catch (e) {
        r = "launch error " + String(e).split("\n")[0];
      }
      console.log(`${Object.keys(env).length ? "icd-env" : "no-env"} | ${bn} | ${sn} | ${r}`);
    }
  }
}
server.close();
