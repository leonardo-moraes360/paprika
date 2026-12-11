🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0008-snapshot-por-pagina.md)

# ADR 0008: Open a workspace one page at a time

> Note (2026-11): `apps/web` replaced `web-legacy`, which has been removed from the tree. Any paths referencing `web-legacy` below are historical and no longer resolve.

- Status: Accepted (implemented 2026-11-28, PAP-A-071; reopen from cache 2026-11-30, PAP-A-073)
- Date: 2026-11-26
- Code: `server/internal/server` (`serveWS`, outbox, delta), `web-legacy/src/useDocument.ts` and the consumers of `doc.nodes`
- Backlog: PAP-A-071 (this ADR), PAP-A-070 (compression, done), PAP-A-072 (cold open on the server)

## Context

When a tab opens `/w/<id>`, it sends `{"type":"view"}` and the server replies with a single `{"type":"doc"}` message with the whole workspace: every page, node, token, and asset. After that initial load, only deltas flow (PAP-A-057). Because the first message ships everything, initial load time grows with the whole workspace even though the user is looking at one page.

Measured on 2026-11-26 (main 994e913, headless Chromium, DOM renderer):

| Workspace | Nodes | Snapshot JSON | On the wire with deflate (PAP-A-070) | Time to ready, local |
|---|---|---|---|---|
| Maintainer's real workspace | 17,139 | 8.4 MB | 1.25 MB | 1.1 s |
| 3× copy | 51,417 | 25.3 MB | 3.8 MB | 2.5 s |
| 6× copy | 102,834 | 50.7 MB | 7.6 MB | 5.0 s |

Deflate shrinks the payload, yet wire size still scales with the entire document. Parse and render time in the tab scale the same way. With the CPU slowed 4×, the real workspace takes 3.1 s to appear, and only 0.6 s of that is transfer time.

The active page accounts for a small share of the workspace. Counting its own nodes, the component masters its instances reference (`sourceId` and `instanceOf`, recursively), and those masters' ancestors gives these numbers on the real workspace:

| Page of the real workspace | Nodes sent | From other pages | JSON | With deflate |
|---|---|---|---|---|
| 2 · Editor (largest) | 4,532 | 1,025 | 2.72 MB (33%) | 0.51 MB |
| 3 · Overview e estados | 3,616 | 579 | 1.70 MB (20%) | 0.29 MB |
| 6 · Correções do canvas | 2,592 | 405 | 1.19 MB (14%) | 0.18 MB |
| Capa | 91 | 0 | 0.04 MB (0%) | 0.01 MB |

### Rejected alternatives

| Option | Finding |
|---|---|
| Chunking the same message | Sends the same bytes and cannot speed up rendering, because the tab still needs the full JSON before parsing. It only makes a progress bar possible. |
| Binary format (MessagePack, CBOR) | About 20% smaller raw and almost unchanged after deflate. Parsing in JS is slower than native `JSON.parse`, and every consumer would have to change. |
| Omitting default values on the wire | 16% smaller raw, 10% smaller after deflate. |

## Decision

### 1. The snapshot on open carries the open page and what it depends on

The tab announces page-level loading in `hello` with `"pages": true`, then names the target page in `view` (`{"type":"view","workspaceId":…,"pageId":…}`). If `pageId` is omitted, the server picks the first page. The server responds with the usual `doc` message plus a `partial` field:

```json
{"type":"doc","doc":{…},"version":812,"partial":{"loaded":["<pageId>"]}, …}
```

`doc` keeps its existing shape (`format`, `id`, `name`, `tokens`, `modes`, `tokenMeta`, `rootIds`, `nodes`), while `nodes` holds only:

1. Every page node as a stub with its `children` list, so the page list and its ordering stay complete.
2. The subtree of each loaded page.
3. The dependency closure of that subtree: the master of each instance (`sourceId`, `instanceOf`), recursively, together with each master's subtree and ancestors up to its page.

Tokens, modes, and token metadata are always sent whole because they are small and every page reads them. Assets (inline images) follow the nodes that reference them.

### 2. Other pages load on demand

When the user switches to another page, the tab sends `{"type":"page","pageId":…,"reqId":…}`. The server replies with `{"type":"nodes","id":<workspaceId>,"version":<head>,"pageId":…,"nodes":{…}}` with that page's subtree and dependency closure, and adds the page to the connection's loaded set.

If the tab is behind `version`, it applies its queued deltas first. If it is ahead or missed a delta, it requests a resync just as before.

While the request is in flight, the page list marks the page as loading. Once the open page has rendered and the tab is idle, the client may optionally prefetch the remaining pages one at a time.

### 3. The server filters deltas per connection

Each WebSocket connection tracks its set of loaded pages. When the server sends a delta to a partial connection, it includes only nodes belonging to loaded pages plus any node that the edit pulls into the closure (for example, an instance created on a loaded page whose master lives on an unloaded page).

Removals are always sent, since deleting an ID the tab does not hold is a no-op. Filtering on the server keeps the closure rule in one place, right beside the core that already knows `sourceId` and `instanceOf`.

### 4. Full snapshots stay the default

Any client that does not announce `"pages": true` still receives the entire document. That covers older tabs, the e2e harness, scripts, and other `/ws` consumers.

Server-side interfaces keep operating on the full document: MCP (`/mcp`), `/api/document`, `/api/export`, and team sync (between the server and `paprika-sync`). Agents are unaffected.

### 5. Tab features that read the whole document

These features read all of `doc.nodes` and each needs its own strategy:

