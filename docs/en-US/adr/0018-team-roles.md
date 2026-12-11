🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0018-papeis-no-time.md)

# ADR 0018: Roles in a team (who approves, who edits, who only looks)

- Status: Accepted (maintainer decision, 2026-12-03: option B)
- Date: 2026-12-03
- Backlog: M "approval roles" (P2 pool), the last remaining item in "Real-time multi-user editing"
- Code today: `crates/sync/src/team.rs` (team file, roster), `crates/sync/src/node.rs` (`on_envs`, `gate_versions`), `crates/sync/src/crdt.rs`, `server/internal/team` (`/api/team/*`), `apps/web/src/editor/regions/team.tsx`

## Context

ADR 0004 left "approval roles" for later. As of `main` (`fce8115`), the team file enforces the following permissions:

| Action | Who can do it | Where |
| --- | --- | --- |
| Invite someone (sign their member entry) | Any member | `TeamFile::add`, invite redeem in `node.rs` |
| Edit any shared workspace, people and agents | Any member, and any agent with a certificate from one | `Roster::accepts` in `on_envs` |
| Share a workspace with the team | Any member | `POST /api/team/share` |
| Remove a member | Only the founder (the last key of the founder chain) | `TeamFile::remove` |
| Leave | Any member except the founder | `TeamFile::leave` |
| Rotate a key | Each member, for its own key | `TeamFile::rotate` |

Under these rules, a single founder holds all administrative power and can never leave, while anyone who joins can invite more people and edit everything. There is no way to bring in a client or reviewer who only looks or only comments.

### Design constraints

Two properties of team sync constrain any solution:

1. There is no central server to ask. Each peer decides on its own whether to accept an envelope. A permission rule only holds if every peer computes the same answer from the same signed data, which is currently the team file. A rule enforced only on the author's own instance works only as a UI hint, because other peers would still accept the envelope.
2. A CRDT cannot reject changes after the fact. Loro cannot take an imported change back. Member removal already lives with this using an `upto` cut (per workspace and author, the last sequence number still accepted), and a peer that imported later envelopes before learning about the removal keeps them (documented in `team-sync.md`, Limits). Any role change that takes rights away has the same window.

## Options

### A. Several admins, everyone else edits

The founder chain stays, and the team file adds admins. An admin (the founder or someone an admin appointed) can invite members, remove members, appoint admins, and revoke admin status. Everyone else can still edit everything, without the ability to invite.

- Fixes: admin power can be shared, and the founder can leave once another admin exists.
- Does not fix: nobody can join solely to look or comment.
- Cost: small. Grants are signed like removals, `roster()` learns about admins, and the UI moves **Convidar** and **Remover** to admins.

### B. Roles per member: admin, editor, commenter, viewer (recommended)

Everything in option A, plus a role on every member that each peer checks when accepting an envelope:

| Role | Edits the canvas | Comments (pins and replies) | Invites, removes, changes roles | Shares a workspace |
| --- | --- | --- | --- | --- |
| admin | yes | yes | yes | yes |
| editor | yes | yes | no | yes |
| commenter | no | yes | no | no |
| viewer | no | no | no | no |

How roles apply across agents, invites, and local instances:

- Agents get at most their member's role. A member can also cap their own agents lower (for example, an editor who lets agents only comment). That cap is written in the agent's delegation certificate so every peer verifies it.
- Invites carry the role chosen by the admin who creates the link, and the person joining sees that role in the preview.
- Peers refuse envelopes from viewers and accept envelopes from commenters only when those envelopes touch pins and replies.
- On their own instance, viewers and commenters get a read-only canvas for shared workspaces. The Go server refuses disallowed writes with a clear error across the canvas, HTTP, and MCP so nobody draws changes that other peers would refuse.

Option B fixes everything option A fixes and also supports clients and reviewers who only look or comment. Implementation cost is medium.

### C. B plus approval of changes (a review gate)

Option B plus "protected" workspaces where an editor's changes become a proposal instead of landing directly. An admin (or a new reviewer role) approves or rejects the proposal, like a pull request on the canvas.

Building this requires a branch per proposal (a Loro fork kept beside the shared document), a diff view on the canvas, merge and conflict handling when the shared document moves on, and a way for agents to work on a proposal.

This is a separate feature larger than option B. If needed later, the recommendation is to ship option B now and design option C in its own ADR on top of option B's roles.

## Design for B

### Team file

Role grants live in a `roles` array in the team file:

```json
"roles": [{"key": "<key>", "role": "commenter", "by": "<admin key>", "at": 1795300700,
           "upto": {"<doc>": {"<author>": 12}}, "sig": "<hex>"}]
```

#### Entry format and signing

