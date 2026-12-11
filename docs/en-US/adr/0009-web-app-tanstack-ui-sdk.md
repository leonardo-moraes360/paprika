🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0009-app-web-tanstack-ui-sdk.md)

# ADR 0009: The web app on TanStack Start and the UI SDK

| Field | Value |
| --- | --- |
| Status | Accepted (decided by the maintainer on 2026-11-26; shipped in #259 and #262) |
| Date | 2026-11-29 |
| Supersedes | [ADR 0005: shadcn components on Paprika's closed theme](0005-shadcn-ui.md) |
| Amends | [ADR 0003: Tailwind CSS for the canvas app UI](0003-tailwind-css.md) (Tailwind stays; Preflight is now on, and the canvas world is protected another way) |
| Code | [`apps/web/`](../../../apps/web) (`src/styles.css`, `src/components/ui/`, `src/components/frontends/`, `src/data/`, `src/adapters/`, `src/editor/`, `src/overview/`, `src/i18n/`, `vite.config.ts`), [`AGENTS.md`](../../../AGENTS.md) (rule 8), `server/internal/server/http.go` (serves `apps/web/dist/client`) |
| Backlog | PAP-A-095 (this ADR) |

## Context

ADR 0003 and ADR 0005 describe `web-legacy`, a Vite and React app with hand-rolled state, Tailwind without Preflight, and shadcn primitives copied over Radix.

On 2026-11-26, the maintainer decided to build a new app from scratch instead of migrating `web-legacy` again. It implements the interface drawn in Paprika (phases 1 to 4 of the "App · nova interface" workspace) with no code ported from the old app. It also adds a goal `web-legacy` never had: an agent must be able to operate the UI the same way a person does, with roles, names, and keyboard paths that work without a mouse.

#259 built the new `apps/web` alongside `web-legacy`. #262 switched the Go server to serve it, ported the canvas and E2E suites over, and removed `web-legacy`.

None of the architectural choices behind the new app were documented. ADR 0003 still states "no Preflight", which is outdated, and ADR 0005 describes a component layer that no longer exists.

## Decision

### TanStack Start in SPA mode

`apps/web` runs TanStack Start with `spa.enabled` in `vite.config.ts`. The build outputs static files to `apps/web/dist/client` with the app shell at `_shell.html`.

The Go server serves that directory by default (`webEntries` in `http.go`), so Paprika remains a single binary with no Node process at runtime. Routes live as files under `src/routes/` (`/` for the overview and `/w/$workspaceId` for the editor) and are typed by TanStack Router.

### Data access limited to `src/data/`

All server communication goes through `src/data/`:

- `data/api.ts` handles HTTP requests.
- `data/live/` handles the `/ws` connection. It is a React-free client created once by `LiveProvider`, read through `useLive(selector)`, and written through `useLiveActions().apply(ops, label)`. Writes settle only when the server returns `ack` or `error`; nothing applies optimistically.
- `data/query-client.ts` and `data/queries/` manage server state outside the live document with TanStack Query.
- TanStack DB is installed and allowed only inside `data/`, though nothing uses it yet.

Because a WebSocket `ack` can arrive before the delta it announces, the editor's `useApplyOps` resolves only once the page renders that version (`untilShown`). Code reading the document right after its own write always sees the updated state.

Pure functions in `src/adapters/` map server payloads to component props. `src/test/architecture.ts` blocks network calls, stores, and sockets from appearing in any other layer.

### Per-instance state and keyboard shortcuts

Shared editor state lives in a TanStack Store created per editor instance (`src/editor/editor-store.ts`). Regional state inside a complex component uses `createRegion` from `frontends/_shared`. No store, socket, or client is created at module scope.

App-wide shortcuts (undo, history, pins) use TanStack Hotkeys. Selection shortcuts live in `editor/shortcuts.ts` and fire only when focus is on the page, the stage, the layers tree, or the stage toolbar.

### Headless UI SDK components

Every interactive primitive comes from the UI SDK (`@ui-sdk/core` and `@ui-sdk/react`, vercel-labs/ui), which handles roles, focus, and keyboard behavior. Paprika uses it headless: the default stylesheet (`@ui-sdk/core/web.css`) is omitted, and neither shadcn nor Radix is used. Styling comes from Tailwind classes on Paprika's brand tokens.

Components sit in two layers:

- `src/components/ui/`: simple, render-only components. Data enters through props and events leave through callbacks. All visible text and `aria-label` attributes arrive through props, with no i18n, router, Query, or store access.
- `src/components/frontends/<name>/`: complex components (canvas, inspector, layers, overview, and similar views) that receive external state via props, emit callbacks, may use i18n and a short list of allowed libraries, and never touch the network.

`src/components/architecture.test.ts` checks both layers on every `pnpm test` run. The UI SDK skill is vendored at `.claude/skills/ui-sdk/`, and rule 8 in `AGENTS.md` defines where project rules take precedence.

### Tailwind 4 with Preflight and canvas isolation

This decision amends ADR 0003. `src/styles.css` declares the `ui-sdk` cascade layer first, imports all of Tailwind (including Preflight), and defines brand tokens in `@theme static` using `light-dark()` pairs so one set of names covers both themes.

To keep chrome styles from leaking into the user's document, the canvas world (`data-canvas-world` in `frontends/canvas/canvas.tsx`) sets `line-height: normal` and `color-scheme: light`. Each node paints from the inline styles generated by `nodeStyle`, so document rendering does not depend on page defaults.

Tests now provide the isolation guarantee that ADR 0003 previously sought by turning Preflight off:

- `canvas.test.tsx` verifies the canvas world's classes.
- `wasm.e2e` compares the DOM and WASM renderers pixel by pixel.
- Server render parity tests (`render_parity_test.go`) compare exported output against `render_screenshot`.

### Internationalization with i18next

The UI and default names follow the active language (`en` and `pt-BR` in `src/i18n/`), detected by `i18next-browser-languagedetector`, with typed keys in `i18next.d.ts`. The HTTP API remains in English.

Complex components use `frontends.<name>.*` keys with complete labels, never interpolating a noun passed in from the owner.

## Consequences

- The app uses one component vocabulary with built-in accessible behavior, so agents have roles and names to target.
- Enabling Preflight in the chrome removes the per-primitive margin and border fixes that ADR 0005 needed. In return, the canvas world must continue resetting any new inherited property set by the chrome; the canvas test and parity suites catch regressions.
- The UI SDK is pinned to a beta release (`0.1.0-beta.17`). Upgrading it requires bumping `@ui-sdk/*` and the vendored skill together (`AGENTS.md` rule 8).
- Architecture tests block shortcuts like calling `fetch` inside a component or creating a store at module scope. That boundary lets each frontend be tested with props alone.
- ADR 0005 is superseded and kept only for history. ADR 0003 stays for the reasons Tailwind was chosen, while this ADR replaces its "no Preflight" decision.
