🇺🇸 English | [🇧🇷 Português](docs/pt-BR/ROADMAP.md)

# Roadmap

Where Paprika is going, in three horizons. This page is the short version: every line points to the [backlog](docs/en-US/backlog.md), which holds the scope, the slices and the status. Releases are cut by hand, only with the maintainer's ok, so there are no dates here. Last revised on 2026-12-04. The same items are on the [Paprika roadmap project](https://github.com/users/leonardo-moraes360/projects/1), with a Roadmap view.

## Now

- **Connect your agent:** a panel with ready-made configs for each MCP client ([backlog, I](docs/en-US/backlog.md#i-agent-layer-mcp-and-cli)).
- **Design system on the canvas:** one page per workspace with tokens, components, recipes and rules, and `get_design_system` for agents (PAP-A-142, PAP-A-143).
- **Component libraries across workspaces:** publish a versioned library once, reuse it as a linked copy anywhere (PAP-A-145..147).
- **Close the access gap:** one credential on every HTTP surface, not only `/mcp`, and no exposed port without it ([ADR 0021](docs/en-US/adr/0021-account-keys-backups.md), proposed; [section AK](docs/en-US/backlog.md#ak-account-access-encryption-and-backups-2026-12-04), PAP-A-178).

## Next

- **Adversarial visual verification:** prove with numbers that each app screen matches its approved board, in light and dark (PAP-A-150..152).
- **Fonts in exports:** fonts as workspace assets, `@font-face` in code exports, embedded subsets in SVG and PDF (PAP-A-154..156).
- **Chat on the canvas:** a workspace channel shared by people and the agents connected through the MCP; no model or API key inside Paprika (PAP-A-157..159).
- **Rendering parity and write cost:** DOM × vello at fractional zoom (PAP-A-105), and what is left of the server write cost (PAP-A-060).
- **Encrypted backups, profile and login:** `paprika backup` and `restore` with age to a folder or S3, restored with your password or a recovery code; the SQLite driver swap; a profile with login, recovery codes, per-agent tokens and a settings panel (PAP-A-179..185).

## Later

- **Desktop app and updates:** decide ADR 0017, then the Tauri app with a signed updater and rollback ([section AH](docs/en-US/backlog.md#ah-desktop-app-with-tauri-2026-12-03), PAP-A-161).
- **Motion:** motion tokens and animations in the app interface, with reduced motion respected (PAP-A-162..164).
- **Team mode for the new features:** libraries and chat over team sync (PAP-A-149, PAP-A-160).
- **Community and federation, the screens:** packages, federation, Explore and their MCP tools ship in 0.7.0 from the CLI, opt-in ([ADR 0020](docs/en-US/adr/0020-community-federation.md), accepted; [section AJ](docs/en-US/backlog.md#aj-community-and-federation-2026-12-04)); what is left is the federation and Explore screens in the app (with their consent) and the content policy (PAP-A-173, PAP-A-174, PAP-A-176).
- **Encryption at rest:** the database and the team folder encrypted, the migration for old images, opt-in TOTP, and "Remember on this computer" in the desktop app (PAP-A-186..189).
- **Everything else marked P3** in the [backlog](docs/en-US/backlog.md): overview leftovers, MCP ergonomics, performance, style, typography and pixel art follow-ups.

## How this page changes

The order comes from the [backlog's priority order](docs/en-US/backlog.md#priority-order-revised-2026-12-03). When the backlog is reprioritized, this page changes in the same pull request, and the project's items are updated to match. Ideas and bugs go through [issues](https://github.com/leonardo-moraes360/paprika/issues/new/choose).