An admin signs each grant over `paprika-role/1`, the team, `key`, `role`, `by`, `at`, and the canonical JSON of `upto`. Role entries merge as a union, just like removals and rotations.

Member entries gain a `role` field carrying the role from the invite. Starting with the version that introduces roles, a member entry counts only if its signer was an admin at its `at` timestamp. Entries already in the file stay valid.

#### Resolving a member's role

A member's active role comes from their latest valid grant by `at`. A grant counts only if its signer was an admin at that `at`. When a member has no grant, the founder chain defaults to `admin` and everyone else defaults to `editor`, so existing teams keep working as before.

#### Revoking rights

Demoting a member (editor to commenter, or commenter to viewer) carries an `upto` cut taken from the signer's log, like a removal. Envelopes up to the cut are judged by the old role, and later envelopes by the new role. Giving more rights needs no cut.

#### Admins and founder handover

The founder chain is always an admin and cannot be demoted or removed, matching current behavior. Any admin can grant or revoke admin status and remove non-admins. Any admin outside the founder chain can leave on their own.

The founder can leave once at least one other admin exists. To leave, the founder signs a handover (a rotation-like entry that moves the founder chain to that admin's key) and then leaves. Without another admin, the founder still cannot leave.

### Checking envelopes

`Roster::accepts` returns the active role for a given author and sequence number. For agents, the check uses the smaller of their member's role and the cap in their delegation certificate.

- Viewer: envelopes are refused and counted in `rejected` with the reason `viewer`.
- Commenter: pins and replies move to their own Loro document per workspace (`<doc>/pins`), with their own envelopes and sequence numbers. Checking a commenter's envelope takes one string comparison on the envelope's `doc` field, with no need to import the blob into a fork to see what it touches. Any commenter envelope targeting the canvas document is refused.

The original design planned to migrate pins into their own document once per shared workspace on each instance, as an idempotent commit by that instance.

Implementation note (part 2): there is no migration commit. The sidecar overlays `<doc>/pins` on the canvas document, so older pins keep showing from the canvas document until someone changes them, and every new change goes to `<doc>/pins` (see [team sync](../team-sync.md)).

### Versions

Because roles change what every peer accepts, a peer without role support would accept what others refuse and diverge.

The `hello` and join messages add the `team` format `paprika-team/2`. Peers on `paprika-team/1` are refused with the same actionable error used for a mismatched document format (see the "Version compatibility" table in `team-sync.md`). Everyone in a team updates together, as with any format change.

### HTTP, MCP and UI

#### HTTP API

- `POST /api/team/invites`: accepts `role` (default `editor`).
- `PUT /api/team/members/{key}/role`: updates a member's role with `{role}` (new endpoint).
- `POST /api/team/handover`: transfers the founder chain with `{key}` (founder only).
- `GET /api/team`: reports each member's role and this instance's own role.

#### Write enforcement

The server refuses any write disallowed by the instance's role before `applyOps`:

- HTTP returns status 403.
- MCP returns a tool error naming the role.
- The canvas switches to view mode with a notice.

Local, unshared workspaces are unaffected.

#### UI (Time tab)

- Displays each person's role next to their row, with a **Fundador** label beside the **admin** role on the founder chain's current key.
- Includes a role picker inside **Convidar**.
- Gives admins **Mudar papel** and **Tornar admin** actions on each row.
- Places **Passar a fundação** on the founder's row.

The interface is designed before implementation (AGENTS rule 6).

### Delivery

1. Team file roles, checks in `accepts`, team format 2, and tests in `crates/sync` (no UI change; every member is editor or admin).
2. Pins in their own document, commenter and viewer enforcement, Go write guard, and HTTP endpoints.
3. Design board, then the **Time** tab and the read-only canvas.
4. Agent caps in delegation certificates, MCP error messages, and documentation.

## Maintainer decisions (2026-12-03)

1. Option B is accepted. Option C stays out; if a review gate is wanted later, it gets its own ADR on top of option B's roles.
2. Only admins invite. An invite signed by a non-admin does not count, and the UI shows **Convidar** to admins only.
3. The founder stays a permanent admin and can hand over the founder chain before leaving.
4. The founder gets an extra **Fundador** label next to the **admin** role, in the **Time** tab and the team keys list, so everyone can tell who holds the founder chain.

## Consequences

- A team can bring in people who only look or only comment, share admin power, and continue after its founder leaves.
- Every member of a team has to update at the same time (team format 2).
- Taking rights away has the same window as removal: a peer that imported envelopes past the cut before learning of the change keeps them. Dates come from the signer's clock, so an admin could backdate a grant.
- Pins move to their own document per workspace, which changes the team sync protocol and the sidecar's storage (a one-time migration).
- Roles cannot stop a member from reading: everyone in the team, viewers included, receives every shared workspace. To hide a workspace from someone, do not share it with the team.