| Feature | Where | Proposal |
|---|---|---|
| Render index, layers, selection | `renderIndex.ts`, `Layers.tsx`, `Canvas.tsx` | Already page-scoped; works on the loaded nodes |
| Lint | `lintRunner.ts`, `docLint.ts` | Lints the loaded pages; full lint stays in the MCP (`lint_design`) |
| Default names ("Rectangle 12") | `Canvas.tsx` | Numbered within the loaded nodes, or moved to the server on create |
| Fonts in use | `FontPicker.tsx` | Loaded pages, plus a list the server sends with the snapshot |
| Jump to a node on another page (pins, agent activity, history) | `App.tsx` `pageOfNodes` | The server sends a `pageOf` for ids it mentions; the tab loads that page, then jumps |
| Component library (insert an instance) | inspector and components panel | Master stubs (id, name, page, size) for every master, sent with the snapshot |
| Search across pages | not built yet | Done by the server when it exists |

## Consequences

- First-load cost stops growing with total page count and depends only on the open page and its dependencies. On the real workspace, that cuts the initial payload to 0% to 33% of the document.
- `doc` no longer means "the whole document" for partial clients. Every new tab feature that reads `doc.nodes` must decide whether it needs one page or all of them.
- The server keeps per-connection state (loaded pages) and computes a closure on every delta fan-out. That overhead must stay within the existing write budgets (`serverWriteMs` and `wsBytesPerWrite`).
- New performance budgets apply: on the worst case, initial wire bytes and time to ready scale with the open page size, and switching to an unloaded page renders its content in under 1 s locally.
- The interface needs loading states for pages in the page list and on the canvas. These states are drawn first in a local Paprika over MCP (AGENTS rule 6) before writing code.
- Rollout happens in stages: ship the server and contract behind the `hello` capability first, update the tab feature by feature, and then have the tab announce `"pages": true` by default.

## Implementation (2026-11-28)

### Server

`server/internal/server/pageview.go` handles closures, partial snapshots, `page` requests, and per-connection delta filtering, wired into `serveWS` and `wsoutbox.go`. Beyond `instanceOf` and every ID in `sourceId`, the closure also follows `slots` and connector ends. In `hello`, `renderer` became optional so a tab can announce `pages` before knowing its renderer.

### Tab

`apps/web/src/data/live/live-store.ts` announces `pages`, names the page in `view`, requests stub pages via `page` (`showPage`), merges incoming `nodes`, and tracks `loadedPages` and `loadingPages`. `loadPageOf(nodeId)` handles history jumps, and presence carries `pages` so jumps to agent activity work across pages.

### Loading UI

While a page loads, its row in the page list shows a spinner, the canvas displays a neutral strip, and the layers panel notes that layers arrive with the page. Design board: `docs/en-US/assets/boards/PAP-A-071/` (source: `docs/en-US/design/draw-page-loading.mjs`).

### Per-feature outcomes (section 5)

Lint, fonts in use, and default names work on the loaded pages. The app has no component library panel yet, so master stubs were unnecessary, and cross-page search does not exist yet. Idle prefetching of other pages was left out.

## Reopen from cache (PAP-A-073, 2026-11-30)

Reopening a workspace used to download it from scratch even when nothing had changed since the last visit. On 2026-11-30, the maintainer chose a version change log over a per-page hash: a hash would resend whole pages, whereas a change log sends only the nodes that changed.

### Change log

Every write that produces a usable delta also appends a row to `doc_changes` (`doc_id`, `version`, `change`). Each row records the keys set or deleted in each map (nodes, tokens, modes, token metadata, assets) and whether `name` or `rootIds` changed, without storing the values themselves. The server keeps the last 1000 versions of each workspace.

Some operations add no row: writes whose delta cannot be used (such as reorders or non-plain documents), imports, external writers, and team sync. Any resume attempt that crosses one of these gaps falls back to a snapshot.

### Resume contract

In `view`, the tab sends `since` (its cached version), `epoch`, and, for partial tabs, `cachedPages`. Every `view` ack now includes `workspaceId`, `epoch` (the workspace's `created_at`, so a deleted workspace recreated with the same ID counts as a new one), and `resumed`.

The server resumes only when all four conditions hold:

- `epoch` matches.
- `since` is at most the head version and at most 1000 versions behind.
- Every version after `since` has a row in `doc_changes`.
- At most 500 nodes were touched, or at most half of the document.

When all four hold, the server answers with one `delta` frame from `base = since` to head (with `actor` set to `server` and `kind` set to `reload`, so it does not count as activity). The payload depends on the connection type:

- Whole-document connection: the frame sets the current value of every key touched since `since` and deletes keys that were removed. When `since` equals head, the server sends an empty delta to signal no changes.
- Partial connection (`"pages": true`): the frame holds the touched nodes inside the closure of `cachedPages` at head, plus everything those nodes bring in: the subtree of any touched non-page node, and any referenced masters, slots, and connector ends along with their subtrees and ancestors. Touched nodes now outside the closure are deleted. The frame carries `loaded`, and the connection's page state switches to that closure so later deltas filter as usual.

If any condition fails, the server sends a snapshot as before and sets `resumed: false` in the ack.

### Client cache

`apps/web/src/data/live/doc-cache.ts` stores the latest version of up to 5 workspaces in IndexedDB. It saves after 2 s without changes and whenever the tab becomes hidden, and forgets a workspace when it is deleted.

On `view(id)`, the tab shows the cached document right away and sends `since`, `epoch`, and `cachedPages`. If a snapshot arrives instead, it always replaces the cached document, even at the same version. Every later `view` of that workspace sends the same fields, so reconnections and resyncs after a missed delta resume from the local version and skip a snapshot download.

### Measured savings

Measured on the 51,111-node worst case after 10 edits to a component's text repeated by 1000 instances:

| Scope | Snapshot | Cache resume |
|---|---|---|
| Whole document | 17.4 MB | 1.47 MB |
| One cached page | 1.20 MB | 0.17 MB |

An unchanged workspace costs one empty delta.
