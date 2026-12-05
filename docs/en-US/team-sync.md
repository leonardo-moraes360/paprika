🇺🇸 English | [🇧🇷 Português](../pt-BR/sincronizacao-time.md)

# Team sync (peer to peer)

Each person runs their own Paprika with their own agents; the instances of a team find each other over
[Iroh](https://www.iroh.computer/) and converge on the same workspaces through a [Loro](https://loro.dev) CRDT.
There is no central server. Why it is built this way: [ADR 0004](adr/0004-p2p-team-sync.md).

```
 person A's machine                                   person B's machine
 ┌────────────── paprika serve --team ─────────────┐  ┌────────────── paprika serve --team ─────────────┐
 │ canvas ─ws─┐   agents ─MCP─┐                     │  │                                                 │
 │            ▼               ▼                     │  │                                                 │
 │       Store (applyOps, SQLite) ◄─► internal/team │  │  internal/team ◄─► Store (applyOps, SQLite)     │
 │                                   │ JSON lines   │  │       │ JSON lines                              │
 │                                   ▼              │  │       ▼                                         │
 │                    paprika-sync (Loro, keys) ◄═══╪══╪═► paprika-sync      QUIC: direct, or via relay   │
 └─────────────────────────────────────────────────┘  └─────────────────────────────────────────────────┘
```

## Running it

```bash
cargo build --release --manifest-path crates/sync/Cargo.toml
cp crates/sync/target/release/paprika-sync server/bin/      # next to paprika, or set PAPRIKA_SYNC
server/bin/paprika serve --team --team-name Ana
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--team` | off | Start the sidecar and join the team mode. Without it (or without the binary) the server is local only. |
| `--team-dir` | `<db>.team/` | Key (`key`, mode 0600; with `serve --login` the key lives in the keystore instead, see below), team file, invites and the operation log. |
| `--team-name` | `$USER` | How the other members see you. |
| `--team-no-relay` | off | No public relays or DNS address lookup: loopback/LAN only (tests). |
| `--team-bind` | any | UDP address of the Iroh endpoint, for example `127.0.0.1:0`. |

The Docker image ships `paprika-sync` next to `paprika`; with Compose, add `compose.team.yaml` ([docker.md](docker.md#team-mode)).

## Layers

| Layer | Where | What it does |
| --- | --- | --- |
| Transport | `crates/sync/src/node.rs`, `proto.rs` | One Iroh endpoint per instance (its key is the member key). One QUIC connection per peer, one bidirectional stream of length-prefixed JSON frames on ALPN `paprika/sync/1`. Connections from keys outside the team are closed before anything is read. |
| CRDT | `crates/sync/src/crdt.rs` | One Loro document per shared workspace: a `LoroTree` for the nodes (fields in each tree node's metadata, one last-writer-wins key per field) and maps for the name, tokens, modes, pins and pin replies. Pins are not canvas nodes. |
| Security | `crates/sync/src/team.rs`, `envelope.rs`, `keys.rs` | Team file (allowlist), signed envelopes, agent delegation, invites. |
| Go bridge | `server/internal/team` | Starts and supervises the sidecar, turns local commits into change sets and remote states into `applyOps` transactions, serves `/api/team/*` and pushes `{type: "team"}` on `/ws`. |

## Sidecar protocol (stdio)

The Go server writes one JSON object per line to the sidecar's stdin and reads one per line from its
stdout. Commands carry an `id`; the sidecar answers each with `{"t": "reply", "id", "ok", "result" | "error"}`.
Everything else on stdout is an event. The sidecar exits when its stdin closes.

| Command `t` | Fields | Result |
| --- | --- | --- |
| `status` | | `{id, name, fingerprint, app, format, team, peers: [{id, name, state: direct\|relay\|connecting\|offline, rttMs, app, format, presence}], docs, rejected}` |
| `addr` | | This endpoint's address (id plus direct addresses and relay URL). |
| `peer.add` | `addr` | Allows and dials a peer by address (before teams; kept for tests and LAN setups). |
| `presence` | `data` | Sends a local agent's presence to every connected peer. |
| `team.create` | `name` | Creates a team with this instance as founder. |
| `invite.create` | `ttlSecs` | `{link, expiresAt}`: a single-use invite. |
| `invite.revoke` | | Revokes every active invite. |
| `invite.inspect` | `link` | `{team, name, inviter, inviterFingerprint, fingerprint, expiresAt, expired}`: what a link says, before joining. |
| `join` | `link` | Joins the team behind the invite; the shared workspaces then arrive as `remote` events. |
| `share` | `doc`, `state`, `author` | Starts sharing a workspace: its current state becomes the first envelope. |
| `local` | `doc`, `author`, `changes` | One committed local transaction as a change set (below). |
| `member.remove` | `key` | Founder only: signs a removal of that member (see below) and spreads it. `{removed}` |
| `member.leave` | | This member signs their own removal and spreads it. `{left}`. The founder cannot leave. |
| `key.rotate` | | Replaces this instance's key (below). `{old, new, fingerprint, restart: true}`: the Go server restarts the sidecar. |

| Event `t` | Fields |
| --- | --- |
| `ready` | `id` (public key), `addr` |
| `status` | `status` (same shape as the command), sent when it changes |
| `peer` | `peer`, `state: connected\|disconnected` |
| `presence` | `peer`, `name`, `data` |
| `remote` | `doc`, `state` (materialized workspace, below), `authors` |
| `rejected` | `peer`, `reason` (not a member, bad signature, invite used/expired/revoked, incompatible document format…) |
| `log` | `level`, `msg` (e.g. warn when peer app versions differ but format matches) |
| `joined` | `peer`, `name`: someone joined with an invite from this instance |
| `removed` | `peer`: this instance removed that member |

### Change set (`local`)

Go diffs the document before and after a commit and sends, in order (moves come before deletes, so a node moved out of a deleted frame survives on every peer):

```json
[
  {"k": "create", "id": "n1", "parent": "frame1", "fields": {"type": "rect", "name": "Card", "fill": "$panel"}},
  {"k": "move",   "id": "n2", "parent": null},
  {"k": "set",    "id": "n3", "fields": {"fill": "#fff", "shadow": null}},
  {"k": "order",  "parent": "frame1", "children": ["n2", "n1", "n4"]},
  {"k": "delete", "id": "old"},
  {"k": "tokens", "mode": "", "set": {"accent": "#e04a2b", "old": null}},
  {"k": "name",   "value": "Checkout"}
]
```

`null` removes a field or token. `order` is sent for every container whose (non-derived) children changed;
the sidecar moves tree nodes until the order matches. Derived data never travels: instance copies, a
connector's `x`/`y`/`width`/`height`/`d` and a group's `width`/`height`.

Pins travel in the same change set, not as nodes: `{"k":"pin","id","value"}` (the pin header; `null` removes it) and `{"k":"reply","id","value"}` (one message). Each reply is its own key, so two peers can add one at the same time. The pin header is last-writer-wins. The Go server writes them into the pins table; it does not call `applyOps`.

What a document is travels as `{"k":"meta","key","value"}` in the canvas document, so only editors and admins write it. The keys are `kind` (`workspace` or `library`, sent with `share`; the sidecar refuses a local change that sets another kind once one is set) and `description` (a library's). A document shared before the kind travelled gets it on the sharer's next reconcile. Go adopts it with `Store.AdoptSyncMeta`: a document the team shares as a library becomes one on every peer and is listed under Libraries, and a library never turns back into a workspace (ADR 0007, PAP-A-149). Older sidecars import the `meta` map and ignore it.

Published versions of a shared library travel as `{"k":"version","key","value"}` in a document of their own, `<doc>/versions` (log file `<doc>.versions.log`), which takes envelopes from editors and admins only. The key is `<fingerprint>@<createdAt>`; the value is the `library_versions` row with its snapshot (`version`, `notes`, `summary`, `snapshot`, `fingerprint`, `actor`, `createdAt`), and a version cannot be removed. `state` and `remote` add a `versions` map. Go sends a version after each publish (`Store.OnLibraryPublish`) and on `share`, and adopts the team's with `Store.AdoptLibraryVersions`: a missing version is added under its number with its components and search entries. Two versions published offline with the same number are ordered by `createdAt`, then key: the earlier keeps the number, the other moves to the next free one on the peer that published it (its workspaces' loads follow) and is sent again, so every peer ends with the same numbers.

### Materialized state (`remote`)

`{name, meta, rootIds, nodes: {id: {…fields, parentId, children?}}, tokens, modes}`: what the Loro document holds,
in tree order. Go turns the difference with its document into ops and applies them in one transaction outside
the local undo stack: nodes whose parent changed move first, then gone nodes are deleted, a walk in tree order
creates the missing ones and puts the rest in place, then field updates, `set_tokens` and `rename_document`
(`server/internal/team/diff.go`). The transaction is recorded with actor `peer:<who>` and kind `remote`.
A workspace the instance does not have yet is created.

## Peer protocol

ALPN `paprika/sync/1`, one bidirectional stream, frames of `u32` big-endian length + JSON (64 MiB max).

| Message `t` | Fields | When |
| --- | --- | --- |
| `hello` | `name`, `addr`, `peers` (addresses of other members), `team`, `have` (`{doc: {author: seq}}`), `app` (paprika-sync semver), `format` (document format, e.g. `paprika/1`), `teamFormat` (`paprika-team/2`) | First frame on each side. |
| `envs` | `envs: [envelope]` | Envelopes the other side lacks (after `hello`), then each new one live. Receivers forward new envelopes to their other peers. |
| `team` | `team` | The team file changed (a member joined). |
| `presence` | `data` | Ephemeral; never stored. |

When both sides dial at once, the connection dialed by the smaller endpoint id is kept.

### Version compatibility

ALPNs stay versioned as today (`paprika/sync/1`, `paprika/join/1`). On every sync `hello` and every join request/reply, peers also exchange **app** (`crates/sync` package version) and **format** (the document format string, same as `packages/core` `FORMAT` / `paprika/1`):

| Case | Behaviour |
| --- | --- |
| Same `format`, same `app` | Sync / join as usual. |
| Same `format`, different `app` | Sync / join continues; both sides emit a warn log naming who, both app versions, and that the format matches. |
| Different `teamFormat`, or none (a build without team roles) | Refused the same way, with `incompatible team format`: every member must understand the roles before they are enforced. |
| Different `format`, or peer omitted `format` | Sync / join is refused. Both sides get an actionable error (who, local vs peer format and app, how to update: same build / Docker image, then reconnect). The sync connection is closed with application error code `3`. |

`GET /api/team` (and the `{type: "team", status}` WebSocket payload) expose local `app` / `format` on the status object and each peer's last known `app` / `format` on every entry in `peers`.

### Envelope

```json
{"doc": "jlrnsejy1z", "author": "<public key>", "seq": 12, "cert": null,
 "blob": "<base64 Loro update>", "sig": "<hex ed25519>"}
```

- `sig` covers `paprika-env/1`, `doc`, `author`, `seq` and the SHA-256 of `blob`.
- The Loro peer id of every change in `blob` is derived from `author` (first 8 bytes); the receiver checks it
  with `decode_import_blob_meta` before importing, so nobody can sign changes made under another peer id.
- `cert` is present when the author is an agent: `{member, agent, name, cap?, sig}`, signed by the member that
  runs it. An agent's key is derived from its member's key and its MCP client name. `cap` (`editor`, `commenter`
  or `viewer`) is the member's limit for its agents, set with `agents.cap` / `PUT /api/team/agents/cap`; a
  certificate with `cap` is signed over `paprika-cert/2` (the `/1` fields plus the cap). Every peer refuses an
  agent's envelope that its cap does not allow, on top of the member's own role, and the member's own server
  refuses the write first with the same `403` as a role. With `serve --login`, an agent that connects with its own
  token (PAP-A-183) is named after the token and signs with the token's scope as `cap`, which replaces the
  instance cap for that agent; the local command carries it as `scope`. It never goes above the member's role.
- An envelope is accepted when its author is a member, or an agent with a valid certificate from a member.
  Otherwise it is dropped and counted in `status.rejected`.

## Team file and invites

```json
{"id": "<16-byte hex>", "name": "Estúdio Norte", "founder": "<key>", "nonce": "<hex>",
 "members": [{"key": "<key>", "name": "Ana", "addedBy": "<key>", "at": 1795300000, "sig": "<hex>"}]}
```

- `id` is the SHA-256 of `paprika-team/1`, the founder key and the nonce (first 16 bytes), so it cannot be
  claimed by another founder.
- A member entry is valid when `addedBy` is the founder or a valid member and `sig` (over `paprika-member/1`,
  team id, key, name, addedBy, at) verifies. Merging two team files is the union of their valid entries.
- An invite link is `paprika://join/<team id>?n=<team name>&a=<inviter address, base64url JSON>&s=<secret>&e=<expiry, unix seconds>`.
  The inviter keeps only the SHA-256 of the secret, its expiry and whether it was used. The joiner dials the
  inviter on ALPN `paprika/join/1` and sends `{team, secret, name, app, format}`; the inviter checks the secret, expiry,
  single use and format compatibility, signs the joiner's member entry and answers with the team file, the members'
  addresses and its own `app` / `format`. The joiner checks the inviter's versions before saving the team file.

### Roles

Every member has a role ([ADR 0018](adr/0018-team-roles.md)): **admin**, **editor**, **commenter** or **viewer**.
Every peer checks it when it accepts an envelope, so a role is a permission, not a UI hint:

| Role | Writes the canvas document | Writes `<doc>/pins` | Invites, removes, changes roles |
| --- | --- | --- | --- |
| admin | yes | yes | yes |
| editor | yes | yes | no |
| commenter | no | yes | no |
| viewer | no | no | no |

```json
"members":    [{"key": "<key>", "name": "Bruno", "addedBy": "<admin key>", "at": 1795300000, "role": "commenter", "sig": "<hex>"}],
"roles":      [{"key": "<key>", "role": "viewer", "by": "<admin key>", "at": 1795300700, "upto": {"<doc>": {"<author>": 12}}, "sig": "<hex>"}],
"handovers":  [{"from": "<founder key>", "to": "<admin key>", "at": 1795300800, "sig": "<hex>"}],
"rolesSince": {"by": "<founder key>", "at": 1795300100, "sig": "<hex>"}
```

- **Invites carry a role** (editor by default, never admin) and only an admin creates them. A member entry with a
  `role` is signed over `paprika-member/2` (the `/1` fields plus the role) and counts only if its signer was an
  admin at its `at`.
- **`rolesSince`** is signed by the founder the first time a build with roles opens the team. Entries without a
  role made before it keep counting, so existing teams keep their members; any entry after it needs an admin.
- **Role changes** (`paprika-role/1`) are signed by an admin. A member's role is its latest valid change; with
  none it is the role of its invite, or editor for older entries. The founder is always admin. Taking rights
  away carries an `upto` cut taken from the signer's log, as a removal does: envelopes up to the cut are judged by
  the old role, later ones by the new. Giving rights needs no cut.
- **Handover** (`paprika-handover/1`, signed by the founder) moves the founder chain to another admin. The old
  founder stays admin and can then leave.
- Authority (founder chain, admins, removals, rotations, handovers) is replayed in `at` order, so a change counts
  only if its signer had the right at that moment. A new signature always takes an `at` later than everything in
  the team file, so an action that follows a promotion is never dated before it, even across clock skew.
- The canvas document of a workspace takes envelopes from editors and admins; `<doc>/pins` also from commenters.
  A refused envelope is counted in `rejected` with the reason `may not write <doc>`.
- Publishing a version of a shared library (`publish_library`, `POST /api/libraries/<id>/publish`) takes the same
  write check as an edit: a viewer or commenter is refused (HTTP 403), an agent by its cap; a dry run only reads
  (PAP-A-149).
- **Pins live in their own document.** The sidecar splits every change set: `pin` and `reply` changes go to the
  Loro document `<doc>/pins` (log file `<doc>.pins.log`), the rest to the canvas document. A removed pin or reply
  is stored as `{"$deleted": true}` so it can win over an older value. `state` and `remote` overlay `<doc>/pins` on
  the canvas document, so Go still sees one state. Pins written before this change stay in the canvas document and
  keep showing until someone changes them; the change then lands in `<doc>/pins`. There is no separate migration
  commit. `docs`, `status` and `share` never list or take a `/pins` id.
- **The server refuses first.** A viewer's instance refuses every write to a shared workspace, and a commenter's
  instance every write except comments, before anything reaches the sidecar: HTTP answers `403` (`/api/ops`,
  renaming the workspace, the pin routes), the MCP and the WebSocket return the error, which names the role and
  says to ask an admin. Workspaces that are not shared stay writable. The peers' check stays the real one.

### Removing a member, rotating a key

The team file also carries `removals` and `rotations` (left out of the JSON while empty, so older files load
as they are):

```json
"removals":  [{"key": "<key>", "by": "<founder key>", "at": 1795300500, "upto": {"<doc>": {"<author>": 12}}, "sig": "<hex>"}],
"rotations": [{"old": "<key>", "new": "<key>", "at": 1795300600, "upto": {…}, "sigOld": "<hex>", "sigNew": "<hex>"}]
```

- **Founder chain:** the founder key, then each key it rotated or handed over to. Any admin removes members;
  the current founder cannot be removed and cannot leave until it hands over.
- **Removal** (signed by an admin, or by the member leaving, over `paprika-remove/1`, team, key, by, at and the canonical JSON of
  `upto`): the key stops being a member. **Rotation** (signed by the old *and* the new key over
  `paprika-rotate/1`, …): the new key takes the old one's name and rights, the old one is retired. The first
  rotation per old key wins; a rotation after the key was removed does not count.
- **`upto`** is the cut: per workspace and author key (the member's own key and its agents' keys), the highest
  sequence number still accepted from a key that left. It is taken from the signer's own log, so a newcomer can
  still replay the history; anything later is refused (`rejected`). Envelopes of the removed member that the
  founder had not received yet are lost for the peers that did not have them either.
- Member entries count only when their signer had not left before their `at`. Removals and rotations merge like
  members (union of the ones whose signatures verify).
- A removed instance learns it from the team file, closes its connections and shows it (status
  `team.member: false`); its changes stay on that device. Peers close their connection to a key that left.
- **Rotation steps:** the sidecar refuses it when nobody of the team is online (the new key would reach no one),
  except in a team of one. It writes the new key to `key.next`, saves the team file, revokes the active invites
  (their links carry the old address), sends the team file to the peers and returns; the Go server restarts the
  sidecar, which swaps `key.next` in at start only when the team file has that rotation. The addresses it knew
  are kept in `addrs.json` for the first dials.
- **With `serve --login`** (PAP-A-182): the sidecar starts only after the owner unlocks the instance, and gets the
  member key over stdin (`--key-stdin`, a first line `{"key": "<hex>", "next": "<hex>"}`) from the keystore, named
  `iroh`. A new instance never writes `key`; an old one has its `key` (and `key.next`) copied into the keystore on the
  first unlock, and the file stays until the migration of PAP-A-187. A rotation returns the new secret to the Go
  server only (`nextSecret`, stripped from the HTTP reply), which keeps it as `iroh.next`; the next start passes both,
  the sidecar adopts the next one only when the team file has that rotation and says so in `ready` (`adopted`), and
  the server promotes or drops it. Locking the instance does not stop a sidecar that is already running.
- **Encrypted team folder** (PAP-A-186, part 2): when the database is encrypted, the key line also carries
  `"data": "<hex>"`, a random key kept in the keystore as `team.data`. The sidecar then seals each line of
  `docs/*.log`, `team.json` and `invites.json` with XChaCha20-Poly1305 (`paprika-sealed/1:` + base64 of nonce and
  ciphertext, the file name as associated data). Plain lines and files written before are still read and are sealed
  on their next write; a sealed folder does not start without that key or with another one. `addrs.json`, the agent
  cap and the old `key` files are not sealed (addresses, a role name and what PAP-A-187 removes).

## HTTP and WebSocket

| Route | |
| --- | --- |
| `GET /api/team` | The sidecar status. |
| `GET /api/team/addr` | This instance's Iroh address. |
| `POST /api/team/peers` `{addr}` | Allow and dial a peer by address. |
| `POST /api/team` `{name}` | Create a team. |
| `POST /api/team/invites` `{ttlSecs, role?}` | Create an invite link (admins only). `role`: `editor` (default), `commenter` or `viewer`. |
| `DELETE /api/team/invites` | Revoke the active invites. |
| `POST /api/team/invites/inspect` `{link}` | Preview a link (team, inviter, fingerprint, expiry). |
| `POST /api/team/join` `{link}` | Join a team. |
| `POST /api/team/share` `{doc}` | Share a workspace with the team. |
| `DELETE /api/team/members/{key}` | Remove a member (admins only; not the founder). |
| `PUT /api/team/members/{key}/role` `{role}` | Change a member's role (admins only). |
| `POST /api/team/handover` `{key}` | Hand the founder role to an admin (founder only). |
| `PUT /api/team/agents/cap` `{role}` | Cap this instance's agents at `editor`, `commenter` or `viewer`; an empty `role` lifts the cap. `GET /api/team` reports it as `team.agentCap`. |
| `POST /api/team/leave` | This member leaves the team. The founder hands over first. |
| `POST /api/team/rotate` | Rotate this instance's key and restart the sidecar. |

`/ws` sends `{type: "team", status}` whenever the status changes. Remote agents arrive as ordinary
`{type: "presence"}` messages whose `agent` starts with `peer:` and whose `actor` ends with ` @ <person>`, so
the canvas draws their cursors like local ones.

## On the canvas

With `--team`, the top bar shows one chip with the worst state across peers (only this device, connecting, N online · synced, via relay, offline, key rejected) and the right panel gets a **Time** tab next to the Inspector (`apps/web/src/editor/regions/team.tsx`):

- no team yet: create one, or join with a link;
- a team: connection and sync state, a button to share the open workspace, people with their path (direct with RTT, relay, offline) and, under each person, the agents running on their instance (remote agents also get their cursor on the canvas, as `name @ person`);
- **Convidar**: a link and its QR, expiry (15 min, 1 h, 24 h, 7 days), countdown, the team fingerprint to read aloud, revoke;
- **Entrar**: paste a link, preview (team, fingerprint, your key) before joining, clear errors for expired or used links;
- **Chaves do time**: members' keys, who added them, the agents each one runs, removed members, rejected operations; **Gerar nova chave** on your own row and **Remover** on the others (founder only), each with a confirmation;
- In the Team tab, admins open the **…** menu of a person to change the role (taking rights away asks first), hand the founding over (founder only, to an admin) or **Remove from the team**. **Invite** picks the role the person joins as, and your own row sets **Your agents can**. A removed instance shows a notice and no longer offers invites.
- **Sair do time** sits on your own row when you are not the founder. It signs your removal. The founder does not get that button.

## Limits (v1)

- One team per instance. A member who is not the founder leaves on their own (`POST /api/team/leave`, a self-signed removal). The founder hands over to another admin first.
- Removal and rotation order by the `at` of the signer's clock; a removed member could backdate an entry it
  signs, and an admin could backdate a role change. A peer that imported envelopes past a cut before it learned
  of the change keeps them. Roles do not hide anything: every member, viewers included, receives every shared
  workspace.
- Undo reverts local transactions only; it can fail in part when a peer deleted what it touches.
- A merge that the core rejects (rare: concurrent structural edits that break page rules) is applied op by op
  and the rest is reported; the next edit that makes it valid heals it.
- The full workspace state crosses stdio on each remote change (fine for documents of a few thousand nodes).
