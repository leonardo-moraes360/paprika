🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0019-design-system-no-workspace.md)

# ADR 0019: A design system per workspace (rules, a virtual page and `get_design_system`)

| Field | Value |
| --- | --- |
| Status | Accepted (maintainer's decision, 2026-12-03: option A) |
| Date | 2026-12-03 |
| Backlog | PAP-A-142 (model and `get_design_system`), PAP-A-143 (page on the canvas, UI), PAP-A-144 (lint), section AI |

Relevant code on `main`:

- `server/internal/core/schema.go` (`DocumentSchema`: `tokens`, `modes`, `tokenMeta`, `assets`)
- `server/internal/core/component.go` and `component_props.go` (components and instances)
- `server/internal/core/lint.go` (`raw-color`, `unknown-token`)
- `server/internal/server/mcp.go` (`get_design_guide` with `topic: "styles"`)
- `packages/core` (the same model in TypeScript)

## Context

Wave 4 decided on 2026-11-22 that the design system would be "a special page plus `get_design_system`", and the work was parked alongside PAP-B-053..060. It returned on 2026-12-03 as P1.

A workspace on `main` already holds several pieces of a design system, though none give an agent the complete picture:

| Piece | Where | What an agent can read today |
| --- | --- | --- |
| Tokens with types and modes | `tokens`, `modes`, `tokenMeta` in the document | Values through `get_document_outline`; `set_tokens` writes |
| Components, props, variants, slots | Frames with `component: true`, instances with `instanceOf` | `find_nodes` and `get_nodes`; no list of components with their props |
| Style recipes | The server's guide (`get_design_guide {topic: "styles"}`), PAP-A-099 | The same text for every workspace |
| Workspace rules | Nowhere | Nothing: an agent learns "the primary button uses `$accent`" only from a person or by reading the boards |

Since 2026-12-03, the maintainer keeps a single workspace called "Paprika" with 42 pages (the brand guide, the app, the site, and other boards). The brand guide is a set of pages inside that workspace, alongside the app and the site.

Workspaces already store tokens and components. What is missing is a single call that tells an agent what a workspace's system contains, a place where people can view it, and written rules that the linter can enforce.

## Options

### A. Rules in the document, a virtual page drawn by the app (chosen)

The document gains one optional field, `designSystem`, for data that lives nowhere else: written rules, the order and grouping of components, and which pages hold the system (for guides kept inside a multi-page workspace like "Paprika").

When a workspace has tokens or components, the page list shows a **Design system** entry. This entry has no `page` node in the document. The app renders it directly from `tokens`, `modes`, `tokenMeta`, the components, and `designSystem`, so it cannot go stale and adds no noise to history or sync. Workspace exports include `designSystem` like any other document field.

`get_design_system` returns the same information the page displays.

### B. A page with generated nodes

The server maintains a real page and regenerates its nodes on every token or component change. You can export it as a board like any other page, but every token change rewrites hundreds of nodes. That adds noise to history, per-author undo, team sync, and WebSocket deltas, and invites users to edit nodes that the next regeneration discards.

### C. Only a panel tab

A **Design system** tab sits next to **Layers** and **Pages**, with no dedicated page. This takes the least work, but the system stays out of sight while drawing, and a narrow sidebar tab leaves too little room for readable component previews.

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

Every rule requires `text`, for both people and agents. The `check` field is optional; without it, the rule is written guidance only.

Both cores validate `designSystem` through `DocumentSchema` in Go and TypeScript, with shared golden fixtures as today.

#### Initial check kinds

| Kind | What it validates |
| --- | --- |
| `token-only` | Listed properties must use a `$token` |
| `scale` | A length property must belong to a token group, such as spacing |
| `font` | Font families are limited to the listed tokens |
| `prefer-component` | Flags a frame whose name or role matches as a hand-made copy of a component |

### MCP

`get_design_system {workspaceId?, include?}` returns the workspace's design system in one call:

- Tokens grouped by type and collection, with every mode's value
- Components with key, name, group, props, variants, slots, and size
- Rules
- Applicable style recipes
- `designSystem.version`

The optional `include` parameter trims the response to specific sections (for example, only `components`).

`set_design_rules` adds, edits, or removes rules in one undo step using `update_nodes`-style partial writes, like the rest of the MCP.

The server instructions direct agents to call `get_design_system` before drawing in a workspace that has one, and to call it again whenever `changes.tokens` or a component changes (the domain change tokens from PAP-A-027).

### Page (UI, PAP-A-143)

The page is designed first in a local Paprika instance with the brand guide's components, and the board goes to the maintainer before implementation starts.

It has three sections:

- Tokens: swatches, scales, and typography.
- Components: live previews of master components, organized by group.
- Rules: rule text, a badge when a `check` is enabled, and the count of current lint hits.

Users edit rules in place. Clicking a token or component opens it where it is defined.

### Lint (PAP-A-144)

Each rule's `check` becomes a lint finding that names the rule and the expected token or component. The existing `raw-color` check stays; when a `token-only` rule covers color, its finding carries the rule's text.

## What this does not decide

- Sharing a design system across workspaces belongs to [libraries](0007-component-libraries.md). A library publishes the components and tokens that this ADR organizes, and the design system does not depend on libraries.
- Code components from the user's repository (a P3 row in H).

## Amendment (2026-12-03): the design system lives in the library

After [ADR 0007](0007-component-libraries.md) made libraries their own entity, the maintainer decided that the design system lives in the library, with local extras allowed in each workspace.

- Because a library is a document, it carries the `designSystem` field and displays the virtual page like any workspace. Its rules, tokens, and components are published together in each library version.
- On the **Design system** page of a workspace that loads libraries, inherited items appear read-only under each library's name and version, with an **Open in library** action. Local tokens, local components, and local rules appear in their own separate sections.
- `get_design_system` returns the combined result, tagging each token, component, and rule with `source: {libraryId, version}` or `"local"`.
- `set_design_rules` writes only local rules in a workspace; inherited rules change in the library.
- The linter applies inherited and local rules alike, and its findings name where each rule comes from.
- A workspace that loads no libraries keeps a design system of its own, as described above.
- The board (PAP-A-143) adds an "Inherited from <library> vN" section, and the rest stays the same.

## Implementation notes (PAP-A-142, 2026-12-03)

The implementation differs from the initial sketch above in a few places:

- `get_design_system` computes `version` as a content hash of everything it returns (including loaded libraries), so the document stores no counter. The hash changes whenever the response changes, with no extra write needed to keep it current.
- Because the server stores document-level fields in columns of `documents`, `designSystem` lives in a new `documents.design_system` column (Go migration 4), unlike `tokenMeta` (which uses a map table). Existing databases receive an empty column, and documents without the field behave as before.
- `groups` and `prefer-component` checks identify components by node ID; there is no separate component key.
- Updates go through the `set_design_system` op (the whole field, or `null` to remove it). Undo, history, per-author undo, and WebSocket deltas (`designSystem` in the delta message) work as they do for any other op. `set_design_rules` reads the current field, merges rules by ID, and writes the result with `set_design_system`.
- The `tokens` change token covers `designSystem` only when the field exists, so workspaces without a design system keep the same hash.
- Inherited rules come from `(*Store).LoadedLibraries(docID)`, added by the libraries work (PAP-A-146..147); `get_design_system` calls it when available. Components with `libraryRef` and tokens with `tokenMeta.library` use that library as their `source`.
- Team sync does not carry `designSystem` yet (matching `tokenMeta` today). It joins team mode alongside libraries in PAP-A-149.

## Implementation notes (PAP-A-143 and PAP-A-144, 2026-12-03)

### Lint rule and findings

The linter uses a single rule code, `design-rule`, instead of the three codes first named in the backlog (`off-token-color`, `off-scale-spacing`, `off-system-font`). Each finding carries the rule's `check` and `ruleId` in the board's format (`ruleId`, `check`, `prop`, `value`, `source`, `text`, `suggest`). Severity is `warning`, and both `lintIgnore: ["design-rule"]` and `ignoreRules` silence it.

### What passes each check

| Check | Passing values |
| --- | --- |
| `token-only` | Any `$token` and neutral values (0, transparent, none, auto, normal) |
| `scale` | A token from the scale or a literal equal to one of its values |
| `font` | Compares the first family of the stack (`Inter, system-ui` passes `font.sans = Inter`) |
| `prefer-component` | Skips the component itself, its instances, and anything inside them |

Instance copies (`sourceId`) and library nodes (`libraryRef`) are not checked, so findings stay on the component itself.

### Suggestions

When suggesting a replacement, the linter picks the closest token in the allowed set whose `tokenMeta.type` fits the property (a token without a type fits any property):

- Colors: RGB distance
- Numbers: absolute difference
- Fonts: same first font family

### UI placement and inherited sections

The app displays lint findings in **Review** (the document properties panel), where lint already lives, instead of on the node's own field as drawn on the board. The **Design system** page counts local findings per rule.

Inherited sections on the **Design system** page stay empty until the libraries work loads libraries in the app, though `lint_design` already enforces inherited rules on the server.

## Consequences

- Agents make one call instead of reading the outline, searching through nodes, and guessing the workspace's rules.
- Both cores add one optional document field, and documents without it behave as before. (The initial design assumed no SQLite migration, like `tokenMeta`; PAP-A-142 later added Go migration 4, as noted above.)
- The virtual page introduces a view without nodes to an app where every other page is a node. The page list, links (PAP-A-125), and per-page snapshots (ADR 0008) must treat it accordingly.
- If option B were chosen instead, the cost would shift to history and sync noise, and the linter would have to ignore the generated page.
