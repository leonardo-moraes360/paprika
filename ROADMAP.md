🇺🇸 English | [🇧🇷 Português](docs/pt-BR/ROADMAP.md)

# Roadmap

Where Paprika is going, in three horizons. This page is the short version: every line points to the [backlog](docs/en-US/backlog.md), which holds the scope, the slices and the status. Releases are cut by hand, only with the maintainer's ok, so there are no dates here. Last revised on 2026-12-12. The same items are on the [Paprika roadmap project](https://github.com/users/leonardo-moraes360/projects/1), with a Roadmap view.

## Now: 1.x navigation and quality (non-breaking)

`v1.1.0` shipped on 2026-12-12 with the post-1.0 security hardening waves, WASM parity follow-ups (PAP-A-201, PAP-A-202), publisher key rotation with login (PAP-A-212), and the "Connect your agent" panel (see the [changelog](CHANGELOG.md)). Work continues on 1.x-compatible (non-breaking) slices in the [post-1.0 priority order](docs/en-US/backlog.md#priority-order-post-10-2026-12-11):

- **Canvas page and layer search:** fast filter/search bar in the editor's left panel covering Pages and Layers (PAP-A-213).
- **Adversarial visual verification:** prove with numbers that each app screen matches its approved board, in light and dark (PAP-A-150..152).

## Next (1.x)

- **Fonts in exports:** fonts as workspace assets, `@font-face` in code exports, embedded subsets in SVG and PDF (PAP-A-154..156).
- **Chat on the canvas:** a workspace channel shared by people and the agents connected through the MCP; no model or API key inside Paprika (PAP-A-157..159).
- **Write cost:** what is left of the server write cost that fits within 1.x compatibility (PAP-A-060).

## Later

- **Desktop app and updates:** the Tauri app (ADR 0017, accepted) with bundled sidecars, a signed updater and rollback ([section AH](docs/en-US/backlog.md#ah-desktop-app-with-tauri-2026-12-03), PAP-A-161).
- **Motion:** motion tokens and animations in the app interface, with reduced motion respected (PAP-A-162..164).
- **Team mode for the new features:** chat over team sync (PAP-A-160; libraries shipped in PAP-A-149).
- **Everything else marked P3** in the [backlog](docs/en-US/backlog.md): overview leftovers, MCP ergonomics, performance, style, typography and pixel art follow-ups.

## How this page changes

The order comes from the [backlog's priority order](docs/en-US/backlog.md#priority-order-post-10-2026-12-11). When the backlog is reprioritized, this page changes in the same pull request, and the project's items are updated to match. Ideas and bugs go through [issues](https://github.com/paprikaoss/paprika/issues/new/choose).
