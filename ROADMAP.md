🇺🇸 English | [🇧🇷 Português](docs/pt-BR/ROADMAP.md)

# Roadmap

Where Paprika is going, in three horizons. This page is the short version: every line points to the [backlog](docs/en-US/backlog.md), which holds the scope, the slices and the status. Releases are cut by hand, only with the maintainer's ok, so there are no dates here. Last revised on 2026-12-11. The same items are on the [Paprika roadmap project](https://github.com/users/leonardo-moraes360/projects/1), with a Roadmap view.

## Now: releasing 1.0

Feature work paused on 2026-12-09 until 1.0 (the maintainer's call). The [1.0 gate](docs/en-US/backlog.md#priority-order-10-gate-2026-12-09) closed on 2026-12-11, with every item below done; what changed is in the [changelog](CHANGELOG.md). Feature work resumes with **Next** once 1.0 is out. The gate was:

- **Rendering parity:** accelerated canvases match the CPU reference on a real GPU (PAP-A-196), and DOM × vello match at fractional zoom (PAP-A-105).
- **Bugs that bite today:** the first login setup through the Docker image (PAP-A-197) and history steps left after a re-import (PAP-A-056).
- **The MCP contract, once:** the cleanups saved for the next breaking version land before 1.0, with a stability policy for 1.x (PAP-A-204..209, [backlog, Q](docs/en-US/backlog.md#q-from-the-agent-feedback-log-2026-11-22)).
- **Trustworthy CI:** the flaky E2E fixed (PAP-A-198, PAP-A-092).
- **Decisions on paper:** ADR 0021 accepted (PAP-A-177), and the gap it found: the publisher key in the keystore and in the backup (PAP-A-211).
- **Reach:** single-letter shortcuts can be turned off (WCAG 2.1.4, PAP-A-199), and an arm64 image (PAP-A-200).

## Next (after 1.0)

- **Adversarial visual verification:** prove with numbers that each app screen matches its approved board, in light and dark (PAP-A-150..152).
- **Fonts in exports:** fonts as workspace assets, `@font-face` in code exports, embedded subsets in SVG and PDF (PAP-A-154..156).
- **Chat on the canvas:** a workspace channel shared by people and the agents connected through the MCP; no model or API key inside Paprika (PAP-A-157..159).
- **Write cost:** what is left of the server write cost (PAP-A-060).

## Later

- **Desktop app and updates:** the Tauri app (ADR 0017, accepted) with a signed updater and rollback ([section AH](docs/en-US/backlog.md#ah-desktop-app-with-tauri-2026-12-03), PAP-A-161).
- **Motion:** motion tokens and animations in the app interface, with reduced motion respected (PAP-A-162..164).
- **Team mode for the new features:** libraries and chat over team sync (PAP-A-149, PAP-A-160).
- **Everything else marked P3** in the [backlog](docs/en-US/backlog.md): overview leftovers, MCP ergonomics, performance, style, typography and pixel art follow-ups.

## How this page changes

The order comes from the [backlog's priority order](docs/en-US/backlog.md#priority-order-10-gate-2026-12-09). When the backlog is reprioritized, this page changes in the same pull request, and the project's items are updated to match. Ideas and bugs go through [issues](https://github.com/leonardo-moraes360/paprika/issues/new/choose).
