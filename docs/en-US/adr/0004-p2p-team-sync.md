🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0004-sincronizacao-p2p-de-time.md)

# ADR 0004: Peer-to-peer team sync (Iroh transport, Loro CRDT, Rust sidecar)

- Status: Accepted
- Date: 2026-11-21
- Code: `crates/sync` (sidecar `paprika-sync`), `server/internal/team` (supervisor, diff and apply)
- Spec: [team sync protocol](../team-sync.md)

## Context

A small team wants each person to run a local Paprika instance with their own agents and see everyone else (people and agents) editing the same workspaces without a central server. The maintainer already chose the building blocks:

1. Transport with [Iroh](https://www.iroh.computer/): QUIC connections dialed by public key, hole punching, relays as a fallback, and ed25519 identities.
2. Convergence by CRDT without a central arbiter. Undo and batches must translate into CRDT operations.
3. Security through an allowlist of the team's public keys (a team file), operations signed by their author (person or agent), and expiring invites shared by link or QR code. Approval roles come later.

Two existing constraints shape how these fit into Paprika:

- The server is written in Go (ADR 0001) and enforces all document invariants: every mutation goes through `applyOps`, unknown fields are rejected, and the core recomputes derived data (instance copies, connector geometry, group boxes).
- Iroh is a Rust library with no supported Go implementation and no official Go binding.

## Decision

### 1. Bridge: Rust sidecar (`paprika-sync`) over stdio

When an instance belongs to a team, `paprika serve` spawns `paprika-sync` as a child process and talks to it over stdin and stdout using newline-delimited JSON. The sidecar owns the network, the CRDT documents, and the keys. The Go server stays the only writer to SQLite and the only place where `applyOps` runs.

Without the sidecar binary, the server works locally as before, and team features return `sidecar not found`.

| Option | Evaluation |
| --- | --- |
| Sidecar process (chosen) | Requires building and shipping two binaries. In return, the Go build stays pure Go (`CGO_ENABLED=0`, `modernc.org/sqlite`), a crash in the network stack cannot take down the canvas, and the sidecar can be tested on its own. |
| iroh-ffi bindings | Official targets are Python, Swift, Kotlin, and JavaScript. Go would need third-party `uniffi-bindgen-go` and cgo, and the FFI surface lags behind the Rust API. |
| Rust static library through cgo | Gives up pure-Go builds and cross-compilation, embeds a Tokio runtime inside the Go process, and turns every Rust panic into a server crash. |
| Rewrite the transport in Go (quic-go) | Iroh provides hole punching, relays, and address lookup by key. Reimplementing those turns a transport bridge into a full networking project. |

### 2. CRDT: Loro with a `LoroTree` for the node tree

Paprika documents are trees whose structure changes constantly through moves, grouping, ungrouping, and page edits. Native support for a movable tree made Loro the better fit over Automerge.

| Capability | Loro 1.x | Automerge 0.12 |
| --- | --- | --- |
| Language | Rust core (JS/WASM, Swift bindings) | Rust core (JS, C) |
| Tree with concurrent moves | Native `LoroTree`: moves are CRDT operations, cycles are impossible by construction, and siblings are ordered by fractional index | No tree type; a move is delete plus insert, so concurrent moves duplicate nodes and the app has to repair cycles |
| Per-field merge | `LoroMap` per node (last writer wins per key) | Map per node (same) |
| Incremental export | `export(updates from version vector)`, and `import` buffers out-of-order changes | Equivalent |
| Blob metadata without importing | `decode_import_blob_meta` reports which peers a blob carries | Must load the changes |

How document state maps into Loro:

- One `LoroTree` (`nodes`) holds one tree node per Paprika node. The tree parent maps to `parentId`, and sibling order maps to `children` and `rootIds`. Each tree node's metadata map holds the node's persisted fields (`id`, `type`, `name`, `fill`, and the rest) as separate last-writer-wins keys.
- Separate `LoroMap` containers store the document name, `tokens`, and `modes`.
- Derived data is excluded from sync. Each peer recomputes instance copies, connector `x`/`y`/`width`/`height`/`d`, and group `width`/`height` through `applyOps`, just as it does locally.

### 3. Go server authority over document validity

#### Local changes

After every commit (from the canvas, MCP, or HTTP, whether apply, undo, or redo), the team package diffs the previous and new documents and sends the changed fields, moves, creations, and deletions as a single change set. The sidecar writes that change set as one Loro commit.

A batch (several MCP calls sharing the same `batch`) is already one transaction, so it becomes one commit. An undo is the inverse transaction, so it becomes an ordinary forward commit and reaches every peer. Undo stays local in scope: it reverts transactions made on this instance and never touches a peer's edits.

#### Remote changes

The sidecar imports verified remote changes and returns the materialized state of the workspace. The Go server turns the diff into `delete`, `create`, `move`, `update`, `set_tokens`, and `rename_document` ops and runs them through `applyOps` in one transaction outside the local undo stack. Derived data is recomputed there, so the canvas, screenshots, and exports stay identical on every peer.

#### Invalid merges

Two valid concurrent edits can still merge into a state the core rejects (for example, moving a frame into a page while another peer converts the document into loose frames). The Go server applies what it can, op by op, and reports the rest as a sync warning. Because the CRDT keeps both edits, the next edit that produces a valid state heals the document. Schema-aware merging is left for future work.

### 4. Identity, signatures, and the team file

#### Keys and agent delegation

Each instance has one ed25519 key stored in the sidecar's data directory with mode `0600`. That key is both the Iroh endpoint ID and the member key of the person running the instance.

Each local agent (identified by its MCP client name) gets its own key derived from the member key and a delegation certificate signed by the member.

#### Signed envelopes and anti-entropy

Every change set travels in an envelope `{workspace, author, seq, cert?, loro update, signature}` signed by its author. A commit's Loro peer ID is derived from the author key, and receivers check with `decode_import_blob_meta` that a blob only carries that peer's changes. That prevents a member from signing changes under someone else's name.

Peers store and forward envelopes as originally signed, so an offline peer still receives the original author's signature from whichever peer relays the update. On connect, anti-entropy compares per-author sequence numbers.

#### Team file allowlist

The team file is a grow-only set of member entries, each signed by an existing member (with the founder's entry signed by the founder). It is the allowlist: Iroh closes connections from keys outside it before any sync happens, and the sidecar drops and counts envelopes whose author does not chain back to it.

#### Invites

An invite link `paprika://join/<team>?…` (also shown as a QR code) carries the inviter's address, a random single-use secret, and the expiry chosen by the inviter. The joiner dials the inviter on a separate ALPN. The inviter verifies the secret, checks the expiry, confirms the secret has not been used, and signs the joiner's member entry. Revoking an invite deletes the secret.

### 5. Discovery and relays

The default endpoint uses Iroh's public relays and DNS address lookup. They only help peers find each other and carry end-to-end encrypted QUIC traffic when hole punching fails; they never see document contents and have no authority over team state. A team can point to its own relay. Tests run over loopback with relays and address lookup disabled.

## Consequences

- Team sync requires two binaries. Building the team feature needs the Rust toolchain, and both the Docker image and releases ship `paprika-sync` next to `paprika`. An instance without the sidecar keeps working alone.
- Each document exists twice on a team instance: in SQLite (which Go serves) and in the Loro state with its envelope log (which peers converge on). The sidecar's state can always be rebuilt from SQLite plus the log.
- Undo semantics change only in a team. Undo reverts local transactions, and a revert can partly fail if a peer deleted nodes touched by that transaction; the server reports partial failures explicitly.
- Member removal and key rotation were added later (2026-11-22) as signed `removals` and `rotations` entries in the team file with a per-author cut (`upto`); see docs/en-US/team-sync.md. Roles came with [ADR 0018](0018-team-roles.md).
- Presence (agents' cursors and people online) travels as ephemeral messages on the same connections and is never stored.
