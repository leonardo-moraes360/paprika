import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const tauri = resolve(here, "../src-tauri");

const tools = { go: process.env.GO || "go", rustc: process.env.RUSTC || "rustc" };
const run = (cmd, args, options) => execFileSync(cmd, args, options);

const triple = process.env.TAURI_TARGET_TRIPLE || run(tools.rustc, ["--print", "host-tuple"], { encoding: "utf8" }).trim();
const goTargets = {
  "x86_64-unknown-linux-gnu": ["linux", "amd64"],
  "aarch64-unknown-linux-gnu": ["linux", "arm64"],
  "x86_64-apple-darwin": ["darwin", "amd64"],
  "aarch64-apple-darwin": ["darwin", "arm64"],
  "x86_64-pc-windows-msvc": ["windows", "amd64"],
  "aarch64-pc-windows-msvc": ["windows", "arm64"],
};
const target = goTargets[triple];
if (!target) throw new Error(`no Go target for ${triple}`);
const [goos, goarch] = target;
const ext = goos === "windows" ? ".exe" : "";
const out = join(tauri, "binaries", `paprika-${triple}${ext}`);
mkdirSync(dirname(out), { recursive: true });

const version = process.env.PAPRIKA_VERSION || "0.0.0-desktop";
run(
  tools.go,
  ["build", "-tags", "nodynamic", "-buildvcs=false", "-trimpath", `-ldflags=-s -w -X github.com/leonardo-moraes360/paprika/server/internal/server.Version=${version}`, "-o", out, "./cmd/paprika"],
  { cwd: join(repo, "server"), stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: goarch } },
);

if (!existsSync(join(repo, "apps/web/dist/client"))) {
  throw new Error("apps/web/dist/client is missing: run pnpm build first");
}

console.log(`sidecar: ${out}`);
