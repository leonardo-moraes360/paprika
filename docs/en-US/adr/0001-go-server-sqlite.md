🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0001-servidor-go-sqlite.md)

# ADR 0001: Go server with SQLite storage

> Note (2026-11): `web-legacy`, the app mentioned in this record, was replaced by `apps/web` and removed from the repository. Paths to it below are historical and no longer resolve.

- Status: accepted (2026-11-21); amended 2026-11-21 (see [Follow-up](#follow-up-typescript-server-removed))
- Scope: `server/` (new). The TypeScript server (`packages/server`) and core (`packages/core`) stay as they are.

## Context

The owner asked to reimplement the Paprika server in Go while keeping the same contract: MCP tools, the `.paprika.json` format, atomic operations with shared undo/redo, live WebSocket sync for the canvas, lint, and export.

While that work was underway, the owner asked where Paprika stored its data (at the time, only in the JSON file) and chose SQLite. When asked what role SQLite should play, the owner picked "SQLite only; JSON through import/export".

## Decision

### CLI binary

One Go binary (`server/cmd/paprika`) handles `serve`, `mcp` (stdio), `import`, `export`, and `list`.

### SQLite storage

SQLite is the Go server's only storage, using the pure-Go driver `modernc.org/sqlite` (no cgo). One database can hold several documents, and each server process serves one of them via `--doc` (default: the most recently updated).

The database has five tables:

- `documents`
- `tokens`
- `nodes` (one row per node, with the validated JSON plus `type`/`name`/`parent_id` columns for plain SQL queries)
- `history` (undo and redo stacks)
- `meta`

### JSON import and export

`.paprika.json` files only enter or leave the database through `paprika import`, `paprika export`, and `GET /api/export`. There is no automatic JSON mirror and no file watching.

`paprika export` produces output identical byte for byte to the TypeScript server's file (`JSON.stringify(doc, null, 2)` plus a trailing newline), so documents can still be versioned with git.

### Transactions, history, and multi-process sync

- Both the undo and redo stacks commit in the same SQLite transaction as the document change, so undo/redo survives restarts.
- Every write commits to SQLite before the server acknowledges it (MCP tools, `POST /api/ops`, and WebSocket `ack`). If the commit fails, the server rolls back its in-memory state.
- Two processes on the same database (for example, `paprika serve` and `paprika mcp` over stdio) see each other's commits by polling `PRAGMA data_version` and reloading the document and history when another connection commits. This replaces the TypeScript server's file watcher.

### TypeScript core parity

`packages/core` stays the reference implementation. `server/internal/core` ports `@paprika/core` (schema, `applyOps`, `History`, `nodeStyle`, render/export, lint, outline, and path), and validation messages come from a small port of zod v4 (`internal/zod`) so agents get the exact same errors.

Parity is locked by golden fixtures generated from the TypeScript core (`server/scripts/gen-golden.mjs`), which Go tests must match byte for byte:

- 72 operation cases
- 23 documents (outline, lint, HTML, React, and CSS per node)
- 21 paths
- Colors
- 25 seeded random runs (500 steps of transactions, undo, and redo)

### Shared MCP contract

`server/scripts/gen-contract.mjs` extracts `tools/list`, instructions, and server info from the TypeScript server into `server/contract/mcp.json`. The Go binary embeds that file and serves it verbatim.

## Consequences

- The canvas (`web-legacy`) stays unchanged and still uses the TypeScript `nodeStyle`; the Go server serves its build.
- Any change to `packages/core` or the MCP tools requires running `pnpm go:golden` and keeping `pnpm go:test` passing. `pnpm check:go` fails if the fixtures are stale.
- The same black-box suites run against both servers: `packages/server/test/external/parity.test.ts` and the canvas E2E suite (`PAPRIKA_SERVER_BIN=…`).
- Screenshots use headless Chromium over CDP (`chromedp`), found via `PAPRIKA_CHROMIUM`, Playwright's browser cache, or the system.

### Differences from the TypeScript server

- Storage uses SQLite instead of a JSON file.
- `/api/health` reports the database path in `file`, plus `storage` and `docId`.
- `GET /api/export` is added as an extra endpoint.
- `GET /mcp` returns 405 because the server is stateless and has no standalone SSE stream.
- History keeps the entry when an undo fails instead of dropping it.

## Alternatives considered

| Alternative | Trade-off |
| --- | --- |
| SQLite as the source, mirroring JSON on every change (recommended at first) | Keeps the git workflow automatic, but two sources of truth would need conflict handling. Not chosen by the owner. |
| JSON as the source, SQLite only for history | Smallest change, but does not answer "store the data in a database". |
| Running the TypeScript core inside Go (goja/V8) to avoid a port | Avoids duplicated logic, but is heavy, slower, and hard to debug. Golden fixtures give the same guarantee. |

## Follow-up: TypeScript server removed

On 2026-11-21, the owner decided to keep only the Go server.

- `packages/server` was deleted. The black-box suites moved to `packages/e2e` and run only against the Go binary (`test:api`, the former parity suite, and `test:e2e`). CI runs each suite once instead of once per server.
- The shared MCP contract changed: with no TypeScript server left to extract from, `server/contract/mcp.json` and `guide.pt-BR.md` are now the contract itself, edited by hand and checked by `packages/e2e/test/api.test.ts`. `scripts/gen-contract.mjs` became `scripts/gen-measure.mjs`, which only copies the measure script from `@paprika/core`.
- TypeScript core parity stays as decided: `packages/core` is still the reference (the canvas runs it), and the golden fixtures still lock the Go port to it.
