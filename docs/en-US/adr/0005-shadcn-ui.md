🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0005-shadcn-ui.md)

# ADR 0005: shadcn components on Paprika's closed theme

> Note (2026-11): `web-legacy`, the app described in this ADR, was replaced by `apps/web` and removed from the tree. The `web-legacy/...` paths below are historical and no longer resolve.

| Field | Value |
|---|---|
| Status | Superseded by [ADR 0009](0009-web-app-tanstack-ui-sdk.md) (2026-11-29) |
| Date | 2026-11-22 |
| Amends | [ADR 0003: Tailwind CSS for the canvas app UI](0003-tailwind-css.md) (keeps its constraints and defines how a component library fits under them) |
| Code | `web-legacy/src/components/ui/` (primitives), `web-legacy/src/styles.css` (semantic aliases), `web-legacy/src/lib/cn.ts`, `web-legacy/components.json`, `/ui` gallery (`web-legacy/src/UiGallery.tsx`) |
| Board | [`docs/en-US/assets/boards/PAP-B-030`](../assets/boards/PAP-B-030) (drawn in Paprika before installing any dependency) |

## Context

On 2026-11-22, the backlog item "Migrate the UI to shadcn components" moved up from batch 4 to batch 3. Nine UI tickets were already in the queue, and migrating everything in one ticket would have collided with all of them. The migration was split into five tickets:

- PAP-B-030: foundation (this ADR)
- PAP-B-031: overview and dialogs
- PAP-B-032: inspector
- PAP-B-033: shell, toolbar, layers, and pages
- PAP-B-034: team panel and agent roster

Tickets already in flight keep using `src/ui.ts` and move onto the primitives after PAP-B-030 lands.

Two constraints from ADR 0003 prevent a standard shadcn setup:

- No Preflight: shadcn components assume Tailwind Preflight, which resets margins, sets `border: 0 solid` on every element, makes `button` backgrounds transparent, and renders `svg` elements as blocks. Paprika omits Preflight because the document under `.world` must render with browser defaults, matching HTML export and `render_screenshot`.
- Closed theme: brand names in `styles.css` already have Paprika-specific meanings. `text-muted` is a text color (`#a6acc4`) and `bg-accent` is the brand red, whereas shadcn uses `muted` for a surface and `accent` for a hover surface. Overriding those names would repaint the whole app.

## Decision

### Open-code primitives and `components.json`

Components are copied into `web-legacy/src/components/ui/` following shadcn's open-code model (`new-york` style, MIT). At runtime, only Radix primitives come from `node_modules`, with no external component library wrapper and no build-time registry. Each copied file notes where it came from, and `web-legacy/components.json` records the source style for future additions.

`components.json` records the layout without a `@/` alias. The repository uses relative imports, and adding TypeScript `paths` plus a Vite alias was outside this ticket's scope. Because `npx shadcn add <name>` emits `@/lib/utils` imports that do not resolve here, future additions are copied manually with two rewrites: `@/...` imports become relative paths, and upstream color names become `ui-*`.

### Semantic tokens (`ui-` namespace)

The shadcn semantic names (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, and `ring`) live in the `@theme static` block of `styles.css` as `--color-ui-*`, each pointing to an existing brand token:

| shadcn name | Paprika variable | Dark (Estúdio noturno) | Light mirror (`.ui-light`) |
|---|---|---|---|
| background / foreground | `--color-ui-background` / `-foreground` | `night` #141827 / `fg` #eef0f7 | #f2f3f8 / #141827 |
| card / card-foreground | `--color-ui-card` / `-foreground` | `panel` #1e2336 / `fg` | #ffffff / #141827 |
| popover / popover-foreground | `--color-ui-popover` / `-foreground` | `panel-2` #272d45 / `fg` | #ffffff / #141827 |
| primary / -foreground / -hover | `--color-ui-primary*` | `accent-strong` #c8401f / white / `accent-dark` #a93220 | same |
| secondary / -foreground / -hover | `--color-ui-secondary*` | `panel-2` / `fg` / #313a5c | `canvas` #e7e9f0 / #141827 / #d9deea |
| muted / muted-foreground | `--color-ui-muted*` | `panel-2` / `muted` #a6acc4 | `canvas` / #5d6478 |
| accent / accent-foreground | `--color-ui-accent*` | `panel-2` / `fg` | `canvas` / #141827 |
| destructive / -foreground / -hover | `--color-ui-destructive*` | `danger` #cc2f50 / white / `danger-dark` #a31d3d (its own hue; see Danger color below) | same fill and hover; text token becomes #a8173a |
| destructive as text | `--color-ui-destructive-text` | `danger-ink` #ff9fb2 (7.01:1 on `panel-2`) | #a8173a (7.37:1 on white) |
| border / input | `--color-ui-border` / `-input` | `line` #2c3350 | #d3d7e3 / #c6cbd9 |
| ring (focus) / link | `--color-ui-ring` / `-link` | `select` #4cc7d8 | #0b7183 |
| overlay behind dialogs | `--color-ui-overlay` | rgb(9 12 22 / .66) | rgb(20 24 39 / .42) |

