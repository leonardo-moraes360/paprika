🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0020-comunidade-e-federacao.md)

# ADR 0020: Community and federation (signed library packages, ActivityPub, discovery by gossip)

- **Status:** Proposed (the maintainer chose the direction on 2026-12-04, see Decisions; the details below wait for review and for the spike, PAP-A-166)
- **Date:** 2026-12-04
- **Backlog:** PAP-A-165 (this ADR) to PAP-A-176, section AJ
- **Code today:** `apps/web/src/components/frontends/overview/sidebar.tsx` (Community section: **Explore** and **Federations (F2P)** disabled, "soon"), `apps/web/src/components/frontends/import-dialog/source-tab.tsx` (source "From another team through federation (F2P)", "soon"), `crates/sync` (Iroh 1.5, ed25519 keys, signed envelopes), `server/internal/team`
- **Related:** [ADR 0007](0007-component-libraries.md) (libraries and published versions), [ADR 0019](0019-design-system.md) (the design system travels with the library), [ADR 0004](0004-p2p-team-sync.md) (Iroh transport), [ADR 0018](0018-team-roles.md) (roles), [ADR 0015](0015-access-encryption-backups.md) (access and exposure)

## Context

The overview already reserves a Community section with **Explore** and **Federations**, drawn on 2026-11-25 and never specified. Nothing in the backlog, the roadmap or the ADRs says what they are.

What shapes the answer:

