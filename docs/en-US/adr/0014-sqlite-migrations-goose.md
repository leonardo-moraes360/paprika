🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0014-migracoes-sqlite-goose.md)

# ADR 0014: SQLite migrations with goose

- Status: Accepted (maintainer's choice, 2026-12-02: goose over golang-migrate and an in-house runner)
- Date: 2026-12-02
- Code: `server/internal/server/migrate.go`, `server/internal/server/migrations/`, `server/go.mod`

## Context

Before this ADR, `OpenDB` ran the full schema with `CREATE TABLE/INDEX IF NOT EXISTS` on every open, then executed three `ALTER TABLE ADD COLUMN` statements guarded by `pragma_table_info` (`history.meta`, `documents.archived`, and `documents.folder_id`). It also wrote `meta.schema_version = '3'`, though nothing read that value, and kept the pin tables in a separate `pinsSQL` block.

That setup caused four problems:

1. An older binary could open a newer database silently.
2. There was no place for data migrations, such as rewriting JSON in `nodes.data` or handling the sprite layer rows from PAP-A-124.
3. A failure partway through left behind whatever statements had already run.
4. Running `paprika serve` and `paprika mcp` on the same file could check and alter the same column at the same time.

### Options evaluated

The maintainer asked for an evaluation of golang-migrate. A spike on a copy of `server` (go 1.26, `CGO_ENABLED=0`, stripped binary) measured three options:

| Criterion | golang-migrate v4.20.1 | goose v3 | In-house runner |
|---|---|---|---|
| Pure Go on `modernc.org/sqlite` | Yes (`database/sqlite`) | Yes (`DialectSQLite3`, any driver) | Yes |
| Binary size | +0.5 MB | +1.1 MB (v3.30.2) | 0 |
| Failed migration | Rolled back, but the version is marked `dirty`; the next open fails until a manual `migrate force` | Rolled back; the version stays unchanged; the next open retries | Rolled back; retries on next open |
| Migrations in Go | No | Yes | Yes |
| Older binary, newer database | Refuses with a raw error | Not detected | Refused |
| Cross-process lock on SQLite | In-memory only | None (lockers for Postgres and MySQL only) | Through SQLite |

## Decision

The maintainer chose goose (`github.com/pressly/goose/v3`) using its Provider API.

### Embedded migrations and baseline

Migrations live in `server/internal/server/migrations/` and are embedded with `embed.FS`, so the binary and the `FROM scratch` image need no external files. Versions are sequential integers. SQL migrations follow `NNNNN_name.sql` with `-- +goose Up`; Go migrations are registered in `goMigrations` with `goose.NewGoMigration` and run inside a transaction.

Migration 1 (`00001_baseline.sql`) holds the full schema as of 2026-12-02, written with `IF NOT EXISTS` throughout. Migration 2 (Go, `legacyColumns`) adds the three columns that older databases may lack. A v0.1.0 database (which has no `goose_db_version` table) runs both migrations and keeps its data; a database created by this version runs both on an empty file.

`meta.schema_version` is no longer written, though existing rows stay in place. `goose_db_version` is now the source of the schema version.

### Startup version check

On open, `migrateDB` compares the highest applied version in the database with the highest embedded version:

- Equal: nothing else runs (no lock and no goose call).
- Higher in the database: `OpenDB` fails with `ErrNewerDatabase` and asks the user to update Paprika or restore a backup.
- Lower in the database: `migrateDB` takes the lock, checks the version again, backs up the file, and runs `Provider.Up`.

### Cross-process lock

Goose has no SQLite locker, so `paprika_migration_lock` holds a single row with an owner and a 2-minute lease. A process acquires the lock with one `INSERT … ON CONFLICT DO UPDATE … WHERE expires_at < now` statement, which SQLite serializes itself.

A waiting process retries for up to 30 s. If the owning process dies and its lease expires, another process takes over the lock.

### Backups instead of down migrations

Down steps are optional in goose, and Paprika does not write them. Before migrating a database that already has `documents`, `OpenDB` runs `VACUUM INTO <db>.v<from>-to-v<to>.<UTC time>.bak`.

If the backup fails, nothing migrates. Going back a version means restoring that backup file.

### Pinned goose version

Goose is pinned to v3.29.0. Versions v3.30.x require `modernc.org/libc` v1.80.2, while `modernc.org/sqlite` v1.63/v1.64 is built against v1.80.1, and modernc expects the exact libc version that its sqlite release names. Because v3.29.0 requires older versions of both, Paprika's versions win.

Before bumping goose, check that `go mod tidy` leaves `modernc.org/libc` at the version listed in `modernc.org/sqlite`'s `go.mod`.

## Consequences

- Team mode is unchanged: each peer migrates its own database, since peers exchange Loro ops instead of SQL.
- Opening an up-to-date database is faster: `OpenDB` on a migrated file dropped from 0.74 ms to 0.47 ms (median of 5 × 300 opens) because the schema is no longer re-executed.
- The first open after an upgrade copies the database: 330 ms and 104 MB of disk for a 104 MB file (compared to 2.5 ms before). This happens once per schema change.
- New dependencies in `server/go.mod`: goose along with `mfridman/interpolate`, `sethvargo/go-retry`, `go.uber.org/multierr`, and `golang.org/x/sync`; `google.golang.org/genproto/googleapis/rpc` also moves forward.
- For instructions on writing a migration, see "Migrations" in `server/README.md`.

## Alternatives considered

### golang-migrate

Rejected because a failed migration leaves the database marked `dirty`, preventing Paprika from opening without a manual terminal command. It also has no Go migrations for JSON data and no cross-process lock on SQLite.

### In-house runner on `PRAGMA user_version`

Recommended in the evaluation: about 100 lines, no external dependencies, and the whole batch runs in a single `BEGIN IMMEDIATE` transaction. The maintainer passed on it because goose brings a known file format and CLI.

### Keep `IF NOT EXISTS` and guarded `ALTER` statements

Rejected because it leaves all four problems from the context unresolved.