The `ui-` prefix keeps ADR 0003 intact: `text-muted` and `bg-accent` keep their existing meanings, and primitives never read them.

One token has no upstream equivalent: red text needs its own token. The fill red `#c8401f` holds white text at 4.99:1, but written as text on `panel-2` it reaches only 2.72:1. Menu items, validation messages, and alert icons therefore read `--color-ui-destructive-text` (7.97:1 dark, 6.28:1 light).

### Per-primitive resets without Preflight

The base layer of `styles.css` keeps the exact rules listed in ADR 0003. Adding a global `button { background: transparent }` or `* { border-color: ... }` rule for shadcn would repaint existing panels and leak into the canvas.

Instead, each primitive sets its own background and border color. Where upstream relies on Preflight's reset, the primitive adds `m-0` directly. `DialogTitle`, `DialogDescription`, `AlertDialogTitle`, and similar components render as `h2` or `p` elements, which keep browser default margins when Preflight is off.

### Focus, density, and breakpoints

Primitives signal focus with `focus-visible:outline-2 focus-visible:outline-offset-2` and `outline-ui-ring`, matching the rest of the app. The `--color-ui-ring` token remains in the theme for future use, but copied components use outlines because a 1px ring inside a filled red button disappears in the dark theme.

Sizing follows Paprika's 13px root font and `--spacing: 4px` scale from ADR 0003. `Button` heights are 24/28/32/36px (`xs`/`sm`/`default`/`lg`, plus `icon`) and input fields are 28px tall, matching the board and current panels. Upstream's `h-9` default would make the inspector a third taller.

Upstream `sm:` and `md:` responsive variants were removed. The closed theme defines only one breakpoint (`wide` at 901px), so unknown variants compile to nothing.

### Dark default and `.ui-light` scope

Dark is the shipped theme, and `.ui-light` is a token scope that redefines only `--color-ui-*` variables. Because the scope is local, a light panel can sit next to a dark one, giving the future "Theme modes (light/dark/compact)" backlog item a single place to grow from. The app does not expose a theme switcher in PAP-B-030.

Radix renders overlays in a portal attached to `<body>`. The gallery passes the scope class onto the overlay content element (`<DialogContent className="ui-light">`) so the theme travels with the portal.

### Animations and reduced motion

Enter and exit utilities (`animate-in`, `animate-out`, `fade-in-0`, `slide-in-from-top-2`, `animate-collapsible-down`) come from `tw-animate-css`. Dialog, popover, menu, tooltip, select, and collapsible primitives use them, which partly covers the "Better on-screen animations with tailwind-animate" backlog item.

Version 1.4.0 ships without a reduced-motion guard, so `styles.css` adds one scoped to `:not(.world, .world *)`, matching the scrollbar rules. Under `prefers-reduced-motion: reduce`, animations still run at `0.01ms` so Radix, which unmounts on `animationend`, still closes overlays.

The inspector collapsible is an exception (PAP-B-088). `animate-collapsible-down` and `-up` set `height` from `--radix-collapsible-content-height`, which caused the measured height to jump and clip the last row. `CollapsibleContent` animates `grid-template-rows` between `0fr` and `1fr` instead so no frame exceeds the settled body height. The same `0.01ms` guard collapses reduced motion to one step while still unmounting on `animationend`.

### `cn()` helper and pinned dependencies

`cn()` in `src/lib/cn.ts` combines `clsx` and `tailwind-merge` configured for Paprika's closed theme. It declares `text-2xs/xs/sm/md/lg/xl/tile` as font sizes so `text-md` is not parsed as a color, and `shadow-float`/`shadow-tag` as shadows so `tailwind-merge` replaces upstream `shadow-md`/`shadow-lg` with them.

All dependencies in `web-legacy/package.json` are pinned to exact versions with no range:

| Package | Version | License | Scope | Notes |
|---|---|---|---|---|
| `radix-ui` | 1.8.1 | MIT | runtime | Single package imported via namespaces (`import { Dialog as DialogPrimitive } from "radix-ui"`) |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | runtime | Variant helpers |
| `clsx` | 2.1.1 | MIT | runtime | Conditional class joining |
| `tailwind-merge` | 3.7.1 | MIT | runtime | Conflict resolution for closed-theme classes |
| `tw-animate-css` | 1.4.0 | MIT | devDependency | Next to `tailwindcss`; CSS consumed at build time |
| `cmdk` | 1.1.1 | MIT | runtime | Added in PAP-B-047 for the Command primitive used by the FontPicker combobox |

