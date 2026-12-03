🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/desktop-tauri.md)

# Spike: a Paprika desktop app with Tauri

Requested by the maintainer on 2026-12-03: evaluate a desktop app for Paprika built with [Tauri 2](https://v2.tauri.app/).
This spike compares the ways to package the Go server, checks each system webview against the canvas (DOM, WASM on the CPU, WASM on WebGPU), looks at MCP for local agents, updates, signing, size and a multi-platform CI build, and ships a minimal prototype in `apps/desktop/`.
The decision it proposes is [ADR 0017](../adr/0017-desktop-app-tauri.md) (Proposed).

Baseline: `main` at 78b712d, Tauri CLI 2.13.0 (released 2026-11-28), WebKitGTK 2.52.6 on Ubuntu 24.04.

## Summary

- **It works.** A 3.6 MB Rust shell starts the unchanged `paprika` binary as a sidecar, waits for its `canvas:` line on stderr and points the window at `http://127.0.0.1:<port>`. The web app, the WebSocket and MCP over HTTP need no change. The Linux `.deb` is 22.2 MiB; the AppImage is 95.3 MiB because it carries WebKitGTK and GStreamer.
- **The webview is the weak spot, not Tauri.** WebView2 (Windows) is Chromium, so WebGPU works. WKWebView (macOS) has WebGPU only from macOS 26 (Tahoe). WebKitGTK (Linux) has no WebGPU, so the canvas falls back to the WASM renderer on the CPU or to the DOM. The renderer fallback that exists today covers this; parity is tested only on Chromium, so WebKit becomes a new target for the visual tests.
- **Two blockers found in the prototype** (details below): WebKitGTK crashed the whole app on the overview → canvas View Transition, and the sidecar survives the shell when the shell is killed.
- **Recommendation:** go ahead with Tauri plus the Go binary as a sidecar, behind the fixes listed in [Next steps](#next-steps). Keep Docker and the plain binary as they are. Electron stays the fallback if WebKit parity turns out too costly.

## What the prototype does

`apps/desktop/` (no `package.json`, so it stays out of the pnpm workspace and CI):

| Piece | What it does |
| --- | --- |
| `scripts/prepare.mjs` | Cross-compiles `server/cmd/paprika` (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) to `src-tauri/binaries/paprika-<target-triple>`, the name Tauri's `externalBin` expects. Go builds every OS/arch from one machine because SQLite is pure Go (modernc). |
| `src-tauri/tauri.conf.json` | One window; `externalBin: binaries/paprika`; `apps/web/dist/client` bundled as the `web/` resource; `.deb` and AppImage targets. The window starts on `splash/index.html`. |
| `src-tauri/src/main.rs` | Picks port 4777 when free, else `0`; runs `paprika serve --db <app data>/paprika.db --port … --web <resources>/web`; reads stderr until `[paprika] canvas: <url>`; writes `<app data>/mcp-url.txt`; navigates the window there; kills the server on exit. `PAPRIKA_DESKTOP_PATH=/w/<id>` opens a workspace directly. |

No IPC, no Tauri plugin and no change to `server/` or `apps/web/`. The shell uses `std::process::Command` instead of `tauri-plugin-shell`, which would add capabilities and a JS API that the app does not need.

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

Caveat: it was observed under Xvfb with software GL (`llvmpipe`, no DRI3), and `WEBKIT_DISABLE_COMPOSITING_MODE=1` did not help. It must be reproduced on a Linux desktop with a GPU before it is reported upstream. In any case, a crash in the webview takes the whole app down, which a browser tab never does. The app should skip View Transitions on WebKitGTK until this is cleared (one feature check in `open-transition.ts`).

### F2. The sidecar outlives a crashed shell (blocker)

After the crash in F1, `paprika serve` kept running with PID 1 as its parent and kept port 4777. The next start of the app then fell back to a random port, on the same database. The `RunEvent::Exit` handler only runs on a clean exit.

Fix (cross-platform, small): a `paprika serve --exit-with-stdin` flag (or env) that shuts down when stdin closes, with the shell holding the pipe. The OS closes the pipe on any death of the parent, `SIGKILL` included, on Linux, macOS and Windows. The shell should also close stdin to ask for a clean exit instead of `kill()` (which is `SIGKILL` on Unix: SQLite in WAL mode survives it, but it skips the WAL checkpoint and the graceful shutdown of the team sidecar).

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

## Updates

- Tauri's updater checks a static `latest.json` (or an endpoint), downloads, verifies a **minisign signature** with the public key in `tauri.conf.json`, and installs. The signing key is separate from OS code signing. On Linux it updates AppImages only; `.deb` users update through their package manager.
- `tauri-action` can generate `latest.json` and attach it to the GitHub release.
- The server's update notice (opt-in, off by default) stays the source of truth for "is there a new version". With `install = desktop`, its dialog says "Update" and the shell runs the updater. No new network call is added while the check is off.
- Releases stay manual: the workflow runs on the tag the maintainer pushes, as `release-image.yml` does.

## Signing and notarization

| OS | Needed | Without it | Cost |
| --- | --- | --- | --- |
| macOS | Developer ID Application certificate + notarization (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` or an API key) | Gatekeeper blocks the app (the user has to allow it in System Settings) | Apple Developer Program, 99 USD/year |
| Windows | Authenticode (OV/EV certificate, or Azure Trusted Signing) | SmartScreen warns "unknown publisher" | Certificate per year, or Azure Trusted Signing per month |
| Linux | Nothing required | — | — |

The sidecars (`paprika`, `paprika-render`) are inside the bundle and must be signed with it. Tauri signs `externalBin` on macOS as part of the bundle. All of this is a cost and an account decision for the maintainer; the first releases can ship unsigned, marked as such.

## CI build

A `release-desktop.yml` on tag push (manual release, as today), with a matrix:

| Runner | Targets | Notes |
| --- | --- | --- |
| `ubuntu-22.04` | `.deb`, `.AppImage` (x64) | Build on the oldest glibc to support; `libwebkit2gtk-4.1-dev` and friends from apt |
| `macos-latest` | `.dmg`/`.app` (arm64; `universal-apple-darwin` if Intel is wanted) | `paprika-render` needs both arches for universal |
| `windows-latest` | `.msi` / NSIS `.exe` (x64) | WebView2 bootstrapper by default |

Each job: `pnpm build` (web app), `prepare.mjs` (Go sidecar for the target), `cargo build` of `paprika-render`, then `tauri-apps/tauri-action`. Go cross-compiles in seconds; the Rust parts are the slow part (the shell took 2m26s cold here; `paprika-render` is heavier). Pull requests should only build the Linux bundle when `apps/desktop/**` changes, as the other jobs are selected by `ci-plan.mjs`.

## Size

| Item | Size |
| --- | --- |
| Tauri shell (`paprika-desktop`, release, LTO, stripped) | 3.6 MB |
| `paprika` sidecar (Go, `-s -w`) | 51.4 MB |
| Web app (`apps/web/dist/client`, without WASM) | 2.5 MB |
| `.deb` (compressed) | 22.2 MiB |
| AppImage (with WebKitGTK and GStreamer) | 95.3 MiB |

`paprika-render` and the WASM renderer will add to that; the Go binary is the bulk and is the same one the Docker image carries.

## Next steps

If ADR 0017 is accepted, in this order:

1. `paprika serve --exit-with-stdin` and graceful exit from the shell (F2).
2. Skip View Transitions on WebKitGTK; reproduce F1 on a real GPU and report upstream (F1).
3. Bundle `paprika-render` (and `paprika-sync`) (F3).
4. `install = desktop` in the update notice, then `tauri-plugin-updater` (F5).
5. Design first: splash, "Connect an agent" with the real MCP URL, desktop menu and about/update (F4). Drawn in Paprika before any code.
6. Playwright `webkit` project for the parity and E2E suites.
7. `release-desktop.yml` with Linux first, then macOS and Windows once the signing decision is made.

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
