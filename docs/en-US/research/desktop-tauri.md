🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/desktop-tauri.md)

# Spike: a Paprika desktop app with Tauri

Requested by the maintainer on 2026-12-03: evaluate a desktop app for Paprika built with [Tauri 2](https://v2.tauri.app/).
This spike compares the ways to package the Go server, checks each system webview against the canvas (DOM, WASM on the CPU, WASM on WebGPU), looks at MCP for local agents, updates, signing, size and a multi-platform CI build, and ships a minimal prototype in `apps/desktop/`.
The decision it proposes is [ADR 0017](../adr/0017-desktop-app-tauri.md) (Accepted).

Baseline: `main` at 78b712d, Tauri CLI 2.13.0 (released 2026-11-28), WebKitGTK 2.52.6 on Ubuntu 24.04.

## Summary

- **It works.** A 3.6 MB Rust shell starts the `paprika` binary as a sidecar, waits for its `canvas:` line on stderr and points the window at `http://127.0.0.1:<port>`. The web app, the WebSocket and MCP over HTTP need no change. The Linux `.deb` is 22.2 MiB; the AppImage is 95.3 MiB because it carries WebKitGTK and GStreamer.
- **The webview is the weak spot, not Tauri.** WebView2 (Windows) is Chromium, so WebGPU works. WKWebView (macOS) has WebGPU only from macOS 26 (Tahoe). WebKitGTK (Linux) has no WebGPU, so the canvas falls back to the WASM renderer on the CPU or to the DOM. The renderer fallback that exists today covers this; parity is tested only on Chromium, so WebKit becomes a new target for the visual tests.
- **Two blockers found in the prototype, both fixed in the same PR** (details below): WebKitGTK crashed the whole app on the overview → canvas View Transition (now a GPU-free transition where there is no GPU), and the sidecar survived a killed shell (now `paprika serve --exit-on-stdin-close` with a graceful shutdown).
- **Recommendation:** go ahead with Tauri plus the Go binary as a sidecar, with the steps in [Next steps](#next-steps). Keep Docker and the plain binary as they are. Electron stays the fallback if WebKit parity turns out too costly.

## What the prototype does

`apps/desktop/` (no `package.json`, so it stays out of the pnpm workspace; local packaging is `pnpm desktop:package`, and CI builds it only at a release, see below):

| Piece | What it does |
| --- | --- |
| `scripts/prepare.mjs` | Cross-compiles `server/cmd/paprika` (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) to `src-tauri/binaries/paprika-<target-triple>`, the name Tauri's `externalBin` expects. Go builds every OS/arch from one machine because SQLite is pure Go (ncruces/go-sqlite3). |
| `src-tauri/tauri.conf.json` | One window; `externalBin: binaries/paprika`; `apps/web/dist/client` bundled as the `web/` resource; `.deb` and AppImage targets. The window starts on `splash/index.html`. |
| `src-tauri/src/main.rs` | Picks port 4777 when free, else `0`; runs `paprika serve --exit-on-stdin-close --db <app data>/paprika.db --port … --web <resources>/web` with a stdin pipe; reads stderr until `[paprika] canvas: <url>`; writes `<app data>/mcp-url.txt`; navigates the window there with `?transition=simple` when it detects software rendering (Linux without a `/dev/dri/renderD*` node, or `LIBGL_ALWAYS_SOFTWARE=1`) and `?transition=auto` otherwise; on exit closes the pipe, waits up to 7 s and only then kills. `PAPRIKA_DESKTOP_PATH=/w/<id>` opens a workspace directly. |

No IPC and no Tauri plugin. Two small changes outside `apps/desktop/` came out of the findings: the transition flag in `apps/web` (F1) and the graceful shutdown in `server` (F2). The shell uses `std::process::Command` instead of `tauri-plugin-shell`, which would add capabilities and a JS API that the app does not need.

### How it was checked (Linux, in the cloud container)

```sh
pnpm build                                           # web app + Go
node apps/desktop/scripts/prepare.mjs                # sidecar
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
dpkg -i target/release/bundle/deb/Paprika_0.0.1_amd64.deb
DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 paprika-desktop   # under Xvfb
```

- The process tree was `paprika-desktop` → `WebKitWebProcess`, `WebKitNetworkProcess` and `paprika serve --db ~/.local/share/org.paprikaspice.desktop/paprika.db --port 4777 …`.
- MCP over HTTP: `initialize` answered with `serverInfo.version = 0.0.0-desktop`, and `tools/list` returned 79 tools.
- `import_html` from `curl` created a frame. With `PAPRIKA_DESKTOP_PATH=/w/<id>`, the canvas showed it in the DOM renderer.
- The WASM renderer was not built in this run (no `wasm-bindgen-cli`), so WASM on WebKitGTK was not exercised.

## Findings

### F1. WebKitGTK crashes on the open transition (blocker on Linux)

Clicking a workspace card in the overview killed the whole app (exit 139, `SIGSEGV` in `libwebkit2gtk-4.1.so.0`, called from a JavaScriptCore timer on the UI thread). Opening `/w/<id>` directly worked. With `document.startViewTransition` removed by an injected script, the same click worked. So the crash is in WebKitGTK's View Transitions path ([PR #288](https://github.com/leonardo-moraes360/paprika/pull/288)).

Caveat: it was observed under Xvfb with software GL (`llvmpipe`, no DRI3), and `WEBKIT_DISABLE_COMPOSITING_MODE=1` did not help. It must be reproduced on a Linux desktop with a GPU before it is reported upstream. In any case, a crash in the webview takes the whole app down, which a browser tab never does.

**Fixed in this PR.** The overview → canvas passage has a mode flag (`apps/web/src/overview/open-transition-mode.ts`):

| Flag | What happens |
| --- | --- |
| `view` | Today's View Transitions (card → canvas, pattern → canvas growing out of the card). |
| `simple` | No View Transitions. A document in hand within 300 ms opens at once; a slower one gets the same brand pattern (a CSS opacity animation, no snapshots), then the route replaces it. Nothing new is drawn, so the design step is not needed. |
| `auto` (default) | `view` with hardware graphics, `simple` without: WebGPU, or a WebGL context that is not flagged with `failIfMajorPerformanceCaveat` and whose renderer is not a known software rasterizer (llvmpipe, SwiftShader, …). |

`?transition=auto|view|simple` sets it and is kept in local storage (`paprika.open-transition`), so a shell sets it once.
WebKit masks the WebGL renderer (WebKitGTK on llvmpipe reports `Apple GPU` and no caveat), so the page cannot tell software rendering apart there. The desktop shell can: on Linux it passes `?transition=simple` when there is no DRM render node or `LIBGL_ALWAYS_SOFTWARE=1`. Checked under Xvfb: the same click that crashed now opens the canvas, with `auto` from the shell and with `?transition=simple`.

### F2. The sidecar outlives a crashed shell (blocker)

After the crash in F1, `paprika serve` kept running with PID 1 as its parent and kept port 4777. The next start of the app then fell back to a random port, on the same database. The `RunEvent::Exit` handler only runs on a clean exit.

**Fixed in this PR.**

- `paprika serve --exit-on-stdin-close` shuts down when stdin closes. The OS closes the pipe on any death of the parent, `SIGKILL` included, on Linux, macOS and Windows. The shell holds the pipe and, on a normal exit, closes it and waits up to 7 s before killing.
- Shutdown is graceful for every `serve`, with or without the flag: `SIGINT`/`SIGTERM` or stdin EOF stops new connections, gives open HTTP requests (an MCP tool call in flight) up to 5 s (`http.Server.Shutdown`), then closes the team sidecar, `paprika-render` and SQLite (which checkpoints the WAL). A second signal still kills at once. The server logs `encerrando…` and `encerrado`.
- A trap found while testing it: when the parent dies, the server's stderr is a broken pipe too, and Go kills a process with `SIGPIPE` on the first write to a broken fd 2, which was the `encerrando…` line. With the flag the server ignores `SIGPIPE`, so the write fails quietly and the shutdown runs. `TestServeExitsCleanlyWhenParentPipesClose` reproduces it (it fails with `signal: broken pipe` without the fix).
- Checked in the app: `kill -9` and `kill -TERM` on the shell both left no `paprika` process and no `paprika.db-wal` (the WAL was checkpointed).

### F3. Screenshots need `paprika-render` bundled

The prototype bundles only `paprika`, so `render_screenshot` and the raster exports said `screenshot unavailable`. The server already finds `paprika-render` next to its own binary (ADR 0012), so the fix is a second `externalBin` (`binaries/paprika-render`), built natively per target with `cargo build --release --features server --bin paprika-render`. Team mode needs `paprika-sync` the same way.

### F4. Port 4777 and the Docker install

The maintainer's own install runs in Docker on port 4777. The desktop app then picks a random port and its own database: two Paprikas side by side, with agents configured for `:4777` talking to the Docker one. The prototype writes the real URL to `<app data>/mcp-url.txt`; the product needs a visible answer (see [MCP for agents](#mcp-for-agents)).

### F5. Install kind for the update notice

`detectInstall` reports `source` for the desktop app. The update notice needs a `desktop` kind (the shell already sets `PAPRIKA_INSTALL=desktop`, the server ignores it), so the dialog points to the app's updater instead of `git pull` or `compose pull`.

## Options for the shell

| | Tauri 2 + Go sidecar (prototype) | Electron + Go child process | Wails (Go) | No shell: `paprika serve` + browser |
| --- | --- | --- | --- | --- |
| Engine | System webview | Bundled Chromium | System webview | User's browser |
| WebGPU | Windows yes; macOS 26+; Linux no | Yes, everywhere Chromium has it | Same as Tauri | Depends on the browser |
| Parity with today's tests | New target (WebKit) | Same engine as Playwright | New target (WebKit) | Already tested on Chromium |
| Install size (Linux) | 22 MiB `.deb`, 95 MiB AppImage | ~110–150 MiB more (Chromium) | Similar to Tauri | 0 (binary only) |
| Language of the shell | Rust (already in the repo: `crates/render`, `crates/sync`) | JS/TS | Go (server could be in-process) | — |
| Updater | `tauri-plugin-updater` (signed, `latest.json`) | `electron-updater` | Own | Existing notice |
| Native menus, tray, deep links, file associations | Plugins | Built in | Partial | No |

Tauri also has a Chromium (CEF) runtime in development. That would close the WebGPU and parity gaps while keeping the same shell, but it was not evaluated here and is not stable.

**Why the Go binary stays a sidecar and is not linked into the shell.** It is the same binary as Docker and the CLI, it already finds its web root and `paprika-render` next to itself, and `paprika mcp` (stdio) can run as a second process on the same database. Linking Go into Rust (c-archive) would mean cgo, one toolchain per target and a second release path for the same code. Wails could host it in-process, but it would bring the same webviews as Tauri with a younger ecosystem.

## Webviews and the canvas

| OS | Webview | WebGPU | Canvas in the app |
| --- | --- | --- | --- |
| Windows 10/11 | WebView2 (Chromium, evergreen) | Yes (Chromium 113+; ARM64 behind a flag) | WASM on WebGPU, as in Chrome |
| macOS 26+ | WKWebView | Yes, on by default | WASM on WebGPU; Safari/WebKit parity untested |
| macOS ≤ 15 | WKWebView | No (the Safari flag does not reach WKWebView) | WASM on the CPU or DOM |
| Linux | WebKitGTK 4.1 | No (Tauri: "not supported directly … for webkitgtk") | WASM on the CPU or DOM |

Consequences:

- The renderer menu already falls back (`gpu` → `cpu` → `dom`) when a backend fails, so the app opens everywhere. The default on WebKit should be `dom` or `cpu`, decided by the rule-3 parity suite, not by hand.
- `wasm.e2e.test.ts` and the visual tests run on Chromium only. Playwright ships a WebKit build: adding a `webkit` project for the parity and E2E suites is the cheapest way to make WebKit a tested target before a release.
- WebKitGTK and WKWebView differ in fonts and text metrics from Chromium. Text that the core sizes with `hug` uses the core's metrics, but the DOM draws with the engine's fonts.

## MCP for agents

- **HTTP:** the server keeps `127.0.0.1:4777` when free. The app should show the MCP URL and a copy button in the app (the "MCP at /mcp" status already exists), and offer "Connect an agent" with the snippets from `docs/en-US/connect-agent.md`, built from the real port.
- **stdio:** the `.deb` installs the sidecar as `/usr/bin/paprika`, so `paprika mcp --db ~/.local/share/org.paprikaspice.desktop/paprika.db` works with no extra step. On macOS it lives in `Paprika.app/Contents/MacOS/paprika`, and on Windows next to `Paprika.exe`. The app should offer to put it on the `PATH` or print the absolute path in the snippet.
- **Security:** the same as today: no token on loopback (ADR 0015 step 1 covers it). A desktop app makes the server always on while the window is open, so a default `PAPRIKA_MCP_TOKEN` generated per install and placed in the snippets is worth considering.

## Updates and rollout

How an update reaches people:

1. **Detect.** The server's update check (opt-in, off by default) stays the single source of "is there a new version", so nothing leaves the machine while it is off. With `install = desktop` (F5) the dialog says "Update" instead of showing `compose pull` or `git pull`.
2. **Download and verify.** `tauri-plugin-updater` reads a `latest.json` (version, notes, date, and one URL and **minisign signature** per platform), downloads the bundle and checks the signature with the public key in `tauri.conf.json` before installing. That key is separate from OS code signing; its private half lives only in the release workflow secrets.
3. **Install.** Windows (NSIS/MSI) and macOS (`.app.tar.gz`) update in place; on Linux only the AppImage self-updates, and `.deb` users update through their package manager or a new download.

Rollout, from simplest to most controlled:

| Level | How | When |
| --- | --- | --- |
| Channels | Two manifests: `stable/latest.json` (only stable tags) and `beta/latest.json` (pre-releases too). The shell picks the endpoint at runtime (`updater_builder().endpoints(…)`), from a "Beta updates" preference. | From the first release |
| Staged rollout | `latest.json` carries a `rollout` percentage (an extra field the updater ignores). The shell hashes a random install id (created once, kept in the app data folder, never sent) into 0–99 and only offers the update when the bucket is below the percentage. Raising it is a commit to the manifest, no rebuild. | Once there are users outside the maintainer |
| Pause | Set `rollout` to 0, or point the manifest back at the previous version. | Bad release found |
| Roll back | Ship a higher patch version with the fix or the revert. Downgrades stay off (the updater only moves forward), so a database migrated by the bad version is never opened by an older binary (ADR 0014 migrations only go up). | Always |

The manifests are static files, so they can live on GitHub Pages next to the site (`paprikaspice.org/desktop/stable/latest.json`) or as release assets; the site is the better place because the rollout field changes without touching a release. Releases stay manual: the workflow runs on the tag the maintainer pushes, writes the manifests with `rollout: 0`, and the maintainer raises it.

## Distribution channels

| Channel | OS | Effort | Notes |
| --- | --- | --- | --- |
| GitHub Releases | All | Low (`tauri-action` uploads) | Primary source: bundles, `SHA256SUMS`, updater signatures. Every other channel points here. |
| Download page on paprikaspice.org | All | Low | Detects the OS, links the right asset, shows the checksum. Needs a page in `apps/site` (design first). |
| Homebrew cask (own tap, `leonardo-moraes360/tap`) | macOS | Low | `brew install --cask paprika`; the official tap later, once it has users. Needs signed and notarized builds. |
| winget | Windows | Medium | A manifest PR to `microsoft/winget-pkgs` per release (automatable). Unsigned installers are accepted but SmartScreen still warns. |
| Scoop bucket | Windows | Low | For developers; portable install. |
| Flathub | Linux | Medium-high | GNOME runtime brings WebKitGTK; the sidecar needs `--share=network` for the localhost server and, for MCP stdio, a host-side `paprika` binary, because agents outside the sandbox cannot run the one inside. |
| AUR | Linux | Low (community) | Usually maintained by users from the `.deb`/AppImage. |
| Mac App Store, Microsoft Store | — | High | Sandboxing gets in the way of a local server for outside agents and of the sidecars. Not recommended. |
| Docker image | — | Already exists | Stays the server-only channel (headless, teams, CI). |

Start with GitHub Releases plus the download page; add the Homebrew tap and winget once builds are signed.

## Signing and notarization

| OS | Needed | Without it | Cost |
| --- | --- | --- | --- |
| macOS | Developer ID Application certificate + notarization (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` or an API key) | Gatekeeper blocks the app (the user has to allow it in System Settings) | Apple Developer Program, 99 USD/year |
| Windows | Authenticode (OV/EV certificate, or Azure Trusted Signing) | SmartScreen warns "unknown publisher" | Certificate per year, or Azure Trusted Signing per month |
| Linux | Nothing required | — | — |

The sidecars (`paprika`, `paprika-render`) are inside the bundle and must be signed with it. Tauri signs `externalBin` on macOS as part of the bundle. All of this is a cost and an account decision for the maintainer; the first releases can ship unsigned, marked as such.

## Cross build: Windows, Linux and macOS

What has to be built per target, and where:

| Piece | Tool | Cross-compiles? | Notes |
| --- | --- | --- | --- |
| Web app | `pnpm build` | Yes (platform-free) | Once, shared by every job (artifact). |
| `paprika` | Go, `CGO_ENABLED=0` | Yes, from any runner | `prepare.mjs` maps the Rust triple to `GOOS`/`GOARCH`; checked here for `linux/amd64`, `windows/amd64` and `darwin/amd64`. |
| `paprika-render`, `paprika-sync` | Cargo | Natively per runner | wgpu/vello and Iroh pull platform crates; cross-compiling them is not worth it while hosted runners exist for each OS. |
| Shell + bundle | `tauri-action` | Natively per runner | Bundling needs the OS tools (`dpkg`/`appimagetool`, `hdiutil`/`codesign`/`notarytool`, NSIS/WiX/`signtool`). |

`release-desktop.yml` exists since this spike with the Linux row only (release PR, tag and `workflow_dispatch`; artifact, no publishing). The full matrix:

| Runner | Rust target | Bundles | Signing |
| --- | --- | --- | --- |
| `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | `.deb`, `.AppImage`, `.rpm` | AppImage updater signature; optional GPG on `SHA256SUMS` |
| `ubuntu-22.04-arm` | `aarch64-unknown-linux-gnu` | same | same |
| `macos-latest` | `universal-apple-darwin` (arm64 + x64) | `.dmg`, `.app.tar.gz` (updater) | Developer ID + notarization |
| `windows-latest` | `x86_64-pc-windows-msvc` | NSIS `.exe`, `.msi` | Authenticode or Azure Trusted Signing |

Details that bite:

- **glibc baseline.** Linux bundles run only on a glibc at least as new as the builder's, so build on the oldest Ubuntu to support (22.04), not `ubuntu-latest`.
- **macOS universal.** The shell, `paprika` (two `go build` + `lipo`) and `paprika-render` (both Rust targets) must all be universal, or the bundle is refused for one architecture. Tauri signs the `externalBin` sidecars inside the `.app`; notarization fails if any binary is unsigned or lacks the hardened runtime.
- **Windows names.** Sidecars must be `paprika-x86_64-pc-windows-msvc.exe` and so on. NSIS does not replace an unchanged-version sidecar on reinstall (Tauri #15134): every build must carry a new version.
- **WebView2.** The installer embeds the WebView2 bootstrapper (online) by default; an offline installer adds about 130 MB. Windows 11 ships WebView2, Windows 10 mostly too.
- **Time and cache.** The shell took 2m26s cold here; with `paprika-render` and three OSes expect 15–25 min per release, so `Swatinem/rust-cache` per target and the Go build cache matter. Ordinary pull requests do not build the app at all (maintainer's decision, 2026-12-03): `release-desktop.yml` runs only on the release PR and the tag, and local packaging (`pnpm desktop:package`) covers the time in between.
- **Smoke test per OS.** After bundling: install, start headless (Xvfb on Linux), wait for `canvas:` and call MCP `initialize` and `tools/list` over HTTP, then close stdin and expect exit 0, as checked by hand in this spike.

## Size

| Item | Size |
| --- | --- |
| Tauri shell (`paprika-desktop`, release, LTO, stripped) | 3.6 MB |
| `paprika` sidecar (Go, `-s -w`) | 51.4 MB |
| Web app (`apps/web/dist/client`, without WASM) | 2.5 MB |
| `.deb` (compressed) | 22.2 MiB |
| AppImage (with WebKitGTK and GStreamer) | 95.3 MiB |

`paprika-render` and the WASM renderer will add to that; the Go binary is the bulk and is the same one the Docker image carries.

## Performance tests for the desktop app

The `perf` suite (rule 7) measures the server and the canvas in Chromium. The desktop app adds four things to measure, two of them new:

| What | How | Measured in this spike (Linux, Xvfb, software GL) | Proposed budget |
| --- | --- | --- | --- |
| Start to server ready | Launch → `[paprika] canvas:` on stderr, timed by the shell (`PAPRIKA_DESKTOP_TIMINGS=1` printing it) | 187–226 ms over 3 runs | ≤ 1 s |
| Start to overview interactive | Launch → the overview's first render after the workspaces query, reported by the app to the shell (`?perf=1`) | not measured | ≤ 2 s cold |
| Memory at idle on the overview | RSS of the shell, the webview processes and `paprika` | shell 128 MiB, WebKitWebProcess 197 MiB, WebKitNetworkProcess 56 MiB, `paprika` 39 MiB (≈ 420 MiB, shared libraries counted per process) | report only at first; budget after a GPU baseline |
| Shutdown | stdin closed → exit 0 | under the 5 s grace in every run | ≤ 1 s idle, ≤ 5 s with a request in flight |
| Canvas frame times in WebKit | The existing browser scenarios of `packages/e2e/test/perf/perf.test.ts` (wheel pan/zoom p95, agent-created 200-node frame) on a Playwright `webkit` project | not run | the Chromium budgets, `enforce: false` until WebKit has a baseline |
| Bundle size | Size of each bundle in the release job | `.deb` 22.2 MiB, AppImage 95.3 MiB | fail on +10% without a note |

How to run them:

- **Startup, memory, shutdown** need the real app: a small Node script (`apps/desktop/scripts/perf.mjs`) that installs or runs the built shell, under Xvfb on Linux, reads the shell's timing lines, samples RSS of the process tree with `ps`/`/proc` (Windows: `Get-Process`; macOS: `ps -o rss`) and writes the same `scenario | measured | budget | status` report as `pnpm test:perf`.
- **Canvas** needs a WebKit engine: Playwright's WebKit is close to WebKitGTK and WKWebView but not the same build, so it catches engine-level regressions, not webview packaging ones. For the real webview, `tauri-driver` gives WebDriver on Linux (WebKitWebDriver) and Windows (Edge driver), not on macOS.
- **Where:** like the other long runs, on GitHub from a pushed branch, by hand or in the release dry run. Not in `pnpm check`. Hosted runners have no GPU, so CI numbers are the software-rendering worst case; GPU numbers come from the maintainer's machine (`pnpm test:gpu` style).

## Next steps

If ADR 0017 is accepted, in this order:

1. Bundle `paprika-render` (and `paprika-sync`) (F3).
2. `install = desktop` in the update notice, then `tauri-plugin-updater` with stable and beta manifests on the site (F5, [Updates and rollout](#updates-and-rollout)).
3. Design first: splash, "Connect an agent" with the real MCP URL, desktop menu, about/update, and the download page on the site (F4). Drawn in Paprika before any code.
4. Reproduce F1 on a Linux desktop with a GPU and report it to WebKit; drop the shell's software check if `auto` turns out safe there.
5. Playwright `webkit` project for the parity, E2E and canvas perf suites; `apps/desktop/scripts/perf.mjs` for startup, memory and shutdown.
6. `release-desktop.yml`: Linux first, then macOS and Windows once the signing decision is made; Homebrew tap and winget after that.

## Sources

- [Tauri 2.13.0 release notes](https://v2.tauri.app/release/tauri/v2.13.0/) (2026-11-28)
- [Tauri: embedding external binaries (sidecar)](https://v2.tauri.app/develop/sidecar/)
- [Tauri updater plugin](https://v2.tauri.app/plugin/updater/)
- [Tauri: macOS code signing](https://v2.tauri.app/distribute/sign/macos/), [Windows code signing](https://v2.tauri.app/distribute/sign/windows/)
- [tauri-apps/tauri-action](https://github.com/tauri-apps/tauri-action)
- [Tauri issue #6381: WebGPU support?](https://github.com/tauri-apps/tauri/issues/6381)
- [Tauri issue #15134: NSIS installer does not replace an `externalBin` sidecar on reinstall](https://github.com/tauri-apps/tauri/issues/15134)
- [WebGPU implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
- [web.dev: WebGPU is now supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers) (2025-11-25)
- [Apple Developer Forums: WebGPU in WKWebView](https://developer.apple.com/forums/thread/770862)
