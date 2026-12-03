🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0007-bibliotecas-de-componentes.md)

# ADR 0007: Component libraries across workspaces (published versions, linked copies)

- **Status:** Proposed. The linked-copy model was decided by the maintainer on 2026-11-25; where a library comes from is open (see Options).
- **Date:** 2026-12-03 (proposal of 2026-11-25, reviewed against `main` after the workspaces were merged into one)
- **Backlog:** PAP-A-145 (this ADR), PAP-A-146 (publish and search), PAP-A-147 (use and update), PAP-A-148 (UI), PAP-A-149 (team mode), section AI
- **Code today:** `server/internal/core/component.go`, `component_props.go` (components, instances, props, overrides), `server/internal/server/store.go` (nodes per document in SQLite), `server/internal/server/migrations/` (goose, ADR 0014)
- **Related:** [ADR 0019](0019-design-system.md) (design system of one workspace), [ADR 0018](0018-team-roles.md) (roles)

## Context

A component exists only inside one document: a frame with `component: true`, and instances are frames with `instanceOf: "<local id>"`, children copied with `sourceId` and `overrides` keyed by source id. `create_instance` finds a component only in the same document; there is no table for libraries, versions or links.

What happened when the new app UI was drawn in November shows the cost: 39 components and about 1,000 instances across 28 boards were copied from the brand guide by script; nothing linked a copy to its source, re-running the script changed instance ids, nested dependencies (Button inside Key) were resolved by hand, and redrawing a guide page wiped 14 components because there is no upsert.

Two decisions already stand:

1. **2026-11-25, linked copy.** The consumer keeps a read-only copy of each used component and instances keep a local `instanceOf`, instead of the remote `instanceOf = {library, version, componentId}` of 2026-11-22. Rendering, export, history, team sync and WASM do not change, and an exported `.paprika.json` stays self-contained.
2. **2026-12-03, one workspace.** The maintainer merged his eight workspaces into one, "Paprika" (42 pages). The brand guide is now a set of pages inside it.

The second fact reopens the question the 2026-11-25 proposal left unanswered: what a library is published from.

## Options for the source of a library

### A. Chosen pages of a workspace (recommended)

A library is an entity with a name and a source: one workspace plus the pages that hold its components. Every `component: true` on those pages enters the library, except those marked `libraryHidden: true`. The brand guide becomes the library "Paprika brand" without splitting the "Paprika" workspace, and drafts on other pages stay out. A workspace can be the source of more than one library (brand, icons).

### B. A source workspace of its own (the 2026-11-25 recommendation)

One library per workspace, everything in it with `component: true` is published. Simple to explain, but the guide would have to move back into a workspace of its own, undoing today's merge.

### C. Every workspace publishes itself

No library entity: any workspace can be linked from another and exposes all its components. No setup, but drafts and internal parts leak into every consumer, and the "Paprika" workspace would publish the app's work-in-progress next to the brand components.

## Model (with A)

- **Library:** `id`, name, description, source workspace, source pages.
- **Component key:** the node id in the source. Stable across versions, so renaming or moving a component keeps the link.
- **Version:** an increasing integer, immutable, with notes and a summary (components added, changed, removed; tokens changed). It stores a snapshot: the component subtrees, every component they depend on, the tokens and modes they use, and their fonts. Publishing changes nothing in consumers.
- **Link:** a workspace linked to a library at a version. Created on first use of one of its components, or by hand.
- **Linked copy:** in the consumer, used components live in a system page "Libraries" (hidden from the normal page list) with `libraryRef: {libraryId, key, version}`. Read-only: an edit returns "edit it in <library> (<workspace>)". Instances point to it with a local `instanceOf`, so props, variants, slots, overrides and nested instances work as today. Dependencies come along on their own.
- **Update:** a new version shows "update available" with the summary and how many instances each change touches. Accepting swaps the linked copies in one undo step, keeping instance ids and every override whose target still exists; lost overrides are listed with the reason. A component removed at the source stays in the consumer marked "removed from the library"; no instance breaks. Skipping a version is remembered; the next one notifies again.
- **Tokens:** tokens used by the components enter the consumer as linked tokens (`tokenMeta.library`), read-only. A name clash with a different value fails the link with the list of conflicts; the agent picks `onConflict: "prefix"` (`brand/color.accent`) or `"keep-local"`.
- **Unlink:** removes the link and detaches the instances, with a two-step confirmation like deleting a workspace.
- **Within one workspace:** a library whose source is the same workspace needs no copy; `create_instance {libraryId, key}` resolves to the local master. This is the common case for the maintainer today.

## Storage

A goose migration (ADR 0014) adds `libraries`, `library_pages`, `library_versions`, `library_components` with an FTS5 index (`library_components_fts`; FTS5 is available in `modernc.org/sqlite` v1.63.0, tested), `library_thumbs` and `library_links`. No existing column changes. Linked copies are ordinary rows in `nodes`, so a consumer's export stays self-contained. Deleting a source workspace that has consumers returns 409 with the list; archiving stays allowed.

## MCP

| Tool | Input | Returns |
| --- | --- | --- |
| `search_components` (new) | `query`, `libraryIds?`, `includeLocal` (default true), `props?`, `limit` | components by relevance: library, key, name, description, props and variants, size, thumbnail URL, whether it is linked here, instance count |
| `get_component` (new) | `libraryId`, `key`, `version?` | full spec: summarized tree, props, slots, tokens used, dependencies, usage notes, thumbnail |
| `list_libraries` (new) | `query?` | libraries, latest version, component count, source, link to the current workspace |
| `create_library` (new) | `name`, `description`, `workspaceId`, `pages` | the library, still without a version |
| `publish_library` (new) | `libraryId`, `notes`, `dryRun?` | version and summary; `dryRun` lists frames named like components that are not components |
| `get_library_updates` (new) | `workspaceId?` | per link: current and new version, summary, affected instances |
| `update_library` (new) | `libraryId`, `version?` or `skip: true`, `onConflict?` | what was swapped, lost overrides with reasons, the history step |
| `create_instance` (extended) | `libraryId` + `key` instead of `componentId` | as today; creates the link and the copy when missing |
| `create_component` (extended) | `libraryId`, `key?` | creates the component on a source page; with an existing `key` it updates in place (upsert), keeping ids and instances |

None of them changes the active workspace. Unlinking stays in `apply_ops` with the two-step confirmation. The guide gains three rules: search before drawing a control, create missing components in the library and tell the person, never copy a library component's tree. `lint_design` gains `library-duplicate` and `library-outdated`.

## UI (PAP-A-148)

Six frames, light and dark, were drawn on 2026-11-25 (overview filter, Library panel, library instance in Properties, publish dialog, update available, manage libraries) and wait for the maintainer's approval. They are redrawn with the guide's components where option A changes them (choosing source pages when creating a library).

## Out of this ADR

Libraries between team peers (PAP-A-149: versions as blobs, signature of who published, only admins and editors publish), libraries from another server by URL, and code components from the user's repository.

## Consequences

- Agents search and reuse instead of copying trees; a script that redraws a guide page stops destroying components (upsert by key).
- Consumers never change until they accept an update, and every update can be undone.
- Snapshots cost a few hundred KB per version for a 40-component guide; if that grows, store diffs between versions.
- The system page "Libraries" is the second page that is not a normal page (after the design system's virtual page, ADR 0019); the page list and the per-page snapshot need to know about both.
