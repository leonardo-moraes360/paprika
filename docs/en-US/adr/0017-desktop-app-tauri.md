🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0017-app-desktop-tauri.md)

# ADR 0017: Desktop app: a Tauri shell around the Go server as a sidecar

- **Status:** Accepted (2026-12-05, PAP-A-135)
- **Date:** 2026-12-03
- **Spike:** [desktop app with Tauri](../research/desktop-tauri.md)
- **Code today:** `apps/desktop/` (prototype), `server/cmd/paprika/main.go` (`webRoot`), `server/internal/render/render.go` (finds `paprika-render`), `server/internal/server/updatecheck.go` (`detectInstall`)

## Context

Paprika runs as the `paprika` binary (Go, SQLite, MCP over HTTP and stdio) serving the web app, or as a Docker image.
Both ask the user to start a server and open a browser. A desktop app would give a double-click install, a window of its own and an always-known MCP address for local agents.

Constraints:

- One server implementation (ADR 0001). The desktop app must not fork it.
- The canvas renders in the DOM or with the WASM renderer on WebGPU or on the CPU (ADR 0002). Parity is tested on Chromium.
- Releases are manual, with the maintainer's explicit go-ahead.

## Options

1. **Tauri 2 shell + `paprika` as a sidecar.** System webview, a small Rust shell, the same Go binary started as a child process.
2. **Electron + `paprika` as a child process.** Bundled Chromium: WebGPU and the same engine as the tests, at ~110–150 MiB more per install.
3. **Wails.** Go shell, server in-process, same system webviews as Tauri.
4. **No shell.** Keep `paprika serve` plus the browser; at most an installable PWA.

## Decision (proposed)

Option 1.

- The shell starts `paprika serve` with the database in the app data folder, port 4777 when free (else a free port), and the bundled web app. It points the window at the server's URL. No IPC; the web app only reads the `?transition=` flag.
- `paprika-render` (and `paprika-sync` for team mode) ship as more sidecars next to `paprika`, where the server already looks for them.
- The server exits when the shell dies (`paprika serve --exit-on-stdin-close`), and the shell asks for a clean exit by closing stdin. Both are in place since the spike.
- Updates use `tauri-plugin-updater` with its own signing key, stable and beta manifests and a staged-rollout percentage, as static files on the site. The server's opt-in update notice reports `install = desktop` and hands off to it.
- Distribution starts with GitHub Releases and a download page; Homebrew and winget follow once builds are signed. App stores are out.
- Docker and the plain binary stay as they are.

## Consequences

- **Webview differences.** WebKitGTK (Linux) has no WebGPU, and WKWebView has it only from macOS 26. The canvas falls back to the CPU or the DOM there. WebKit becomes a target for the parity and E2E suites (Playwright `webkit` project).
- **A crash in the webview takes the whole app down.** The spike hit one in WebKitGTK on View Transitions (F1), now avoided by the open transition flag (`auto`/`view`/`simple`). The web app must feature-check WebKit paths that Chromium never exercised.
- **Signing costs.** macOS notarization needs an Apple Developer account (99 USD/year); Windows without Authenticode shows a SmartScreen warning. Unsigned early builds are possible but must say so.
- **CI.** A tag-triggered `release-desktop.yml` matrix (Linux x64 and arm64, macOS universal, Windows x64). Go cross-compiles; the Rust parts build natively per runner and dominate the time.
- **Performance.** Startup, memory, shutdown and bundle size get their own desktop perf script; canvas frame times run on a Playwright `webkit` project.
- **Size.** About 22 MiB as a `.deb`, about 95 MiB as an AppImage, mostly the Go binary and, for AppImage, WebKitGTK.
- **If WebKit parity proves too costly,** option 2 (Electron) keeps every other part of this decision: the sidecar, the data folder, the updater flow and the CI matrix.
