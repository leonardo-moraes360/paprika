🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0019-design-system-no-workspace.md)

# ADR 0019: A design system per workspace (rules, a virtual page and `get_design_system`)

- **Status:** Accepted (maintainer's decision, 2026-12-03: option A)
- **Date:** 2026-12-03
- **Backlog:** PAP-A-142 (model and `get_design_system`), PAP-A-143 (page on the canvas, UI), PAP-A-144 (lint), section AI
- **Code today:** `server/internal/core/schema.go` (`DocumentSchema`: `tokens`, `modes`, `tokenMeta`, `assets`), `server/internal/core/component.go` and `component_props.go` (components and instances), `server/internal/core/lint.go` (`raw-color`, `unknown-token`), `server/internal/server/mcp.go` (`get_design_guide` with `topic: "styles"`), `packages/core` (the same model in TypeScript)

## Context

Wave 4 decided (2026-11-22) that the design system is "a special page plus `get_design_system`", then the work was parked with PAP-B-053..060. It came back on 2026-12-03 as P1.

What a workspace already has, on `main`:

| Piece | Where | What an agent can read today |
| --- | --- | --- |
| Tokens with types and modes | `tokens`, `modes`, `tokenMeta` in the document | values through `get_document_outline`; `set_tokens` writes |
| Components, props, variants, slots | frames with `component: true`, instances with `instanceOf` | `find_nodes`, `get_nodes`; no list of components with their props |
| Style recipes | the server's guide (`get_design_guide {topic: "styles"}`), PAP-A-099 | the same text for every workspace |
| Rules of the workspace | nowhere | nothing: an agent learns "the primary button uses `$accent`" only from a person or from the boards |

Since 2026-12-03 the maintainer keeps one workspace, "Paprika", with 42 pages (the brand guide, the app, the site and more). The brand guide is a set of pages, not a workspace of its own.

So the gap is not storage for tokens or components: it is **one call that tells an agent what this workspace's system is**, a place where people see it, and rules written down so the lint can hold the work to them.

## Options

### A. Rules in the document, a virtual page drawn by the app (chosen)

- The document gets one optional field, `designSystem`, with what is not anywhere else: written rules, the order and grouping of components, and which pages hold the system (for the guide inside the "Paprika" workspace).
- The page list shows a **Design system** entry when the workspace has tokens or components. It is not a `page` node: the app draws it from `tokens`, `modes`, `tokenMeta`, the components and `designSystem`. It cannot go stale, it costs nothing in history or sync, and an export of the workspace carries the field like any other.
- `get_design_system` reads exactly what the page shows.

### B. A page with generated nodes

The server keeps a real page whose nodes it regenerates on every token or component change. It can be exported as a board like any page, but every token change rewrites hundreds of nodes: noise in the history, in the per-author undo, in team sync and in the WebSocket delta. It also invites people to edit nodes that the next regeneration throws away.

### C. Only a panel tab

A **Design system** tab next to Layers and Pages, no page. The least work, but the system stays out of sight while drawing, and the tab has no room for component previews at a useful size.

## Design for A

### Document

```jsonc
"designSystem": {
  "version": 7,                       // bumped by every write to tokens, components or this field
  "pages": ["pg_guide_01", "pg_guide_07"],  // optional: pages that hold the system's components
  "groups": [{ "name": "Buttons", "components": ["btn-primary", "btn-ghost"] }],
  "rules": [
    {
      "id": "r1",
      "text": "Primary actions use the Primary button; one per view.",
      "check": { "kind": "prefer-component", "component": "btn-primary", "match": "button" }
    },
    { "id": "r2", "text": "Colors come from tokens.", "check": { "kind": "token-only", "props": ["fill", "stroke", "color"] } }
  ]
}
```

- `text` is always there, for people and agents. `check` is optional; without it the rule is guidance only.
- Check kinds in the first cut: `token-only` (listed props must be `$token`), `scale` (a length prop must be one of a token group, such as spacing), `font` (font families limited to the listed tokens), `prefer-component` (a frame whose name or role matches is a hand-made copy of a component).
- Both cores validate the field (`DocumentSchema` in Go and TypeScript, goldens shared as today).

### MCP

- `get_design_system {workspaceId?, include?}` returns, in one call: tokens by type and collection with every mode's value, components with key, name, group, props, variants, slots and size, the rules, the recipes that apply, and `designSystem.version`. `include` trims the answer (for example only `components`).
- `set_design_rules` adds, edits or removes rules in one undo step; `update_nodes`-style partial writes, like the rest of the MCP.
- The server instructions say: call `get_design_system` before drawing in a workspace that has one, and again when `changes.tokens` or a component changes (the domain change tokens of PAP-A-027).

### Page (UI, PAP-A-143)

Drawn first in the local Paprika with the guide's components. Three sections: tokens (swatches, scales, type), components (live previews of the masters, grouped), rules (text, with a badge when a check is on, and a count of current lint hits). Rules are edited in place; tokens and components open where they live. A board goes to the maintainer before any code.

### Lint (PAP-A-144)

The `check` of each rule becomes a lint finding that names the rule and the right token or component. The existing `raw-color` stays; when a `token-only` rule covers color, its finding carries the rule's text.

## What this does not decide

- Sharing a system across workspaces: that is [libraries](0007-component-libraries.md). A library publishes the components and tokens that this ADR organizes; the design system does not depend on libraries.
- Code components from the user's repository (a P3 row in H).

## Amendment (2026-12-03): the design system lives in the library

Decided by the maintainer after [ADR 0007](0007-component-libraries.md) made libraries their own entity: **the design system lives in the library, with local extras in each workspace.**

- A library is a document, so it carries the `designSystem` field and shows the virtual page like any workspace. Its rules, tokens and components are published together in each library version.
- A workspace that loads libraries shows, on its Design system page, what it inherited from each library (read-only, with the library name and version and **Open in library**) and, apart from that, what is only its own: local tokens, local components and local rules.
- `get_design_system` returns the sum, with `source: {libraryId, version}` or `"local"` on each token, component and rule. `set_design_rules` writes only local rules in a workspace; inherited rules change in the library.
- The lint applies inherited and local rules alike, and its findings name where the rule comes from.
- A workspace that loads no library keeps a design system of its own, as described above.
- The board (PAP-A-143) gains an "Inherited from <library> vN" section; the rest stays.

## Implementation notes (PAP-A-142, 2026-12-03)

Where the code differs from the sketch above, and why:

- **`version` is a content hash, not a counter.** `get_design_system` returns a hash of everything it returns (and of the loaded libraries), so it moves exactly when the answer moves, with no write to keep it current. The document does not store a version.
- **Storage needs one migration.** The server keeps document-level fields in columns of `documents`, so `designSystem` lives in a new `documents.design_system` column (Go migration 4), not in a map table like `tokenMeta`. Old databases get an empty column; a document without the field behaves as before.
- **Components are named by node id** in `groups` and in `prefer-component` checks; there is no separate component key.
- **The op is `set_design_system`** (the whole field, `null` removes it), so undo, history, the WebSocket delta (`designSystem` in the delta message) and per-author undo work as for any other op. `set_design_rules` reads the current field, merges the rules by id and writes it with that op.
- **The `tokens` change token also covers `designSystem`** (only when the field exists, so the hash of a workspace without it did not change).
- **Inherited rules** come from `(*Store).LoadedLibraries(docID)`, the method the libraries work (PAP-A-146..147) adds; `get_design_system` uses it when it exists. Components with `libraryRef` and tokens with `tokenMeta.library` are marked with that library as their `source`.
- **Not yet:** team sync does not carry `designSystem` (as it does not carry `tokenMeta` today); it joins team mode with the libraries (PAP-A-149).

## Implementation notes (PAP-A-143 and PAP-A-144, 2026-12-03)

- **One lint rule, `design-rule`,** instead of the `off-token-color`, `off-scale-spacing` and `off-system-font` codes the backlog first named: the finding carries the rule's `check` and `ruleId`, so one code covers every check and the format is the board's (`ruleId`, `check`, `prop`, `value`, `source`, `text`, `suggest`). Severity is `warning`; `lintIgnore: ["design-rule"]` and `ignoreRules` silence it.
- **What passes:** `token-only` passes a `$token` and neutral values (0, transparent, none, auto, normal); `scale` passes a token of the scale or a literal equal to one of its values; `font` compares the first family of the stack (`Inter, system-ui` passes `font.sans = Inter`); `prefer-component` skips the component, its instances and anything inside them. Instance copies (`sourceId`) and library nodes (`libraryRef`) are not checked: the finding belongs to the component.
- **The suggestion** is the closest token of the allowed set whose `tokenMeta.type` fits the prop (a token without a type fits any): RGB distance for colors, absolute difference for numbers, same first family for fonts.
- **Where the app shows it:** in Review (the document's properties panel), not in the node's own field as the board drew it, because Review is where the lint already lives; the Design system page counts local findings per rule.
- **Inherited sections on the page** stay empty until the libraries work loads libraries in the app; `lint_design` already enforces inherited rules on the server.

## Consequences

- Agents get one call instead of reading the outline plus a search through nodes plus guessing the rules.
- One new optional document field in both cores; documents without it behave as today. No SQLite migration: the field travels in the document like `tokenMeta`.
- The virtual page is new to the app (every other page is a node). The page list, links (PAP-A-125) and the per-page snapshot (ADR 0008) have to treat it as a view without nodes.
- If B is chosen instead, the cost moves to history and sync noise, and the lint has to ignore the generated page.