### Proof surface and `/ui` gallery

Only `web-legacy/src/ConnectionStatus.tsx` migrates in PAP-B-030. It renders through `components/ui/status.tsx` (`StatusLiveRegion`, `statusDotVariants`) with `cn()` and `ui-*` tokens while keeping the exact same DOM and text, so existing live-region accessibility assertions stay valid.

The visible dot in the top bar stays where it is because `App.tsx` belongs to PAP-B-033, when it will move onto `statusDotVariants`. The `/ui` route renders every primitive in both dark and light scopes, unlinked from the app and loaded on demand so the app chunk avoids paying for primitives before screens migrate.

## What was changed relative to upstream

| Upstream (`new-york`, 2026-11) | Here | Why |
|---|---|---|
| `bg-primary`, `text-muted-foreground`, `border-input` | `bg-ui-primary`, ... | ADR 0003 brand names already carry other meanings |
| `focus-visible:ring-1 ring-ring` | `focus-visible:outline-2 outline-offset-2 outline-ui-ring` | Matches the app's existing focus; a 1px ring disappears on a filled control |
| `h-9` controls, `px-4` | 28px fields, 24/28/32/36px buttons | Matches the 13px root / 4px spacing scale drawn on the board |
| `bg-black/80` dialog scrim | `bg-ui-overlay` | Matches the night brand palette and board value |
| `shadow-md`/`shadow-lg` | `shadow-float` | The theme defines two shadows; the board uses the floating one |
| `text-destructive` for red text | `text-ui-destructive-text` | 2.72:1 as text on dark surfaces versus 7.97:1 with the ink token |
| `AlertDialogAction` is always the primary button | `ConfirmDialog` swaps in destructive classes through `className` | Delete confirmations must look distinct from the app's main call to action |
| `sm:`/`md:` variants | removed | The closed theme has one breakpoint (`wide`) |
| `React.forwardRef` + `displayName` | function components, `ref` as a prop (React 19), `data-slot` | Current upstream style; the E2E suite also selects on `data-slot` |
| `import { X } from "@radix-ui/react-x"` | `import { X as XPrimitive } from "radix-ui"` | One MIT package instead of thirteen |
| `Close` label in the dialog | "Fechar", `aria-label` on the button | The app UI is in pt-BR, and an icon-only control keeps its accessible name |

### Danger color and the confirmation pattern (PAP-B-026)

Paprika's accent is red, so mapping `destructive` to `accent-strong` made the delete button identical to the main call to action. Drawn first and merged in PR #95, danger uses its own hue: `--color-danger` (`#cc2f50`), `--color-danger-dark` (`#a31d3d`) on hover, and `--color-danger-ink` (`#ff9fb2` in dark, `#a8173a` in `.ui-light`) for text. The `--color-ui-destructive*` aliases point to these tokens. Danger stays a filled red button and separates from primary by hue.

The accessibility suite verifies contrast in both theme scopes: white text on the fill measures 5.13:1 at rest and 7.50:1 on hover, and the text ink measures 7.01:1 on dark surfaces and 7.37:1 on white. The test also asserts that the danger fill differs from the primary color.

An earlier candidate drawn on the same sheet before PR #95 reused the app's warning style: the accent as a translucent wash with `accent-ink` text. It was rejected on two counts. First, a translucent accent wash read as a quiet primary button instead of danger. Second, hover alpha in `.ui-light` had to be capped at 14% to keep text contrast above 4.5:1. A dedicated hue keeps the button filled and lets hover get darker.

Two rules govern where danger styling and confirmations apply:

1. Danger marks actions Ctrl+Z cannot bring back. Deleting a workspace and removing a team member use it. Deleting a node, a page, or a selection is undoable and stays neutral so red keeps its meaning. Rotating an instance key and revoking invite links are irreversible too, but stayed unchanged because PAP-B-026 scoped `Team.tsx` to the remove-member button.
2. Irreversible actions require a confirmation dialog with the verb in the title, and deleting a workspace also asks the user to type the workspace name. `ConfirmDialog` (`web-legacy/src/ConfirmDialog.tsx`) wraps `AlertDialog` with the verb in the title, what will be lost in the description, `Cancelar` first, the destructive action last, and errors rendered inside the dialog (the page banner sits behind the scrim). Radix opens `AlertDialog` with focus on Cancel as the safe default.

