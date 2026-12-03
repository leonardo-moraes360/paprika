🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0018-papeis-no-time.md)

# ADR 0018: Roles in a team (who approves, who edits, who only looks)

- **Status:** Accepted (maintainer's decision, 2026-12-03: option B)
- **Date:** 2026-12-03
- **Backlog:** M "approval roles" (P2 pool), the last missing part of "Real-time multi-user editing"
- **Code today:** `crates/sync/src/team.rs` (team file, roster), `crates/sync/src/node.rs` (`on_envs`, `gate_versions`), `crates/sync/src/crdt.rs`, `server/internal/team` (`/api/team/*`), `apps/web/src/editor/regions/team.tsx`

## Context

ADR 0004 left "approval roles" for later. What the team file allows today (main `fce8115`):

| Action                                       | Who can do it                                             | Where                                       |
| -------------------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| Invite someone (sign their member entry)     | **any member**                                            | `TeamFile::add`, invite redeem in `node.rs` |
| Edit any shared workspace, people and agents | **any member**, and any agent with a certificate from one | `Roster::accepts` in `on_envs`              |
| Share a workspace with the team              | any member                                                | `POST /api/team/share`                      |
| Remove a member                              | **only the founder** (the last key of the founder chain)  | `TeamFile::remove`                          |
| Leave                                        | any member except the founder                             | `TeamFile::leave`                           |
| Rotate a key                                 | each member, for its own key                              | `TeamFile::rotate`                          |

So a team has one person with power (the founder), nobody can share that power, the founder can never leave, and
anyone who joins can invite more people and change everything. There is no way to bring in a client or a reviewer
who only looks or only comments.

Two facts shape any answer:

1. **There is no server to ask.** Every peer decides on its own whether to accept an envelope. A rule is only
   real if every peer computes the same answer from the same signed data, which today is the team file. A rule
   that only the author's own instance applies is a UI hint, not a permission.
2. **A CRDT never says no after the fact.** Loro cannot take an imported change back. Removal already lives with
   this: it carries an `upto` cut (per workspace and author, the last sequence number still accepted), and a peer
   that imported later envelopes before it learned of the removal keeps them (documented in team-sync.md, Limits).
   Any role change that takes rights away has the same window.

## Options

### A. Several admins, everyone else edits

The founder chain stays, and the team file gains admins. An admin (the founder or someone an admin named) invites,
removes, names and un-names admins. Everyone else edits everything, as today, but can no longer invite.

- Fixes: power can be shared, and the founder can leave once there is another admin.
- Does not fix: nobody can join only to look or comment.
- Cost: small. Grants signed like removals, `roster()` learns admins, the UI moves **Convidar** and **Remover**
  to admins.

### B. Roles per member: admin, editor, commenter, viewer (recommended)

A plus a role on every member, checked by every peer when it accepts an envelope:

| Role          | Edits the canvas | Comments (pins and replies) | Invites, removes, changes roles | Shares a workspace |
| ------------- | ---------------- | --------------------------- | ------------------------------- | ------------------ |
| **admin**     | yes              | yes                         | yes                             | yes                |
| **editor**    | yes              | yes                         | no                              | yes                |
| **commenter** | no               | yes                         | no                              | no                 |
| **viewer**    | no               | no                          | no                              | no                 |

- **Agents** get at most their member's role. A member can also cap their own agents lower (for example an
  editor who lets agents only comment), written in the agent's delegation certificate, so peers check it too.
- **Invites carry the role** chosen by the admin who makes the link; the joiner sees it in the preview.
- **What a peer enforces:** envelopes from a viewer are refused; envelopes from a commenter are accepted only when
  they touch pins and replies. On their own instance, a viewer or commenter gets a read-only canvas for shared
  workspaces (the Go server refuses the write with a clear error, for the canvas, HTTP and MCP alike), so
  nobody draws something that would then be refused by everyone else.
- Fixes everything A fixes, plus clients and reviewers who only look or comment.
- Cost: medium. See the design below.

### C. B plus approval of changes (a review gate)

B, plus "protected" workspaces where an editor's changes do not land directly: they become a proposal that an
admin (or a new **reviewer** role) approves or rejects, like a pull request on the canvas.

- Needs a branch per proposal (a Loro fork kept beside the shared document), a diff view on the canvas, merge and
  conflict handling when the shared document moved on, and a way for agents to work on a proposal.
- This is a feature of its own, larger than B. If you want it, the recommendation is B now and C as its own ADR
  later, built on the roles of B.

## Design for B

### Team file

```json
"roles": [{"key": "<key>", "role": "commenter", "by": "<admin key>", "at": 1795300700,
           "upto": {"<doc>": {"<author>": 12}}, "sig": "<hex>"}]
```