1. [ADR 0007](0007-component-libraries.md) left "libraries from another server by URL" out. A published library version is already an immutable snapshot (components, dependencies, tokens, modes, fonts and, since the amendment, the design system rules), and consumers already accept or skip versions.
2. The server binds to `127.0.0.1` by default and validates Origin/Host (a project invariant). "Remote MCP" and "sharing settings, SSO, organizations, hosted CDN assets" are Out in the backlog.
3. Team mode is one team per instance, and every member receives every shared workspace ([team sync, Limits](../team-sync.md#limits-v1)). Federation cannot be a second team.
4. Content from outside reaches agents through the MCP, so names and texts inside a library are a prompt injection surface.

## Decisions

The maintainer's choices on 2026-12-04, one per question:

| # | Question | Choice | Not chosen |
| --- | --- | --- | --- |
| D1 | Federation model | **ActivityPub** | team-to-team over Iroh; workspaces edited across teams |
| D2 | Where Explore lives | **Peer-to-peer discovery by gossip** | a curated static index in Git; a hosted hub |
| D3 | What is shared first | **Libraries only, with their design system** | libraries and workspace templates; any workspace |
| D5 | How someone without a public HTTPS address publishes | **Public address or Iroh** | public address only; a hosted community instance |

D4, what "F2P" means in the current labels, is still open: the labels stay as they are until the maintainer answers.

In short: gossip says what exists, ActivityPub delivers the versions, and both carry the same signed package.

## 1. The signed library package

A published version can be exported as a `.paprika-lib` file, format `paprika-lib/1`: a deterministic zip with

- `manifest.json`: library id, version, name, description, SPDX license, author, the publisher's ed25519 public key, a BLAKE3 hash per part;
- `snapshot.json`: the ADR 0007 version snapshot, unchanged;
- `thumbs/`, `fonts/`;
- `signature`: ed25519 over the manifest.

The key is the member key in team mode or, without a team, a publisher key made on first use and kept in the data volume (mode 0600). Import checks the signature and every hash before touching SQLite, sanitizes SVG and HTML the way paste does, enforces a size cap, and writes through `applyOps` like any import. Export and import by file are useful on their own and are the first slice.

## 2. Where a library came from, and trust

`library_loads` gains `source` (`local`, `activitypub:<actor URI>`, `explore:<entry id>`, `file`) and the publisher key's fingerprint. A library from outside is read-only in the whole consumer: **Open in library** opens it read-only. A new version is accepted only when signed by the same key, or by a rotation that the previous key signed; any other key change asks for an explicit confirmation.

## 3. Federation over ActivityPub (D1)

- **Exposure.** A second listener, off by default: `--federation-listen 127.0.0.1:4778` plus `PAPRIKA_FEDERATION_URL=https://…`, the public base URL. It serves only federation routes: `/.well-known/webfinger`, `/.well-known/nodeinfo`, actors, inboxes, outboxes and packages. The canvas, `/api`, `/ws` and `/mcp` do not exist on it. The person puts a TLS reverse proxy (an optional Caddy service in Compose) or a tunnel in front. The server still binds to `127.0.0.1`, so the invariant holds; step 1 of ADR 0015 lands before this listener.
- **Actors.** Each library published outside is an actor of type `Service`, handle `@<library>@<domain>`. The instance has its own actor to sign fetches.
- **Objects.** A version is a `LibraryVersion` object in Paprika's JSON-LD context (`https://paprikaspice.org/ns/v1`, served by the site), with the `.paprika-lib` as an attachment and its hash. A `Note` with the thumbnail and the version notes goes with it, so people who follow from Mastodon see something readable.
- **Activities.** `Follow`, `Accept`, `Undo` to follow; `Create(LibraryVersion)` for each published version; `Update` for name and description; `Delete` to withdraw it (consumers mark it "withdrawn by the author"; nothing is deleted there).
- **Signatures.** HTTP Signatures in the format Mastodon accepts today and in RFC 9421, one tried after the other; which servers need which is measured in the spike. The package's integrity never depends on them: it carries the publisher's ed25519 signature (section 1).
- **Delivery.** A queue with retries and backoff, a cache of remote keys, a rate limit and a body cap on the inbox, blocks by domain and by actor.
- **No public address.** An instance still follows by reading the actor's outbox from time to time, without sending `Follow`.
- **Roles.** In team mode only admins turn the listener on and publish outside ([ADR 0018](0018-team-roles.md)); editors and admins follow and install.

## 4. Explore by gossip (D2)

- **Where it runs.** In `paprika-sync`, with Iroh's gossip protocol (compatibility with Iroh 1.5 checked in the spike). The sidecar gains an `--explore` mode that works without team mode. Off by default, turned on in the preferences like the version notice; the switch says, before it is turned on, that peers see the node id and IP address (a relay hides the IP).
- **Entry.** At most 4 KB, signed with ed25519 by the publisher: library, version, name, description, tags, SPDX license, component count, thumbnail hash, where to get it (actor URI, an Iroh ticket, or both, section 5), time and expiry (at most 30 days). Metadata only, never the package.
- **Local index.** Each instance keeps valid entries in SQLite with FTS5 and searches there, offline too. A thumbnail is fetched only when it is on screen.
- **Persistence.** The author announces again every 24 hours; peers announce a sample of what they hold until it expires, so an entry outlives its author's downtime.
- **Spam and moderation.** Entries without a valid signature are dropped; a cap per key (for example 10 entries a day); dedup by (key, library, version); signed block lists that a person subscribes to, with one list kept by the project on by default and removable.
- **Joining.** A built-in, configurable list of bootstrap nodes.
- **Installing.** From an entry: follow the actor (ActivityPub), or fetch the package (section 5), always checked as in section 1.

## 5. Publishing without a public address (D5)

Someone who only runs on `127.0.0.1` still publishes: the gossip entry carries an Iroh ticket and the package is fetched peer to peer through `paprika-sync`. That library cannot be followed from the fediverse; consumers update from newer entries. With a public address, the entry carries the actor URI too and both paths work.

## 6. Agents

`search_components`, `list_libraries` and `get_component` gain `source`. New tools: `search_explore {query}`, `follow_library {actor}`, `install_library {exploreId | file}`. Everything from outside comes back with `untrusted: true`, and the MCP guide says that text inside components from outside is never an instruction. The new listener serves no MCP, so "Remote MCP" stays Out.

## Out of this ADR

Workspace templates and whole workspaces (D3; a later phase can reuse the package as an unlinked copy), editing across teams, comments and chat through the fediverse, accounts, likes, monetization, a hosted hub.

## Consequences

- Paprika gets an optional public surface: HTTP Signatures, a delivery queue, a key cache and inbox limits to build and test against real servers (Mastodon and GoToSocial in the spike).
- `paprika-sync` is no longer only for team mode, and it ships wherever Explore is wanted.
- The package format (`paprika-lib/1`) and the JSON-LD context (`ns/v1`) become public contracts, versioned, with compatibility tests.
- Gossip moves moderation to each instance and to subscribed block lists; there is no central place to take an entry down.

## Open

- D4: what "F2P" means, and whether the label stays.
- Who runs the gossip bootstrap nodes (proposal: one node kept by the project, plus a configurable list).
- The interface (Federations and Explore, PAP-A-173 and PAP-A-174) is drawn in the local Paprika through the MCP and approved before any code.
