🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0014-migracoes-sqlite-goose.md)

# ADR 0014: SQLite migrations with goose

- **Status:** Accepted (maintainer's choice, 2026-12-02: goose over golang-migrate and an in-house runner)
- **Date:** 2026-12-02
- **Code:** `server/internal/server/migrate.go`, `server/internal/server/migrations/`, `server/go.mod`

## Context

Before this ADR, `OpenDB` ran the whole schema with `CREATE TABLE/INDEX IF NOT EXISTS` on every open, then three `ALTER TABLE ADD COLUMN` guarded by `pragma_table_info` (`history.meta`, `documents.archived`, `documents.folder_id`), and wrote `meta.schema_version = '3'`. Nothing read that value. The pin tables lived in a second block (`pinsSQL`). The result:

1. An older binary opening a newer database went through silently.
2. A data migration (rewriting the JSON in `nodes.data`, the sprite layer rows of PAP-A-124) had no place.
3. A failure halfway kept what had already run.
4. `paprika serve` and `paprika mcp` on the same file could check and alter the same column at once.

The maintainer asked for an evaluation of golang-migrate. A spike on a copy of `server` (go 1.26, `CGO_ENABLED=0`, stripped binary) measured three options:

| | golang-migrate v4.20.1 | goose v3 | In-house runner |
|---|---|---|---|
| Pure Go on `modernc.org/sqlite` | Yes (`database/sqlite`) | Yes (`DialectSQLite3`, any driver) | Yes |
| Binary size | +0.5 MB | +1.1 MB (v3.30.2) | 0 |
| A migration that fails | Rolled back, but the version is marked `dirty`; the next open fails until a manual `migrate force` | Rolled back; the version stays; the next open retries | Rolled back; retried |
| Migrations in Go | No | Yes | Yes |
| Older binary, newer database | Refuses with a raw error | Not detected | Refused |
| Cross-process lock on SQLite | In-memory only | None (lockers for Postgres and MySQL only) | Through SQLite |

## Decision

The maintainer chose **goose** (`github.com/pressly/goose/v3`, Provider API).

- Migrations live in `server/internal/server/migrations/`, embedded with `embed.FS`, so the binary and the `FROM scratch` image need no files. SQL migrations are `NNNNN_name.sql` with `-- +goose Up`; Go migrations are registered in `goMigrations` with `goose.NewGoMigration` and run in a transaction. Versions are sequential integers.
- **Migration 1** (`00001_baseline.sql`) is the full schema as of 2026-12-02, all `IF NOT EXISTS`. **Migration 2** (Go, `legacyColumns`) adds the three columns older databases may lack. A v0.1.0 database (no `goose_db_version`) runs both and keeps its data; a database created by this version runs both on an empty file.
- `migrateDB` compares the highest applied version with the highest one embedded. Equal: nothing else runs (no lock, no goose call). Higher in the database: `OpenDB` fails with `ErrNewerDatabase` and asks to update Paprika or restore a backup. Lower: it takes the lock, checks again, backs up, runs `Provider.Up`.
- **Lock.** goose has no SQLite locker, so `paprika_migration_lock` holds one row with an owner and a lease (2 min). Taking it is one `INSERT … ON CONFLICT DO UPDATE … WHERE expires_at < now`, serialized by SQLite itself; a process waits up to 30 s. An expired lease (a process that died) is taken over.
- **No down migrations.** Before migrating a database that already has `documents`, `OpenDB` runs `VACUUM INTO <db>.v<from>-to-v<to>.<UTC time>.bak`. If the backup fails, nothing migrates. Going back a version means restoring that file. A down step is optional in goose and is not written.
- `meta.schema_version` is no longer written; existing rows stay. `goose_db_version` is the source of the schema version.
- **Pinned goose v3.29.0.** v3.30.x requires `modernc.org/libc` v1.80.2, while `modernc.org/sqlite` v1.63/v1.64 is built against v1.80.1, and modernc asks for the exact libc its sqlite version names. v3.29.0 requires older versions of both, so ours win. Before bumping goose, check that `go mod tidy` leaves `modernc.org/libc` at the version in `modernc.org/sqlite`'s `go.mod`.

## Consequences

- Team mode is unchanged: each peer migrates its own database; peers exchange Loro ops, not SQL.
- Opening an up-to-date database got faster: `OpenDB` on a migrated file went from 0.74 ms to 0.47 ms (median of 5 × 300 opens), because the schema is no longer re-executed.
- The first open after an upgrade copies the database: 330 ms and 104 MB of disk for a 104 MB file (vs 2.5 ms before). It happens once per schema change.
- New dependencies: goose and its `mfridman/interpolate`, `sethvargo/go-retry`, `go.uber.org/multierr`, `golang.org/x/sync`; `google.golang.org/genproto/googleapis/rpc` moves forward.
- Writing a migration: see `server/README.md`, "Migrations".

## Alternatives considered

- **golang-migrate.** Rejected: a failed migration leaves the database `dirty` and Paprika would not open without a terminal command; no Go migrations for JSON data; no cross-process lock.
- **In-house runner on `PRAGMA user_version`** (recommended in the evaluation). About 100 lines, no dependencies, the whole batch in one `BEGIN IMMEDIATE`. Not chosen by the maintainer; goose brings a known file format and CLI.
- **Keep `IF NOT EXISTS` and guarded `ALTER`s.** Rejected for the four problems in the context.
