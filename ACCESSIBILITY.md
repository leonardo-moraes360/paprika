🇺🇸 English | [🇧🇷 Português](docs/pt-BR/ACCESSIBILITY.md)

# Accessibility

Paprika should be usable by people who rely on a keyboard, a screen reader, high contrast or reduced motion, and the designs it helps make should be accessible too. This page says what is in place today, what is known to be missing, and how to report a problem.

## Status and target

- **Target:** [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA for the web app (the overview and the editor around the canvas) and for the site (`apps/site`).
- **Current status: not conformant, and no conformance is claimed.** The interface was reviewed against WCAG 2.1 AA in November 2026 (PR #70), and the checks listed below run in CI. There has been no full audit, and no session with a screen reader (NVDA, JAWS, VoiceOver, Orca) has been recorded. The [known gaps](#known-limitations) still stand in the way of a conformance claim.
- **Scope:** the web app and the site. The canvas content is your design: how accessible it is depends on what you or your agent draw (see [Accessible designs](#accessible-designs)).

## What is in place

Everything in this list is checked by the end-to-end suite [`packages/e2e/test/e2e/a11y.e2e.test.ts`](packages/e2e/test/e2e/a11y.e2e.test.ts), which runs in CI on every pull request that touches the app, unless the line says otherwise.

**Keyboard and focus**

- The toolbar is one tab stop; the arrow keys move between its tools, and Enter or Space picks one (2.1.1).
- Rows in the layers tree are focusable: `F2` renames the focused layer, `Ctrl+Shift+H` hides or shows it.
- Pages open from the keyboard and the active page is announced with `aria-current="page"`.
- The layers menu opens from the keyboard and closes with `Esc`. The export dialog keeps the focus inside it and closes with `Esc` (2.1.2).
- Interactive controls show a visible focus ring (2.4.7).
- Tooltips open on focus as well as on hover and close with `Esc` (1.4.13).

**Names, roles and messages**

- Icon-only buttons have an accessible name (`aria-label`), and buttons with a shortcut expose it with `aria-keyshortcuts` (4.1.2).
- The page has an `h1` with the workspace name, the side panels are named landmarks, and the canvas is a named region.
- The history panel, the undo toast and the agent roster have names and roles.
- Numeric fields reject text that is not a number, mark the field with `aria-invalid` and announce the valid range as an alert; the connection status is a `status` region (not covered by the test).

**Color and contrast**

- Text on the accent color and on the agent colors, the primary and danger buttons (at rest and on hover, in both themes), and the agent roster reach at least 4.5:1 (1.4.3).
- The icon toggle has visible focus and enough non-text contrast in both themes (1.4.11).

**Themes, motion and language**

- Light and dark themes, plus **System**, which follows the operating system setting.
- With `prefers-reduced-motion: reduce`, the app's transitions are turned off and opening a workspace becomes a short fade. The document on the canvas is never changed by this setting: the app's styles stay out of it ([ADR 0003](docs/en-US/adr/0003-tailwind-css.md)).
- The interface is available in English and Brazilian Portuguese, and the page `lang` attribute follows the chosen language (not covered by the test).

## Keyboard shortcuts

`Mod` is `Ctrl` on Windows and Linux and `Cmd` on macOS. The editor's shortcuts are defined in [`apps/web/src/editor/shortcuts.ts`](apps/web/src/editor/shortcuts.ts). They are ignored while you type in a text field and inside dialogs and menus.

**Single-key shortcuts can be turned off (WCAG 2.1.4).** The Keyboard button in the editor header opens a box, *Single-key shortcuts*, on by default. Unchecked, the keys of one printable character do nothing: the tool letters, `Shift+I`, and the pixel mode's `B E G I L U`, `X`, `,` and `.`. Their letters also leave the tooltips and `aria-keyshortcuts`. Keys with `Mod` or `Alt`, the arrows, `Enter`, `Tab`, `Delete`, `Backspace`, `Esc`, `PageUp`/`PageDown` and `F2` keep working. The choice stays in this browser, like the theme and the language.

| Keys | Action |
|---|---|
| `Mod+Z` / `Mod+Shift+Z`, `Mod+Y` | Undo / redo your own changes |
| `Mod+H` | Show or hide the history |
| `Mod+O` / `Mod+E` | Import / export |
| `Mod+A` | Select all (siblings of the selection, or the page) |
| `Mod+G` / `Mod+Alt+G` / `Mod+Shift+G` | Group / wrap in a frame / ungroup |
| `Mod+D` | Duplicate |
| `Delete`, `Backspace` | Delete the selection |
| Arrows / `Shift`+arrows | Move the selection 1 px / 10 px |
| `PageUp`, `PageDown` / with `Mod` | Bring forward, send backward / to front, to back |
| `Enter` (canvas focused) | Select the children of the selection |
| `Tab`, `Shift+Tab` (canvas focused) | Select the next / previous sibling |
| `Esc` | Close the history or the comments, otherwise select the parent |
| `Alt+C` | Center the content |
| `Alt+L` | Copy a link to the selection, otherwise to the page |
| `Shift+I` ¹ | Show or hide the comments |
| `V F R O T P S D G C B U A N I` ¹ | Pick a tool |
| `F2` (layers tree) | Rename the focused layer |
| `Ctrl+Shift+H` (layers tree) | Hide or show the focused layer |

¹ Off when *Single-key shortcuts* is unchecked.

Pixel edit mode (`Enter` or a double click on a selected sprite) has its own keys: `B E G I L U` for the pixel tools, `X` to swap the colors, `Enter` to play or pause, `,` and `.` for the previous and next frame, and `Esc` to leave. The one-character keys among them are off when *Single-key shortcuts* is unchecked.

## Known limitations

These are known and not fixed yet. If one of them blocks you, please say so in an issue: it helps decide what comes first.

1. **Drawing on the canvas needs a pointer.** Creating a shape with a tool, and dragging its handles, are pointer gestures. With the keyboard you can select, move, reorder, group, duplicate, rename, hide and delete; size and position can also be typed into the properties panel. Agents can create anything over MCP.
2. **The canvas is not described to screen readers.** The layers tree is the structured way through a document. The shapes on the canvas have no roles or descriptions, and with the WASM/GPU renderer they are pixels in a `<canvas>`. Pins and handles drawn over the canvas are hidden from assistive technology.
3. **No screen reader testing.** Names and roles are checked in code, but no one has recorded using the app with a screen reader.
4. **Zoom and reflow are not verified** (1.4.4, 1.4.10, 1.4.12). The editor is built for a desktop window; how it behaves at 200% zoom or on a narrow window has not been checked.
5. **No full automated scan.** CI runs the targeted checks listed above, not an automated scan of every screen (axe or similar).

## Accessible designs

Paprika gives agents and people tools to check the designs they make. `lint_design` (MCP) reports:

- text below the WCAG AA contrast ratio, measured against what is actually painted behind it;
- `non-text-contrast`: borders and strokes under 3:1 against what is behind them (1.4.11);
- text that is too small, and images without alt text.

`lint_design {report: "contrast"}` lists every text and border pair with its ratio. See [Agents and MCP](docs/en-US/mcp.md) for the full list of rules. The code from `export_code` is only as accessible as the design it comes from: check headings, alt text and contrast before you ship it.

## Reporting a problem

Open an [issue](https://github.com/leonardo-moraes360/paprika/issues/new) with the `accessibility` label (or write "accessibility" in the title if you can't set labels) and include:

- where it happens (overview, editor, which panel or dialog, the site);
- what you expected and what happened, with steps to reproduce;
- your assistive technology, browser and operating system, with versions;
- the WCAG criterion, if you know it (not required).

Paprika is maintained by one person, so fixes are best effort and have no deadline; reports that block someone from using the app come first. A problem that is also a security issue goes through the [security policy](SECURITY.md), not a public issue.

## Contributing

Changes to the interface keep what is listed above working: keyboard access, a visible focus, names on icon buttons, contrast in both themes and the reduced motion rule. A change that adds or changes a control adds a case to [`a11y.e2e.test.ts`](packages/e2e/test/e2e/a11y.e2e.test.ts), and a fix for a limitation listed here updates this page and its [Portuguese version](docs/pt-BR/ACCESSIBILITY.md) in the same pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).
