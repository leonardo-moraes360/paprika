🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0007-bibliotecas-de-componentes.md)

# ADR 0007: Component libraries (a library entity, loaded into workspaces, read-only there)

- **Status:** Accepted (maintainer's decisions of 2026-11-25 and 2026-12-03, see Decisions)
- **Date:** 2026-12-03 (proposal of 2026-11-25, rewritten after the maintainer's decision)
- **Backlog:** PAP-A-145 (this ADR), PAP-A-146 (create and publish), PAP-A-147 (load and update), PAP-A-148 (UI), PAP-A-149 (team mode), section AI
- **Code today:** `server/internal/core/component.go`, `component_props.go` (components, instances, props, overrides), `server/internal/server/store.go` and `migrations/` (documents in SQLite, goose, ADR 0014), `apps/web/src/overview/` (overview and its sidebar), `apps/web/src/lib/node-link.ts` (links to a node, PAP-A-125)
- **Related:** [ADR 0019](0019-design-system.md) (design system of one workspace), [ADR 0018](0018-team-roles.md) (roles)

## Context

A component exists only inside one document: a frame with `component: true`, and instances are frames with `instanceOf: "<local id>"`, children copied with `sourceId` and `overrides` keyed by source id. `create_instance` finds a component only in the same document.

Drawing the new app UI in November showed the cost: 39 components and about 1,000 instances across 28 boards were copied from the brand guide by script; nothing linked a copy to its source, re-running the script changed instance ids, nested dependencies were resolved by hand, and redrawing a guide page wiped 14 components because there is no upsert.

## Decisions

1. **2026-11-25, linked copy.** A workspace that uses a library component keeps a read-only copy of it, and instances keep a local `instanceOf`. Rendering, export, history, team sync and WASM do not change, and an exported `.paprika.json` stays self-contained.
2. **2026-12-03, a library is an entity of its own** (the maintainer's words, summarized):
   - Libraries appear in the overview sidebar as **Libraries**. A library behaves like a workspace (it opens on the canvas, has pages, history, agents), except that its focus is shareable components.
   - A regular workspace can **load** one or more libraries and use their components.
   - A component can only be changed in its library. In the workspaces that use it, it is **read-only**.
   - To cut friction, a library component has a **link** that goes straight to it in its library, and a way to **return** to where you came from.

3. **2026-12-03, published versions.** A change in a library reaches the workspaces that loaded it only through a published version that each workspace accepts (see [Propagation](#propagation-published-versions)).

## Model

- **Library:** a document with `kind = "library"`. Same storage, canvas, pages, history, undo per author and team sync as a workspace. It is listed under **Libraries** in the overview sidebar and not among workspaces. Every `component: true` in it is shared, except those marked `libraryHidden: true` (drafts, internal parts). A library can load other libraries (an icon library inside a brand library).
- **Component key:** the component's node id in the library. Stable, so renaming or moving it keeps every link.
- **Load:** a workspace records which libraries it loaded. Loading is explicit (**Load library…** in the workspace) or happens on first use through the MCP. Unloading detaches the instances (they become plain frames), with a two-step confirmation like deleting a workspace.
- **Linked copy:** when a workspace uses a component, the component and every component it depends on are copied into a system page "Libraries" of that workspace (hidden from the page list), with `libraryRef: {libraryId, key, version}`. Instances point to the copy with a local `instanceOf`, so props, variants, slots, overrides and nested instances work as today.
- **Read-only:** an edit to a linked copy, from the canvas or the MCP, is refused with "edit it in <library>" and the link. Instances keep what instances allow today: prop values, overrides, slots, detach.
- **Tokens:** tokens used by the components come along as linked tokens (`tokenMeta.library`), read-only. A name clash with a different value is listed when loading; the person or agent picks `prefix` (`brand/color.accent`) or `keep-local`.
- **Removed at the source:** a component deleted from the library stays in each consumer marked "removed from the library"; no instance breaks.
- **Converting what exists:** the brand guide lives today as pages of the "Paprika" workspace. **Move to a new library** takes the chosen pages' components into a new library and turns the originals into instances of it, keeping the instance ids that already point to them.

## Going to the library and coming back

- Every library component and every instance of one shows its origin: a row **From: <library>** in Properties, plus **Open in library** in that row, in the canvas context menu and in the layers menu.
- **Open in library** opens the library on the component, with the link of PAP-A-125 (`/w/<library>?page=<page>&node=<key>`) plus `from=`, which carries where you were: workspace, page, selection and viewport. Opening a link does not change the server's active workspace (PAP-A-005).
- While a `from` is present, the library's canvas shows a bar **Back to <workspace>**. Going back restores the page, selection and viewport. The bar also appears in the browser history, so the browser's Back works the same way.
- Agents get the same link in `get_component` and in a refused edit, and `open_workspace` accepts it.

## Storage

A goose migration (ADR 0014) adds `documents.kind` (`workspace` by default, or `library`), `library_loads` (workspace, library, loaded version, skipped version), `library_versions` (immutable snapshot and change summary per version), `library_components` (per version, with an FTS5 index for search; FTS5 is available in `modernc.org/sqlite` v1.63.0, tested), plus `library_thumbs`. Linked copies are ordinary rows in `nodes`. Deleting a library that is loaded somewhere returns 409 with the list; archiving stays allowed.

## MCP

| Tool | Input | Returns |
| --- | --- | --- |
| `create_library` (new) | `name`, `description`, `fromWorkspace?` + `pages?` | a new library; with `fromWorkspace` it moves those pages' components into it |
| `list_libraries` (new) | `query?` | libraries, component count, version, which are loaded in the current workspace |
| `load_library` / `unload_library` (new) | `libraryId`, `workspaceId?`, `onConflict?` | what was loaded; unloading asks for the two-step confirmation |
| `search_components` (new) | `query`, `libraryIds?`, `includeLocal` (default true), `props?`, `limit` | components by relevance: library, key, name, description, props and variants, size, thumbnail, whether it is loaded here, instance count |
| `get_component` (new) | `libraryId`, `key` | full spec: summarized tree, props, slots, tokens used, dependencies, usage notes, thumbnail, the link to it |
| `create_instance` (extended) | `libraryId` + `key` instead of `componentId` | as today; loads the library and brings the copy when missing |
| `create_component` (extended) | `libraryId`, `key?` | creates the component in the library without changing the active workspace; with an existing `key` it updates in place (upsert), keeping ids and instances |

Plus the version tools: `publish_library {libraryId, notes, dryRun?}` (version and summary; `dryRun` also lists frames named like components that are not components), `get_library_updates {workspaceId?}` (per loaded library: current and new version, summary, affected instances) and `update_library {libraryId, version? | skip: true}` (what was swapped, lost overrides with reasons, the history step). The guide gains three rules: search before drawing a control, create what is missing in the library and tell the person, never copy a library component's tree. `lint_design` gains `library-duplicate`.

## UI (PAP-A-148)

Drawn first in the local Paprika with the guide's components; the 2026-11-25 frames are redrawn for this model:

1. Overview sidebar with **Libraries** and the library cards (component count, how many workspaces load it).
2. A library open on the canvas: the same editor, with a "Library" badge and the shared components marked.
3. **Load library…** in a workspace and the Libraries panel with search and drag to the canvas.
4. An instance's **From: <library>** row with **Open in library**, and the read-only notice on a linked copy.
5. The **Back to <workspace>** bar in the library.
6. **Publish version** in the library (what changed since the last version, notes) and **Update available** in a consumer (before and after per component, affected instances, Update or Skip this version).

## Propagation: published versions

- Editing a library changes only the library. A consumer keeps the version it loaded.
- **Publish version** creates an immutable version: an increasing number, notes, a summary (components added, changed, removed; tokens changed) and a snapshot of the components, their dependencies, the tokens and modes they use and their fonts.
- Each consumer sees **Update available** with the summary and how many instances each change touches. **Update** swaps the linked copies in one undo step, keeping instance ids and every override whose target still exists; lost overrides are listed with the reason. **Skip this version** is remembered; the next version notifies again.
- `lint_design` gains `library-outdated` when a loaded library has a newer version.
- Considered and not chosen: **live** (every saved change reaches every consumer at once; it can break instances in workspaces nobody is looking at, with nothing to undo there) and **live with pinning**.

## Out of this ADR

Libraries between team peers (PAP-A-149: only admins and editors change a library, versions or changes as signed envelopes), libraries from another server by URL, and code components from the user's repository.

## Amendment (2026-12-03): the design system travels with the library

The library also holds its design system ([ADR 0019](0019-design-system.md), amendment): rules publish with the components and tokens in every version, consumers see them read-only on their Design system page next to their local rules, and `get_design_system` marks each item's source.

## Consequences

- Agents search and reuse instead of copying trees; a script that redraws a guide page stops destroying components (upsert by key).
- A library is a document like any other, so the canvas, history, team sync and the MCP work on it with no new editor.
- `documents.kind` touches the overview, `list_workspaces` (libraries are listed apart) and the active-workspace logic.
- The "Libraries" system page in each consumer is a page that is not in the page list (like the design system's virtual page, ADR 0019); the page list and the per-page snapshot need to know about both.
