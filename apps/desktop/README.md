🇺🇸 English | [🇧🇷 Português](README.pt-BR.md)

# Paprika desktop (prototype)

A Tauri 2 shell that starts the `paprika` Go server as a sidecar and opens the web app in a window. This is the prototype from the [desktop spike](../../docs/en-US/research/desktop-tauri.md); the decision is [ADR 0017](../../docs/en-US/adr/0017-desktop-app-tauri.md) (Proposed). It is not part of the pnpm workspace or `pnpm build`; CI builds it only at a release.

## Build (Linux)

Local packaging is how the app is tested between releases: `pnpm desktop:package` from the repository root runs the steps below. CI builds it only at a release (`.github/workflows/release-desktop.yml`: the release PR and the tag).

Needs Go, Rust and the WebKitGTK headers (`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libssl-dev`).

```sh
pnpm build
node apps/desktop/scripts/prepare.mjs
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
```

`GO` and `RUSTC` override the tools `prepare.mjs` runs. The bundles land in `src-tauri/target/release/bundle/`. `pnpm dlx @tauri-apps/cli@2.13.0 dev` runs it without bundling.

## Runtime

- Data: `paprika.db` in the app data folder (`~/.local/share/org.paprikaspice.desktop/` on Linux).
- Port 4777 when free, else a free port; the MCP URL is written to `mcp-url.txt` in the same folder.
- `PAPRIKA_DESKTOP_PATH=/w/<id>` opens a workspace directly.

- The server runs with `--exit-on-stdin-close`: it shuts down cleanly when the shell exits or dies.
- Access token (PAP-A-178): the shell keeps a random token in `access-token` (mode 0600) in the app data folder, hands it to the server on the first line of stdin (`--token-stdin`) and opens the window with `?token=`, so `/api`, `/ws`, `/mcp` and the app need it. Agents send `Authorization: Bearer <contents of access-token>`.
- On Linux without a DRM render node (or with `LIBGL_ALWAYS_SOFTWARE=1`) the window opens with `?transition=simple`, the open transition without View Transitions (F1 in the spike).

Known gaps (F3–F5 in the spike): no `paprika-render` bundled, no updater, no UI for the MCP URL.
