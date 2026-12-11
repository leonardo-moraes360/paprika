🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/desktop-tauri.md)

# Spike: a Paprika desktop app with Tauri

Requested by the maintainer on 2026-12-03: evaluate a desktop app for Paprika built with [Tauri 2](https://v2.tauri.app/). This spike compares ways to package the Go server, checks each system webview against the canvas (DOM, WASM on the CPU, and WASM on WebGPU), reviews MCP access for local agents, updates, code signing, bundle size, and multi-platform CI builds, and includes a minimal prototype in `apps/desktop/`.

The proposed decision is recorded in [ADR 0017](../adr/0017-desktop-app-tauri.md) (Accepted).

Baseline: `main` at `78b712d`, Tauri CLI 2.13.0 (released 2026-11-28), WebKitGTK 2.52.6 on Ubuntu 24.04.

## Summary

A 3.6 MB Rust shell starts the `paprika` binary as a sidecar, waits for its `canvas:` line on stderr, and points the window at `http://127.0.0.1:<port>`. The web app, WebSocket layer, and MCP over HTTP work without modification. The Linux `.deb` is 22.2 MiB, while the AppImage is 95.3 MiB because it bundles WebKitGTK and GStreamer.

System webviews are the main technical constraint:

- WebView2 on Windows uses Chromium, so WebGPU works.
- WKWebView on macOS supports WebGPU starting in macOS 26 (Tahoe).
- WebKitGTK on Linux has no WebGPU, so the canvas falls back to WASM on the CPU or to the DOM.

Paprika's existing renderer fallback handles these differences, though renderer parity is currently tested only on Chromium. Shipping on Tauri makes WebKit a new target for the visual test suite.

The prototype uncovered two blockers, both fixed in the same PR: WebKitGTK crashed the entire app during the overview-to-canvas View Transition (now switched to a GPU-free transition when no GPU is present), and the sidecar kept running after a shell crash (now handled by `paprika serve --exit-on-stdin-close` and graceful shutdown).

Recommendation: move ahead with Tauri and the Go binary as a sidecar, following [Next steps](#next-steps). Keep Docker and the standalone binary unchanged. Electron remains the fallback if WebKit parity becomes too expensive to maintain.

## What the prototype does

The prototype lives in `apps/desktop/` with no `package.json`, so it stays outside the pnpm workspace. Local packaging runs via `pnpm desktop:package`, and CI builds it only for releases.

| Piece | Role |
| --- | --- |
| `scripts/prepare.mjs` | Cross-compiles `server/cmd/paprika` (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) to `src-tauri/binaries/paprika-<target-triple>`, matching the naming Tauri's `externalBin` expects. Go can build every OS and architecture from one machine because SQLite is pure Go (`ncruces/go-sqlite3`). |
| `src-tauri/tauri.conf.json` | Defines a single window, declares `externalBin: binaries/paprika`, bundles `apps/web/dist/client` as the `web/` resource, starts on `splash/index.html`, and targets `.deb` and AppImage. |
| `src-tauri/src/main.rs` | Manages server port selection, sidecar startup, software-rendering detection, navigation, and shutdown. |

The shell uses no IPC and no Tauri plugins. It launches the server through `std::process::Command` instead of `tauri-plugin-shell`, avoiding extra capability rules and a JS API the app does not use. Two small changes outside `apps/desktop/` came out of the findings: the transition mode flag in `apps/web` (F1) and graceful shutdown in `server` (F2).

### Shell lifecycle (`src-tauri/src/main.rs`)

1. Picks port `4777` when free, or `0` otherwise.
2. Starts `paprika serve --exit-on-stdin-close --db <app data>/paprika.db --port … --web <resources>/web` with an open stdin pipe.
3. Reads stderr until `[paprika] canvas: <url>` appears and writes the URL to `<app data>/mcp-url.txt`.
4. Navigates the window to that URL, appending `?transition=simple` when software rendering is detected (Linux without a `/dev/dri/renderD*` node, or `LIBGL_ALWAYS_SOFTWARE=1`) and `?transition=auto` otherwise. Setting `PAPRIKA_DESKTOP_PATH=/w/<id>` opens a workspace directly.
5. On exit, closes the stdin pipe, waits up to 7 s, and kills the sidecar only if it has not stopped.

### How it was checked (Linux, in the cloud container)

```sh
pnpm build                                           # web app + Go
node apps/desktop/scripts/prepare.mjs                # sidecar
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
dpkg -i target/release/bundle/deb/Paprika_0.0.1_amd64.deb
DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 paprika-desktop   # under Xvfb
```

- The process tree was `paprika-desktop` with child processes `WebKitWebProcess`, `WebKitNetworkProcess`, and `paprika serve --db ~/.local/share/org.paprikaspice.desktop/paprika.db --port 4777 …`.
- Over MCP HTTP, `initialize` returned `serverInfo.version = 0.0.0-desktop`, and `tools/list` returned 79 tools.
- Calling `import_html` via `curl` created a frame. Launching with `PAPRIKA_DESKTOP_PATH=/w/<id>` displayed it in the DOM renderer.
- The WASM renderer was not built in this run (no `wasm-bindgen-cli`), so WASM on WebKitGTK was not tested.

## Findings

### F1. WebKitGTK crashes on the open transition (blocker on Linux)

Clicking a workspace card in the overview killed the whole app with exit code 139 (`SIGSEGV` in `libwebkit2gtk-4.1.so.0`, called from a JavaScriptCore timer on the UI thread). Opening `/w/<id>` directly worked, and removing `document.startViewTransition` with an injected script let the same click succeed. That traced the crash to WebKitGTK's View Transitions path ([PR #288](https://github.com/paprikaoss/paprika/pull/288)).

This happened under Xvfb with software GL (`llvmpipe`, no DRI3), and `WEBKIT_DISABLE_COMPOSITING_MODE=1` did not prevent it. It still needs to be reproduced on a Linux desktop with a GPU before reporting upstream to WebKit. Either way, a crash in the webview takes down the entire desktop app, unlike a single browser tab.

#### Fix in this PR

The overview-to-canvas transition now supports a mode flag in `apps/web/src/overview/open-transition-mode.ts`:

| Flag | Behavior |
| --- | --- |
| `view` | Existing View Transitions (card to canvas, pattern to canvas growing out of the card). |
| `simple` | No View Transitions. A document loaded within 300 ms opens immediately; slower loads show the same brand pattern (a CSS opacity animation with no snapshots) until the route replaces it. Nothing new is drawn, so no design step is required. |
| `auto` (default) | Uses `view` with hardware graphics and `simple` without. Hardware graphics means WebGPU, or a WebGL context without `failIfMajorPerformanceCaveat` whose renderer is not a known software rasterizer (such as `llvmpipe` or `SwiftShader`). |

Passing `?transition=auto|view|simple` sets the mode and persists it in local storage (`paprika.open-transition`), so a shell only needs to pass it once.

WebKit masks the WebGL renderer string: WebKitGTK on `llvmpipe` reports `Apple GPU` with no performance caveat, so the page cannot detect software rendering there. On Linux, the desktop shell handles the check instead, passing `?transition=simple` when there is no DRM render node or when `LIBGL_ALWAYS_SOFTWARE=1`. Under Xvfb, the click that previously crashed now opens the canvas, both with `auto` from the shell and with `?transition=simple`.

### F2. The sidecar outlives a crashed shell (blocker)

After the F1 crash, `paprika serve` kept running with PID 1 as its parent and held port 4777. The next app launch fell back to a random port against the same database, because Tauri's `RunEvent::Exit` handler runs only on a clean exit.

#### Fix in this PR

- `paprika serve --exit-on-stdin-close` exits when stdin closes. The OS closes the pipe whenever the parent dies, including `SIGKILL`, on Linux, macOS, and Windows. The shell keeps the pipe open and, on a normal exit, closes it and waits up to 7 s before killing the child.
- Graceful shutdown now applies to every `serve` run, with or without the flag. `SIGINT`, `SIGTERM`, or stdin EOF stops new connections, gives open HTTP requests (such as an in-flight MCP tool call) up to 5 s via `http.Server.Shutdown`, and then closes the team sidecar, `paprika-render`, and SQLite (checkpointing the WAL). A second signal still kills immediately. The server logs `encerrando…` and `encerrado`.
- Testing turned up a pipe trap: when the parent dies, the server's stderr pipe breaks too, and Go terminates a process with `SIGPIPE` on the first write to a broken fd 2 (the `encerrando…` log line). With `--exit-on-stdin-close`, the server ignores `SIGPIPE` so the write fails quietly and shutdown finishes. `TestServeExitsCleanlyWhenParentPipesClose` reproduces this and fails with `signal: broken pipe` without the fix.
- Verified in the app: both `kill -9` and `kill -TERM` on the shell left no running `paprika` process and no `paprika.db-wal` file, confirming the WAL checkpointed.

### F3. Screenshots need `paprika-render` bundled

The prototype bundles only `paprika`, so `render_screenshot` and raster exports returned `screenshot unavailable`. Because the server already looks for `paprika-render` next to its own binary (ADR 0012), the fix is to add a second `externalBin` (`binaries/paprika-render`), built natively per target with `cargo build --release --features server --bin paprika-render`. Team mode requires `paprika-sync` bundled the same way.

### F4. Port 4777 and the Docker install

The maintainer's existing setup runs in Docker on port 4777. When that port is occupied, the desktop app picks a random port and uses its own database, leaving two Paprika instances running side by side while agents pointed at `:4777` keep talking to Docker. The prototype writes the active URL to `<app data>/mcp-url.txt`, and the finished app needs a visible way to expose it in the UI (see [MCP for agents](#mcp-for-agents)).

### F5. Install kind for the update notice

`detectInstall` currently reports `source` for the desktop app. The update notice needs a `desktop` install kind so the dialog points to the app's built-in updater instead of `git pull` or `compose pull`. The shell already sets `PAPRIKA_INSTALL=desktop`, which the server ignores for now.

## Options for the shell

| | Tauri 2 + Go sidecar (prototype) | Electron + Go child process | Wails (Go) | No shell: `paprika serve` + browser |
| --- | --- | --- | --- | --- |
| Engine | System webview | Bundled Chromium | System webview | User's browser |
| WebGPU | Windows yes; macOS 26+; Linux no | Yes, everywhere Chromium has it | Same as Tauri | Depends on the browser |
| Parity with today's tests | New target (WebKit) | Same engine as Playwright | New target (WebKit) | Already tested on Chromium |
| Install size (Linux) | 22 MiB `.deb`, 95 MiB AppImage | ~110 to 150 MiB more (Chromium) | Similar to Tauri | 0 (binary only) |
| Language of the shell | Rust (already in the repo: `crates/render`, `crates/sync`) | JS/TS | Go (server could be in-process) | — |
| Updater | `tauri-plugin-updater` (signed, `latest.json`) | `electron-updater` | Own | Existing notice |
| Native menus, tray, deep links, file associations | Plugins | Built in | Partial | No |

Tauri also has a Chromium (CEF) runtime in development. It would close the WebGPU and renderer parity gaps while keeping the same shell, but it is unstable and was not evaluated here.

### Why the Go binary stays a sidecar

Keeping `paprika` as a sidecar instead of linking it into the Rust shell avoids duplicating infrastructure. It stays the exact same binary used by Docker and the CLI, already locates its web root and `paprika-render` beside itself, and lets `paprika mcp` (stdio) run as a second process against the same database.

Linking Go into Rust as a `c-archive` would introduce cgo, a separate C toolchain per target, and a second release path for the same server code. Wails could host the server in-process, but it uses the same system webviews as Tauri with a younger ecosystem.

## Webviews and the canvas

| OS | Webview | WebGPU | Canvas in the app |
| --- | --- | --- | --- |
| Windows 10/11 | WebView2 (Chromium, evergreen) | Yes (Chromium 113+; ARM64 behind a flag) | WASM on WebGPU, as in Chrome |
| macOS 26+ | WKWebView | Yes, on by default | WASM on WebGPU; Safari/WebKit parity untested |
| macOS ≤ 15 | WKWebView | No (the Safari flag does not reach WKWebView) | WASM on the CPU or DOM |
| Linux | WebKitGTK 4.1 | No (Tauri docs: "not supported directly … for webkitgtk") | WASM on the CPU or DOM |

Consequences for the canvas:

- The renderer menu already falls back from `gpu` to `cpu` to `dom` when a backend fails, so the app opens on every platform. The default renderer on WebKit should be `dom` or `cpu`, chosen from the rule-3 parity suite results.
- `wasm.e2e.test.ts` and the visual tests run only on Chromium today. Playwright ships a WebKit build, so adding a `webkit` project to the parity and E2E suites is the lowest-cost way to make WebKit a tested target before release.
- WebKitGTK and WKWebView differ from Chromium in fonts and text metrics. Text sized with `hug` relies on the core's metrics, while the DOM paints with the engine's fonts.

## MCP for agents

### HTTP

The server binds `127.0.0.1:4777` whenever the port is free. The app should display the active MCP URL with a copy button (building on the existing "MCP at /mcp" status) and include a "Connect an agent" view using the snippets from `docs/en-US/connect-agent.md`, populated with the actual port.

### stdio

On Linux, the `.deb` installs the sidecar at `/usr/bin/paprika`, so `paprika mcp --db ~/.local/share/org.paprikaspice.desktop/paprika.db` works with no extra setup. On macOS the binary lives inside `Paprika.app/Contents/MacOS/paprika`, and on Windows next to `Paprika.exe`. The app should either add it to `PATH` on request or print the absolute path in the setup snippet.

### Security

Authentication matches the current server behavior: no token on loopback (covered by ADR 0015 step 1). Because a desktop app keeps the server running whenever the window is open, generating a default per-install `PAPRIKA_MCP_TOKEN` and embedding it in the snippets is worth considering.

## Updates and rollout

### Update flow

1. Detection: the server's update check (opt-in, off by default) stays the single source for checking new versions, so nothing leaves the machine while it is turned off. With `install = desktop` (F5), the dialog shows an "Update" action instead of `compose pull` or `git pull`.
2. Download and verification: `tauri-plugin-updater` reads `latest.json` (version, notes, date, plus one URL and minisign signature per platform), downloads the bundle, and verifies the signature against the public key in `tauri.conf.json` before installing. That key is separate from OS code signing; its private half lives only in the release workflow secrets.
3. Installation: Windows (NSIS/MSI) and macOS (`.app.tar.gz`) update in place. On Linux, only the AppImage self-updates; `.deb` users update through their package manager or by downloading a new package.

### Rollout controls

| Level | Mechanism | When to use |
| --- | --- | --- |
| Channels | Two manifests: `stable/latest.json` (stable tags only) and `beta/latest.json` (includes pre-releases). The shell selects the endpoint at runtime (`updater_builder().endpoints(…)`) from a "Beta updates" preference. | From the first release |
| Staged rollout | `latest.json` carries a `rollout` percentage (an extra field the updater ignores). The shell hashes a random install ID (created once, stored in the app data folder, never sent) into a bucket from 0 to 99 and offers the update only when the bucket is below the percentage. Raising the percentage takes a commit to the manifest without rebuilding. | Once there are users outside the maintainer |
| Pause | Set `rollout` to `0`, or point the manifest back to the previous version. | When a bad release is found |
| Roll back | Ship a higher patch version with the fix or revert. Downgrades stay disabled (the updater only moves forward), so an older binary never opens a database migrated by a bad release (ADR 0014 migrations only go up). | Always |

Because the manifests are static files, they can live on GitHub Pages next to the site (`paprikaspice.org/desktop/stable/latest.json`) or as release assets. Hosting them on the site is cleaner because changing `rollout` does not require modifying a release. Releases remain manual: the workflow runs on the tag pushed by the maintainer, writes the manifests with `rollout: 0`, and the maintainer raises the percentage afterward.

## Distribution channels

| Channel | OS | Effort | Notes |
| --- | --- | --- | --- |
| GitHub Releases | All | Low (`tauri-action` uploads) | Primary source: bundles, `SHA256SUMS`, updater signatures. Every other channel points here. |
| Download page on paprikaspice.org | All | Low | Detects the OS, links the right asset, shows the checksum. Needs a page in `apps/site` (design first). |
| Homebrew cask (own tap, `leonardo-moraes360/tap`) | macOS | Low | `brew install --cask paprika`; move to the official tap later once there are users. Needs signed and notarized builds. |
| winget | Windows | Medium | A manifest PR to `microsoft/winget-pkgs` per release (automatable). Unsigned installers are accepted, though SmartScreen still warns. |
| Scoop bucket | Windows | Low | For developers; portable install. |
| Flathub | Linux | Medium-high | GNOME runtime brings WebKitGTK; the sidecar needs `--share=network` for the localhost server and, for MCP stdio, a host-side `paprika` binary, because agents outside the sandbox cannot run the one inside. |
| AUR | Linux | Low (community) | Usually maintained by users from the `.deb` or AppImage. |
| Mac App Store, Microsoft Store | — | High | Sandboxing conflicts with running a local server for external agents and shipping sidecars. Not recommended. |
| Docker image | — | Already exists | Stays the server-only channel (headless, teams, CI). |

Start with GitHub Releases and the download page. Add the Homebrew tap and winget once builds are signed.

## Signing and notarization

| OS | Needed | Without it | Cost |
| --- | --- | --- | --- |
| macOS | Developer ID Application certificate + notarization (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` or an API key) | Gatekeeper blocks the app (the user has to allow it in System Settings) | Apple Developer Program, 99 USD/year |
| Windows | Authenticode (OV/EV certificate, or Azure Trusted Signing) | SmartScreen warns "unknown publisher" | Certificate per year, or Azure Trusted Signing per month |
| Linux | Nothing required | — | — |

The sidecars (`paprika`, `paprika-render`) sit inside the bundle and must be signed along with it. Tauri signs `externalBin` on macOS as part of the bundle. Signing is a cost and account decision for the maintainer, so early releases can ship unsigned and be marked accordingly.

## Cross build: Windows, Linux and macOS

### Build components

| Piece | Tool | Cross-compiles? | Notes |
| --- | --- | --- | --- |
| Web app | `pnpm build` | Yes (platform-free) | Built once and shared across every job as an artifact. |
| `paprika` | Go, `CGO_ENABLED=0` | Yes, from any runner | `prepare.mjs` maps the Rust triple to `GOOS`/`GOARCH`; checked here for `linux/amd64`, `windows/amd64`, and `darwin/amd64`. |
| `paprika-render`, `paprika-sync` | Cargo | Natively per runner | wgpu/vello and Iroh pull platform crates; cross-compiling them is not worth it while hosted runners exist for each OS. |
| Shell + bundle | `tauri-action` | Natively per runner | Bundling needs OS tools (`dpkg`/`appimagetool`, `hdiutil`/`codesign`/`notarytool`, NSIS/WiX/`signtool`). |

### CI matrix

This spike added `release-desktop.yml` with only the Linux row (triggered on the release PR, tag, and `workflow_dispatch`; uploads an artifact without publishing). The full release matrix is:

| Runner | Rust target | Bundles | Signing |
| --- | --- | --- | --- |
| `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | `.deb`, `.AppImage`, `.rpm` | AppImage updater signature; optional GPG on `SHA256SUMS` |
| `ubuntu-22.04-arm` | `aarch64-unknown-linux-gnu` | same | same |
| `macos-latest` | `universal-apple-darwin` (arm64 + x64) | `.dmg`, `.app.tar.gz` (updater) | Developer ID + notarization |
| `windows-latest` | `x86_64-pc-windows-msvc` | NSIS `.exe`, `.msi` | Authenticode or Azure Trusted Signing |

### Platform and CI caveats

- Linux bundles only run on a glibc version at least as new as the builder's, so CI must build on the oldest Ubuntu release we support (`22.04`) instead of `ubuntu-latest`.
- For macOS universal bundles, the shell, `paprika` (two `go build` runs combined with `lipo`), and `paprika-render` (both Rust targets) must all be universal binaries, or the bundle fails on one architecture. Tauri signs `externalBin` sidecars inside the `.app`; notarization fails if any binary is unsigned or lacks the hardened runtime.
- Windows sidecars must include the `.exe` suffix (such as `paprika-x86_64-pc-windows-msvc.exe`). NSIS does not replace an unchanged-version sidecar on reinstall (Tauri #15134), so every build must increment its version.
- The Windows installer embeds the online WebView2 bootstrapper by default; switching to an offline installer adds about 130 MB. Windows 11 includes WebView2, and most Windows 10 systems do as well.
- The shell took 2m26s on a cold build. With `paprika-render` and three OSes, expect 15 to 25 min per release, making per-target `Swatinem/rust-cache` and the Go build cache important. Ordinary pull requests do not build the desktop app (maintainer's decision, 2026-12-03): `release-desktop.yml` runs only on the release PR and the tag, while `pnpm desktop:package` covers local packaging in between.
- Each OS job should run a smoke test after bundling: install the package, start headless (Xvfb on Linux), wait for `canvas:`, call MCP `initialize` and `tools/list` over HTTP, close stdin, and verify exit code 0 (matching the manual verification in this spike).

## Size

| Item | Size |
| --- | --- |
| Tauri shell (`paprika-desktop`, release, LTO, stripped) | 3.6 MB |
| `paprika` sidecar (Go, `-s -w`) | 51.4 MB |
| Web app (`apps/web/dist/client`, without WASM) | 2.5 MB |
| `.deb` (compressed) | 22.2 MiB |
| AppImage (with WebKitGTK and GStreamer) | 95.3 MiB |

`paprika-render` and the WASM renderer will add to these numbers. The Go binary accounts for most of the size and is the same binary shipped in the Docker image.

## Performance tests for the desktop app

The existing `perf` suite (rule 7) measures the server and the canvas in Chromium. The desktop app adds six measurements to track:

| What | How | Measured in this spike (Linux, Xvfb, software GL) | Proposed budget |
| --- | --- | --- | --- |
| Start to server ready | Launch to `[paprika] canvas:` on stderr, timed by the shell (`PAPRIKA_DESKTOP_TIMINGS=1` prints it) | 187 to 226 ms over 3 runs | ≤ 1 s |
| Start to overview interactive | Launch to the overview's first render after the workspaces query, reported by the app to the shell (`?perf=1`) | not measured | ≤ 2 s cold |
| Memory at idle on the overview | RSS of the shell, the webview processes, and `paprika` | shell 128 MiB, WebKitWebProcess 197 MiB, WebKitNetworkProcess 56 MiB, `paprika` 39 MiB (≈ 420 MiB, shared libraries counted per process) | report only at first; set budget after a GPU baseline |
| Shutdown | stdin closed to exit 0 | under the 5 s grace period in every run | ≤ 1 s idle, ≤ 5 s with a request in flight |
| Canvas frame times in WebKit | Existing browser scenarios in `packages/e2e/test/perf/perf.test.ts` (wheel pan/zoom p95, agent-created 200-node frame) on a Playwright `webkit` project | not run | Chromium budgets, `enforce: false` until WebKit has a baseline |
| Bundle size | Size of each bundle in the release job | `.deb` 22.2 MiB, AppImage 95.3 MiB | fail on +10% without a note |

### How to run them

Startup, memory, and shutdown require the real app. A small Node script (`apps/desktop/scripts/perf.mjs`) can install or launch the built shell (under Xvfb on Linux), read the shell's timing output, sample RSS across the process tree with `ps`/`/proc` (Windows: `Get-Process`; macOS: `ps -o rss`), and emit the same `scenario | measured | budget | status` report as `pnpm test:perf`.

Canvas benchmarks need a WebKit engine. Playwright's WebKit is close to WebKitGTK and WKWebView, though it is a different build: it catches engine-level regressions, while webview packaging issues need the actual webview. For the real webview, `tauri-driver` provides WebDriver on Linux (`WebKitWebDriver`) and Windows (Edge driver), but not on macOS.

Like the other long suites, these tests run on GitHub from a pushed branch, manually or during a release dry run, outside `pnpm check`. Hosted runners have no GPU, so CI measurements reflect the software-rendering worst case; GPU baselines come from the maintainer's machine (similar to `pnpm test:gpu`).

## Next steps

Planned order under ADR 0017:

1. Bundle `paprika-render` (and `paprika-sync`) (F3).
2. Add `install = desktop` to the update notice, then wire up `tauri-plugin-updater` with stable and beta manifests on the site (F5, [Updates and rollout](#updates-and-rollout)).
3. Design first (drawn in Paprika before writing code): splash screen, "Connect an agent" with the active MCP URL, desktop menu, about/update dialog, and the download page on the site (F4).
4. Reproduce F1 on a Linux desktop with a GPU and file a bug with WebKit; remove the shell's software check if `auto` proves safe there.
5. Add a Playwright `webkit` project for the parity, E2E, and canvas perf suites, plus `apps/desktop/scripts/perf.mjs` for startup, memory, and shutdown.
6. Expand `release-desktop.yml`: Linux first, then macOS and Windows once the signing decision is made, followed by the Homebrew tap and winget.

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