- Signed by an admin over `paprika-role/1`, team, key, role, by, at and the canonical JSON of `upto`; merges as a
  union like removals and rotations.
- **A member's role** is the one of its latest valid grant by `at`; a grant counts only if its signer was an admin
  at that `at`. With no grant: the founder chain is admin and everyone else is **editor**, so every existing team
  keeps working exactly as today.
- **Member entries** gain `role` (the role the invite carried). An entry counts only if its signer was an admin at
  its `at`, from the version that introduces roles on; entries already in the file stay valid.
- **Taking rights away** (editor to commenter, commenter to viewer) carries an `upto` cut taken from the signer's
  log, like a removal: envelopes up to the cut are judged by the old role, later ones by the new. Giving rights
  needs no cut.
- **Admins:** the founder chain is always admin and cannot be demoted or removed (as today). Any admin can grant
  and remove admins, and can remove non-admins. An admin other than the founder chain can leave on their own.
- **The founder leaving** becomes possible once there is at least one other admin: the founder signs a handover
  (a rotation-like entry that moves the founder chain to that admin's key), then leaves. Without another admin the
  founder still cannot leave.

### Checking envelopes

- `Roster::accepts` returns the role in force for that author and sequence number; agents are checked against
  the smaller of their member's role and the cap in their certificate.
- **Viewer:** refused, counted in `rejected` with the reason `viewer`.
- **Commenter:** pins and replies move to their own Loro document per workspace (`<doc>/pins`), with its own
  envelopes and sequence numbers. Then the check is one string comparison on the envelope's `doc`, with no need to
  import the blob into a fork to see what it touches. A commenter's envelope for the canvas document is refused.
- The migration of pins into their own document runs once per shared workspace on each instance, as a commit by
  that instance, and is idempotent. *Implementation note (part 2):* there is no migration commit. The sidecar
  overlays `<doc>/pins` on the canvas document, so older pins keep showing from the canvas document until someone
  changes them, and every new change goes to `<doc>/pins` (see [team sync](../team-sync.md)).

### Versions

Roles change what every peer accepts, so a peer that does not know them would accept what the others refuse and
diverge. The `hello` and join messages gain `team` format `paprika-team/2`. A peer on `paprika-team/1` is refused
with the same kind of actionable error as a different document format (the "Version compatibility" table in
team-sync.md). Everyone in a team updates together, as for a format change.

### HTTP, MCP and UI

- `POST /api/team/invites` takes `role` (default `editor`). New `PUT /api/team/members/{key}/role` `{role}`.
  `POST /api/team/handover` `{key}` for the founder. `GET /api/team` reports each member's role and this
  instance's own.
- A write the instance's role does not allow is refused before `applyOps`: HTTP 403, an MCP tool error naming the
  role, and the canvas switches to view mode with a notice. Local, unshared workspaces are not affected.
- **Time** tab: the role next to each person, a role picker in **Convidar**, **Mudar papel** and **Tornar
  admin** on each row for admins, **Passar a fundação** on the founder's row. The founder chain's current key shows a **Fundador** label next to its **admin** role. Designed before it is built
  (AGENTS rule 6).

### Delivery

1. Team file roles, checks in `accepts`, team format 2, tests in `crates/sync` (no UI change; every member is
   editor or admin).
2. Pins in their own document, commenter and viewer enforced, Go guard on writes, HTTP.
3. Board, then the Time tab and the read-only canvas.
4. Agent caps in the certificate, MCP error messages, docs.

## Maintainer decisions (2026-12-03)

1. **Option B.** C stays out; if a review gate is wanted it gets its own ADR on top of B's roles.
2. **Only admins invite.** An invite signed by a non-admin does not count, and the UI offers **Convidar** to admins
   only.
3. **The founder stays a permanent admin and can hand over, then leave**, as designed above.
4. **The founder gets an extra label** (**Fundador**) next to the **admin** role, in the Time tab and the team
   keys list, so everyone can tell who holds the founder chain.

## Consequences

- A team can bring in people who only look or only comment, share admin power, and lose its founder.
- Every member of a team has to update at the same time (team format 2).
- Taking rights away has the same window as removal: a peer that imported envelopes past the cut before it
  learned of the change keeps them. Dates come from the signer's clock, so an admin could backdate a grant.
- Pins move to a document of their own per workspace, which changes the team sync protocol and the sidecar's
  storage (a one-time migration).
- Roles cannot stop a member from reading: everyone in the team, viewers included, receives every shared
  workspace. Hiding a workspace from someone means not sharing it with the team.
