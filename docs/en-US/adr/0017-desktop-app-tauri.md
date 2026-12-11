🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0017-app-desktop-tauri.md)

# ADR 0017: Desktop app with a Tauri shell and Go sidecar

- Status: Accepted (2026-12-05, PAP-A-135)
- Date: 2026-12-03
- Spike: [desktop app with Tauri](../research/desktop-tauri.md)
- Code today: `apps/desktop/` (prototype), `server/cmd/paprika/main.go` (`webRoot`), `server/internal/render/render.go` (finds `paprika-render`), `server/internal/server/updatecheck.go` (`detectInstall`)

## Context

Today, Paprika runs either as the `paprika` binary (Go, SQLite, MCP over HTTP and stdio) serving the web app, or as a Docker image. Both setups require the user to start a server and open a browser. A desktop app gives a double-click install, its own window, and an always-known MCP address for local agents.

### Constraints

- One server implementation (ADR 0001): the desktop app must not fork it.
- The canvas renders in the DOM or with the WASM renderer on WebGPU or the CPU (ADR 0002), with parity tested on Chromium.
- Releases stay manual and require the maintainer's explicit go-ahead.

## Options

| Option | Runtime and server | Webview and tradeoffs |
| --- | --- | --- |
| 1. Tauri 2 shell + `paprika` sidecar | Small Rust shell that starts the `paprika` Go binary as a child process | Uses the system webview |
| 2. Electron + `paprika` child process | Electron shell that starts `paprika` as a child process | Bundles Chromium (WebGPU and the same engine as the tests), adding ~110 to 150 MiB per install |
| 3. Wails | Go shell with the server running in-process | Uses the same system webviews as Tauri |
| 4. No shell | Keep `paprika serve` with the browser | At most an installable PWA |

## Decision

Use option 1: a Tauri 2 shell running `paprika` as a sidecar. Docker and the standalone binary stay as they are.

### Sidecar and lifecycle

- The shell starts `paprika serve` with the database in the app data folder, port 4777 when free (otherwise another free port), and the bundled web app.
- The window loads the server's URL directly. There is no IPC; the web app only reads the `?transition=` flag.
- `paprika-render` (and `paprika-sync` for team mode) ship as additional sidecars next to `paprika`, where the server already looks for them.
- The server exits if the shell dies (`paprika serve --exit-on-stdin-close`), and the shell requests a clean exit by closing stdin. Both have been in place since the spike.

### Updates and distribution

- Updates use `tauri-plugin-updater` with its own signing key, stable and beta manifests, and a staged-rollout percentage, hosted as static files on the site.
- The server's opt-in update notice reports `install = desktop` and hands off to the Tauri updater.
- Distribution starts with GitHub Releases and a download page. Homebrew and winget follow once builds are signed. App stores are out of scope.

## Consequences

### Webview and WebKit parity

WebKitGTK on Linux has no WebGPU, and WKWebView has it only from macOS 26 onward. On systems without WebGPU, the canvas falls back to CPU or DOM rendering. WebKit becomes a target for the parity and E2E suites in a Playwright `webkit` project.

A crash in the webview takes the whole app down. The spike hit a WebKitGTK crash on View Transitions (F1), which the open transition flag (`auto`/`view`/`simple`) now avoids. The web app must feature-check WebKit paths that Chromium never exercises.

If WebKit parity turns out to be too costly, switching to option 2 (Electron) keeps every other part of this decision: the sidecar, the data folder, the updater flow, and the CI matrix.

### Signing and CI

macOS notarization requires an Apple Developer account (99 USD/year). On Windows, builds without Authenticode trigger a SmartScreen warning. Early unsigned builds are fine as long as they state that they are unsigned.

A tag-triggered `release-desktop.yml` workflow builds a matrix of Linux x64 and arm64, macOS universal, and Windows x64. Go cross-compiles, while the Rust parts build natively on each runner and take most of the CI time.

### Performance and bundle size

Startup, memory, shutdown, and bundle size get their own desktop perf script. Canvas frame times run in a Playwright `webkit` project.

Bundle size is about 22 MiB as a `.deb` and about 95 MiB as an AppImage. Most of that size is the Go binary, plus WebKitGTK inside the AppImage.
