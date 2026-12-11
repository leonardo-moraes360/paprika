🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0007-bibliotecas-de-componentes.md)

# ADR 0007: Component libraries

| Field | Details |
| --- | --- |
| Status | Accepted (maintainer decisions of 2026-11-25 and 2026-12-03; see Decisions) |
| Date | 2026-12-03 (proposal from 2026-11-25, rewritten after the maintainer's decision) |
| Backlog | PAP-A-145 (this ADR), PAP-A-146 (create and publish), PAP-A-147 (load and update), PAP-A-148 (UI), PAP-A-149 (team mode), section AI |
| Related | [ADR 0019](0019-design-system.md) (design system of one workspace), [ADR 0018](0018-team-roles.md) (roles) |

Relevant existing code:

- `server/internal/core/component.go` and `component_props.go` (components, instances, props, overrides)
- `server/internal/server/store.go` and `migrations/` (documents in SQLite, goose, ADR 0014)
- `apps/web/src/overview/` (overview and sidebar)
- `apps/web/src/lib/node-link.ts` (links to a node, PAP-A-125)

## Context

Currently, a component exists only inside a single document: it is a frame with `component: true`. Instances are frames with `instanceOf: "<local id>"`, children copied with `sourceId`, and `overrides` keyed by source id. `create_instance` only looks for components within the same document.

Drawing the new app UI in November exposed the cost of that design. A script copied 39 components and about 1,000 instances across 28 boards from the brand guide, which caused several problems:

- Nothing linked a copy back to its source component.
- Re-running the script changed instance ids.
- Nested dependencies had to be resolved by hand.
- Redrawing a guide page wiped 14 components because there is no upsert.

## Decisions

### Linked copies (2026-11-25)

A workspace that uses a library component stores a read-only local copy of it, and instances keep a local `instanceOf`. Rendering, export, history, team sync, and WASM stay unchanged, and exported `.paprika.json` files remain self-contained.

### Libraries as standalone entities (2026-12-03)

Summarized from the maintainer's decision:

- Libraries appear in the overview sidebar under **Libraries**. A library works like a workspace (it opens on the canvas and has pages, history, and agents), focused on shareable components.
- A regular workspace can load one or more libraries and use their components.
- A component can only be edited inside its source library. In workspaces that use it, the component is read-only.
- Every library component has a link that opens it directly in its library, along with a way to return to where you came from.

### Published versions (2026-12-03)

Changes made in a library reach the workspaces that loaded it only through a published version that each workspace accepts (see [Propagation](#propagation-published-versions)).

## Model

### Library documents and component keys

A library is a document with `kind = "library"`. It uses the same storage, canvas, pages, history, per-author undo, and team sync as a regular workspace. In the overview sidebar, it appears under **Libraries** and is excluded from the workspace list.

Every `component: true` node in a library is shared, except nodes marked `libraryHidden: true` (for drafts or internal parts). A library can also load other libraries, such as an icon library inside a brand library.

A component's key is its node id in the library. Because this id stays stable, renaming or moving the component preserves every link to it.

### Loading, linked copies, and read-only edits

Each workspace records which libraries it has loaded. Loading happens explicitly via **Load library…** in the workspace, or automatically on first use through the MCP. Unloading a library detaches its instances (turning them into plain frames) and requires a two-step confirmation, like deleting a workspace.

When a workspace uses a library component, Paprika copies that component and every component it depends on into a hidden "Libraries" system page in that workspace (omitted from the page list). Each copy carries `libraryRef: {libraryId, key, version}`. Instances point to this copy with a local `instanceOf`, so props, variants, slots, overrides, and nested instances work the same way as today.

Any edit to a linked copy, whether from the canvas or the MCP, is refused with "edit it in <library>" and a link to the source. Instances still support every normal instance action: editing prop values, applying overrides, filling slots, and detaching.

### Tokens and removed components

Tokens used by library components come along as read-only linked tokens (`tokenMeta.library`). When a library token clashes in name with a local token that has a different value, Paprika lists the conflict during loading; the person or agent chooses `prefix` (such as `brand/color.accent`) or `keep-local`.

If a component is deleted from its source library, its linked copy stays in each consumer marked "removed from the library" so no instance breaks.

### Converting existing workspaces

Today, the brand guide lives as pages inside the "Paprika" workspace. **Move to a new library** moves the components from selected pages into a new library and turns the originals into instances of it, keeping the instance ids that already point to them.

## Going to the library and coming back

Every library component and every instance displays its origin as a **From: <library>** row in Properties. **Open in library** is available in that row, in the canvas context menu, and in the layers menu.

**Open in library** opens the library directly on the component using the PAP-A-125 node link (`/w/<library>?page=<page>&node=<key>`) plus a `from=` parameter that stores where you came from: workspace, page, selection, and viewport. Opening a link does not change the server's active workspace (PAP-A-005).

While `from` is present, the library canvas displays a **Back to <workspace>** bar that restores your previous page, selection, and viewport. The navigation also enters browser history, so the browser's Back button works the same way.

Agents receive the same link from `get_component` and in refused edit errors, and `open_workspace` accepts it.

## Propagation: published versions

Editing a library changes only the library itself. Every consumer stays on the version it loaded until it accepts an update.

**Publish version** creates an immutable version with an increasing number, release notes, a change summary (components added, changed, or removed; tokens changed), and a snapshot of the components, their dependencies, the tokens and modes they use, and their fonts.

Each consumer sees **Update available** with the summary and the number of instances affected by each change. **Update** swaps the linked copies in a single undo step, keeping instance ids and every override whose target still exists; any lost overrides are listed with their reason. **Skip this version** saves that choice until the next published version notifies the workspace again.

`lint_design` adds a `library-outdated` check when a loaded library has a newer version.

Two alternatives were considered and rejected: live propagation (where every saved change reaches every consumer right away, which can break instances in workspaces nobody is watching, with no undo step there) and live propagation with pinning.

## UI (PAP-A-148)

The UI is drawn first in local Paprika using the brand guide's components, redrawing the 2026-11-25 frames for this model:

1. Overview sidebar with **Libraries** and library cards showing component count and how many workspaces load each library.
2. A library open on the canvas: the same editor, with a "Library" badge and shared components marked.
3. **Load library…** in a workspace, plus the **Libraries** panel with search and drag to the canvas.
4. An instance's **From: <library>** row with **Open in library**, and the read-only notice on linked copies.
5. The **Back to <workspace>** bar inside the library.
6. **Publish version** in the library (changes since the last version and notes) and **Update available** in a consumer (before and after per component, affected instances, and **Update** or **Skip this version**).

## MCP

### Tools

| Tool | Input | Returns |
| --- | --- | --- |
| `create_library` (new) | `name`, `description`, `fromWorkspace?` + `pages?` | A new library; with `fromWorkspace`, moves those pages' components into it |
| `list_libraries` (new) | `query?` | Libraries with component count, version, and which ones are loaded in the current workspace |
| `load_library` / `unload_library` (new) | `libraryId`, `workspaceId?`, `onConflict?` | What was loaded; unloading asks for the two-step confirmation |
| `search_components` (new) | `query`, `libraryIds?`, `includeLocal` (default `true`), `props?`, `limit` | Components by relevance: library, key, name, description, props and variants, size, thumbnail, whether it is loaded here, and instance count |
| `get_component` (new) | `libraryId`, `key` | Full spec: summarized tree, props, slots, tokens used, dependencies, usage notes, thumbnail, and the link to it |
| `create_instance` (extended) | `libraryId` + `key` instead of `componentId` | Same as today; loads the library and brings the copy when missing |
| `create_component` (extended) | `libraryId`, `key?` | Creates the component in the library without changing the active workspace; with an existing `key`, updates in place (upsert), keeping ids and instances |
| `publish_library` (new) | `libraryId`, `notes`, `dryRun?` | Version and change summary; `dryRun` also lists frames named like components that are not components |
| `get_library_updates` (new) | `workspaceId?` | Per loaded library: current and new version, summary, and affected instances |
| `update_library` (new) | `libraryId`, `version?` or `skip: true` | What was swapped, lost overrides with reasons, and the history step |

### Design guide and linting

The design guide adds three rules for agents:

- Search before drawing a control.
- Create missing components in the library and tell the person.
- Never copy a library component's tree.

`lint_design` also adds a `library-duplicate` check.

## Storage

A goose migration (ADR 0014) extends the schema:

| Table or column | Purpose |
| --- | --- |
| `documents.kind` | Document kind: `workspace` by default, or `library` |
| `library_loads` | Workspace, library, loaded version, and skipped version |
| `library_versions` | Immutable snapshot and change summary per version |
| `library_components` | Components per version, with an FTS5 index for search (FTS5 is available and tested in `modernc.org/sqlite` v1.63.0) |
| `library_thumbs` | Component thumbnails |

Linked copies are stored as ordinary rows in `nodes`. Deleting a library that is still loaded in any workspace returns `409` with the list of workspaces; archiving remains allowed.

## Out of this ADR

- Sharing libraries between team peers (PAP-A-149: only admins and editors change a library, with versions or changes as signed envelopes).
- Libraries loaded from another server by URL.
- Code components from the user's repository.

## Amendment (2026-12-03): the design system travels with the library

A library also holds its design system ([ADR 0019](0019-design-system.md), amendment). Its rules publish alongside components and tokens in every version, appear read-only on each consumer's Design system page next to local rules, and include their source in `get_design_system`.

## Consequences

- Agents search and reuse components instead of copying their trees, and scripts that redraw a guide page stop destroying components because upsert updates by key.
- Because a library is a document like any other, the canvas, history, team sync, and MCP work on it without a new editor.
- `documents.kind` affects the overview, `list_workspaces` (libraries are listed separately), and the active-workspace logic.
- Each consumer's "Libraries" system page stays out of the page list, like the design system's virtual page from ADR 0019; both the page list and per-page snapshots need to know about both.
