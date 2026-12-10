# Development

Running Paprika from source, the repository layout and the checks to run before a pull request. Back to the [README](../../README.md).

Português: [pt-BR/desenvolvimento.md](../pt-BR/desenvolvimento.md).

## Run from source

Requirements: Node 22+, pnpm 10+ and Go 1.26+.

```bash
pnpm install
pnpm build                                   # canvas + server binary (server/bin/paprika)
server/bin/paprika import packages/e2e/fixtures/demo.paprika.json --db design.db
server/bin/paprika serve --db design.db
# canvas: http://127.0.0.1:4777   ·   MCP: http://127.0.0.1:4777/mcp
```

Screenshots over MCP need a Chromium (SVG export uses core `layout(doc)` and does not). The server finds Playwright's browsers on its own; if none is installed, install one (or point `PAPRIKA_CHROMIUM` at any Chrome):

```bash
pnpm --filter @paprika/e2e exec playwright install chromium
```

## Layout

```
packages/core     model (zod), atomic applyOps, History, nodeStyle, render/export, lint, outline
server/        the server (Go + SQLite): MCP (stdio and HTTP), WebSocket, HTTP API, screenshot, CLI
packages/e2e      black-box suites against the server binary: MCP/HTTP/WS API and canvas E2E (Playwright); fixtures/ holds the sample documents (demo generated over MCP by scripts/seed-demo.mjs)
apps/web          the web app the server serves by default (TanStack Start SPA, build in `apps/web/dist/client`, entry `_shell.html`): routes `/` and `/w/$workspaceId` on the live data layer (`src/data/`)
apps/site         landing page (drawn in Paprika) + docs site, published to paprikaspice.org
```

The canvas UI follows the browser language on first visit (`en` or `pt-BR`), can be switched in the top bar, and remembers the choice in `localStorage` (`paprika.locale`). Default page names ("Page 1" / "Página 1") and blank workspace names follow that locale when created from the UI; MCP/HTTP fallbacks stay English. HTTP API error messages are English (like MCP). E2E suites pin `pt-BR` via `packages/e2e/test/e2e/locale.ts` unless a test checks English.

## Server (Go + SQLite)

The server lives in `server/` and stores documents, tokens and the undo/redo history in SQLite; `.paprika.json` files go in and out with `paprika import` / `paprika export` (to commit a design, for example). Commands, storage layout and tests: [server/README.md](../../server/README.md); decision record: [ADR 0001](adr/0001-go-server-sqlite.md). Lint (`cd server && golangci-lint run`) includes the `modernize` analyzer so CI keeps gopls-style rewrites (`errors.AsType`, `slices.Contains`, …) clean.

## Commands

```bash
pnpm check        # build + typecheck + fixtures up to date + unit and Go tests + API and E2E suites
pnpm dev          # server with the demo (dev.db, reset on start); in another terminal: pnpm --filter @paprika/web dev (proxies /api, /ws, /mcp and /fonts to the server; `PAPRIKA_URL` changes the target)
pnpm test:api     # black-box MCP/HTTP/WS suite against server/bin/paprika
pnpm test:e2e     # canvas E2E (Playwright) against server/bin/paprika
pnpm test:gpu     # DOM × WASM parity on a real GPU (headed Chrome; manual, before a release); PAPRIKA_GPU_HEADLESS=1 runs it headless on SwiftShader, as CI does
pnpm --filter @paprika/e2e test:team  # team mode in two browsers (needs `cargo build` in crates/sync or PAPRIKA_SYNC)
pnpm test:render  # Rust renderer (crates/render): native tests with vello_cpu, then the paprika-render sidecar against the Go client
```

The render sidecar (`paprika-render`, [ADR 0012](adr/0012-server-render-without-chromium.md)) talks gRPC over a Unix socket. Its contract is `proto/render/v1/render.proto`: Rust generates its side at build time (`protox`, no `protoc`), and the Go side in `server/internal/render/renderv1` is committed. After editing the `.proto`, build the pinned tools (`go -C proto/tools build -o <dir>/ github.com/bufbuild/buf/cmd/buf google.golang.org/protobuf/cmd/protoc-gen-go google.golang.org/grpc/cmd/protoc-gen-go-grpc`; versions and checksums in `proto/tools/go.mod`), put `<dir>` on `PATH` and run `buf lint && buf generate` in `proto/`; CI fails when the committed Go code is out of date.

Text is measured from tables of the embedded Inter files (advances and kerning). They are generated, not edited: after changing a font in `server/internal/export/fonts`, run `python3 -m venv /tmp/paprika-fonts && /tmp/paprika-fonts/bin/pip install -r scripts/fonts/requirements.txt && /tmp/paprika-fonts/bin/python scripts/fonts/gen-metrics.py`, which rewrites `packages/core/src/fontMetrics.ts` and `server/internal/core/fontmetrics_data.go`, then `pnpm go:golden`.

E2E races that only show on a busy CI runner come out locally with `PAPRIKA_E2E_CPU_THROTTLE=4` (slows the page's CPU four times through CDP) and two suites in parallel; `CI=1` runs two workers, as CI does. Every `expect.poll` in `packages/e2e` waits up to 8 s (the Playwright action timeout), not Vitest's 1 s, and `canvas.e2e` puts the demo workspace back after a failed test, so one failure does not take the rest of the file with it.

CI runs on pull requests only and picks the jobs from the files the PR changes: see [docs/en-US/ci.md](ci.md).

This repository uses [toolbelt](https://github.com/leonardo-moraes360/toolbelt) (`tb`) as its agent harness: invariants live in `.toolbelt/invariants.yaml` (`tb mem list`), and `tb verify run` / `tb stack verify guard` run before work is called done. Claude Code cloud sessions install the pinned `tb` on start ([docs/en-US/agent-sessions.md](agent-sessions.md)).

## CLI

The `paprika` binary is built on [Cobra](https://cobra.dev/): one command per subcommand (`serve`, `mcp`, `import`, `export`, `list`, `backup`, `restore`, `key-file`, `lib`, `version`), each with its own flags and `paprika <command> --help`.

```bash
server/bin/paprika --help
server/bin/paprika export --help
source <(server/bin/paprika completion bash)    # also zsh and fish
```

`server/cmd/paprika/cli_test.go` locks the surface: golden `--help` output and flag table (`server/cmd/paprika/testdata/`, refresh with `cd server && go test ./cmd/paprika -update` when you change a flag on purpose), the invocations that `Dockerfile`, `compose.team.yaml`, `package.json` and `packages/e2e/test/harness.ts` use, and the exit codes (2 for an unknown command, 1 for a bad flag or a runtime error).

## Security

- Binds to `127.0.0.1` by default; Host and Origin are validated (blocks DNS rebinding and CSRF from pages open in the browser).
- `--host` beyond loopback needs `PAPRIKA_TOKEN` (or `--insecure-no-auth`, which leaves the document open to the network); with the token every surface requires it ([mcp](mcp.md#connecting-an-agent)). Login with a password comes with PAP-A-182.
- The Docker image binds `0.0.0.0` inside the container; publish it on the host's loopback (`-p 127.0.0.1:4777:4777`, as `compose.yaml` does), and set `PAPRIKA_TOKEN` before publishing it elsewhere ([docker.md](docker.md)).
- `https://` images are fetched by Chromium when taking screenshots.

To report a vulnerability, see [SECURITY.md](../../SECURITY.md).