One piece remains in the backlog: a canvas toast naming what an agent deleted or which workspace an agent switched to. It reads the summary returned by `delete_workspace` from PAP-B-015 (PR #97); the notice itself has no ticket yet.

## Verification

### Automated suites

- `pnpm check`: runs the build with the WASM renderer, typecheck, fixtures, TS and Go tests, and the API and E2E suites against the Go server.
- `packages/e2e/test/e2e/a11y.e2e.test.ts` (PAP-B-026): asserts that the workspace-delete confirmation is an `alertdialog` with buttons ordered `Cancelar` then `Excluir`, destructive classes on the action, focus starting inside and returning to the trigger on Esc, and Esc leaving the workspace on the list. Measures the destructive button at 4.5:1 or higher in both theme scopes, at rest and on hover (compositing translucent washes over the panel behind them before measuring).
- `packages/e2e/test/e2e/canvas.e2e.test.ts`: updates the overview flow to query the confirmation by role `alertdialog` instead of `dialog` and type the workspace name where it previously clicked straight through. The behavioral assertions stay the same: Cancel keeps the workspace, Excluir removes it, and deleting the active workspace moves the canvas and the agents.
- `packages/e2e/test/e2e/a11y.e2e.test.ts` ("galeria de primitivas (/ui)" block):
  - Dialog traps focus (eight Tab presses stay inside) and Esc returns focus to the trigger.
  - AlertDialog opens with focus inside and carries `.ui-light` through the portal.
  - Tooltip opens from the keyboard as well as on hover.
  - Menu opens with Enter, exposes named `menuitem` entries (including the destructive item), moves with arrow keys, and closes with Esc.
  - Primary button passes 4.5:1 contrast in both theme scopes.
  - Under `prefers-reduced-motion: reduce`, chrome animations are neutralized while a node inside `.world` keeps `transition-duration: 0s` and the `.world` container keeps `line-height: normal`.

### Canvas isolation

Both the canvas E2E suite and the WASM suite (pixel-by-pixel DOM vs. Rust renderer comparison) pass unchanged. A Chromium screenshot comparison of `/w/<id>` over the Go server at 1440x900 between `origin/main` and this branch showed 0 of 1,296,000 pixels differing. Nothing in this ticket touches the DOM under `.world`: every new rule is either a utility class on a primitive or scoped to `:not(.world, .world *)`.

### Bundle size (`vite build`)

| Asset | `origin/main` | Branch | Notes |
|---|---|---|---|
| CSS | 29.02 kB (6.59 kB gzip) | 45.94 kB (9.12 kB gzip) | Semantic tokens and primitive utilities |
| App entry JS | 554.31 kB (170.30 kB gzip) | 585.85 kB (181.03 kB gzip) | Adds `cn()` and migrated `ConnectionStatus` |
| Lazy `/ui` gallery chunk | none | 179.69 kB (52.46 kB gzip) | Primitives and Radix; loaded only on `/ui` until PAP-B-031 through PAP-B-034 migrate each screen |

### Design board before code

Five frames on the `Interfaces` page of the Paprika workspace (controls and overlays in light and dark, plus the token map) were drawn over MCP at `127.0.0.1:4777` before `pnpm add` ran. The board passed `lint_design` with 0 errors and was exported to [`docs/en-US/assets/boards/PAP-B-030`](../assets/boards/PAP-B-030).

## Consequences

- The theme stays closed and Preflight stays out; primitives carry their own resets.
- `ui.ts` and `components/ui/` coexist while PAP-B-031 through PAP-B-034 remove unused `ui.ts` entries, and `AGENTS.md` states which one new UI code uses. PAP-B-033 retired `ui.iconBtn` and moved the shell, toolbar (`ToggleGroup` + `Tooltip`), layers, pages, `InlineName`, `PanelResizer`, and the top-bar status dot onto the primitives; Inspector (PAP-B-032) still reads `ui.ts`.
- PAP-B-051 removed HTML `title` attributes from `web-legacy`. Use `Hint` (or `Tooltip` + `TooltipTrigger` + `TooltipContent`) from `components/ui/tooltip.tsx`, with a single `TooltipProvider` in `main.tsx`. Icon-only buttons keep `aria-label`; wrap a disabled control in a focusable `span` when it still needs a tooltip.
- A light theme now exists at the token level only; the app does not expose it yet.
- `tw-animate-css` supplies the animation utilities, partially covering the "tailwind-animate" backlog item. That item stays open until the app's own animations use it.
- Adding a component later requires a manual copy plus two mechanical rewrites (import paths and color names) because there is no `@/` alias, avoiding a new configuration surface.
