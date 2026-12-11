🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0003-tailwind-css.md)

# ADR 0003: Tailwind CSS for the canvas app UI

> Note (2026-11): `web-legacy`, the app described here, was replaced by `apps/web` and removed from the tree. Paths to it below are historical and no longer resolve.

| Field | Details |
| --- | --- |
| Status | Accepted, amended by ADR 0005 and [ADR 0009](0009-web-app-tanstack-ui-sdk.md) (2026-11-29: `apps/web` turns Preflight on; the canvas world and the parity tests keep the document independent of the app CSS) |
| Date | 2026-11-21 (amended 2026-11-22) |
| Amended by | [ADR 0005: shadcn components on Paprika's closed theme](0005-shadcn-ui.md). The constraints below remain in place; that ADR describes how a component library works under them. |
| Code | `web-legacy/src/styles.css` (theme), `web-legacy/src/ui.ts` (shared class lists), `web-legacy/vite.config.ts` |

## Context

Two hand-written stylesheets (`styles.css` at 920 lines and `AgentCursors.css`) styled the `web-legacy` interface with global class names. They covered the workspace overview, top bar, toolbar, layer and page panels, inspector, resizable panels, selection overlays, and agent cursors. The maintainer asked to replace both stylesheets with the latest version of Tailwind CSS while keeping the existing look.

The canvas paints the user's document using inline styles from `nodeStyle`. Under architecture decision 4, that canvas rendering must match the HTML export and `render_screenshot`, both of which rely on plain browser defaults. Because of this, app CSS cannot leak into nodes inside `.world`.

## Decision

### Tailwind CSS v4 via `@tailwindcss/vite`

The app uses Tailwind CSS v4 (4.3.5) through `@tailwindcss/vite`. It drops PostCSS and `tailwind.config.js` and defines the theme in CSS with `@theme` next to the brand tokens.

### No Preflight

`styles.css` imports only `tailwindcss/theme.css` and `tailwindcss/utilities.css`, along with the small set of base rules the app already had: root font and colors, `box-sizing: border-box`, and form controls inheriting the font.

Enabling Preflight would alter browser defaults inside the canvas too:

- `line-height: 1.5` on `html`
- `max-width: 100%` on images
- `display: block` on SVG
- zero margins on headings and lists

Those changes would make a document render differently in the canvas than in the HTML export and `render_screenshot`. Without Preflight, utility classes run on the same browser defaults the old stylesheet expected.

### Closed theme

`--color-*`, `--text-*`, `--radius-*`, and `--breakpoint-*` are reset and redefined from the "Estúdio noturno" brand (`docs/en-US/brand`), with tokens like `bg-panel`, `text-muted`, `border-line`, `bg-accent-soft`, and `text-select`. Tailwind's default palette is unavailable, so a stray `bg-blue-500` does not compile.

- The root font size stays at 13px, so `--spacing` is `4px` instead of `0.25rem` (the usual scale: `p-3` = 12px).
- The `wide` breakpoint (901px) replaces the old `max-width: 900px` query (`max-wide:hidden`).
- The theme is `static`, so SVG overlays and agent colors can read `var(--color-select)` and other theme variables directly.

### Utilities in components and shared lists in `ui.ts`

Components apply Tailwind utilities directly. Repeated patterns (panel sections, `h2`/`h3`, fields, secondary buttons, and the top bar) live in `ui.ts` as exported class strings composed with `cx()`.

Per-item values such as panel widths, a workspace tile's hue, and an agent's color stay as CSS variables or inline styles, read through arbitrary values like `bg-(--agent)`.

### Plain class names for test hooks

The E2E suite queries selectors like `.workspace-card.is-active`, `.layer.is-selected`, `.page.is-active`, `.agent-pill`, `.world`, and `aside.left`. These class names remain alongside the utility classes and carry no styles.

## Verification

A scripted session captured 18 screenshots against the Go server before and after the migration. All 18 matched pixel for pixel, and the canvas E2E suite (`packages/e2e`) passes against the Go server.

| Area | Covered states |
| --- | --- |
| Overview | Desktop overview, mobile overview, card hover, new-workspace form |
| Canvas | Desktop canvas, mobile canvas, bezier example, pages |
| Selection and layers | Selection, multi-selection, layer hover |
| Panels and editing | Panel resizer hover, panel resizer drag, active tool, inline rename, shape text editing |
| Agents and review | Agent drawing a diagram (cursor and roster), review issues |

## Consequences

- Styles live next to the markup, so there is no global stylesheet to keep in sync with class names.
- The CSS bundle grew from 14.7 kB to 24.4 kB (5.6 kB gzip), mostly from theme variables and `@property` rules.
- Tailwind wraps hover styles in `@media (hover: hover)`, so they no longer stick after a tap on touch screens. This is the only intended behavior change; desktop rendering stays identical.
- Contributors use the theme names instead of Tailwind's default palette or the old `--bg`/`--panel` variables.
