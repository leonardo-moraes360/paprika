🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0020-comunidade-e-federacao.md)

# ADR 0020: Community and federation (signed library packages, ActivityPub, discovery by gossip)

| Field | Value |
| --- | --- |
| Status | Accepted (the maintainer, 2026-12-06; direction chosen on 2026-12-04, see Decisions; spike PAP-A-166: [results](../research/community-federation.md)) |
| Date | 2026-12-04 |
| Backlog | PAP-A-165 (this ADR) to PAP-A-176, section AJ |
| Code today | `apps/web/src/components/frontends/overview/sidebar.tsx` (Community section: **Explore** and **Federations (F2P)** disabled, "soon"); `apps/web/src/components/frontends/import-dialog/source-tab.tsx` (source "From another team through federation (F2P)", "soon"); `crates/sync` (Iroh 1.5, ed25519 keys, signed envelopes); `server/internal/team` |
| Related | [ADR 0007](0007-component-libraries.md) (libraries and published versions), [ADR 0019](0019-design-system.md) (the design system travels with the library), [ADR 0004](0004-p2p-team-sync.md) (Iroh transport), [ADR 0018](0018-team-roles.md) (roles), [ADR 0015](0015-access-encryption-backups.md) (access and exposure) |

## Context

The overview already reserves a Community section with **Explore** and **Federations**, drawn on 2026-11-25 without a specification. Nothing in the backlog, roadmap, or existing ADRs defines what they do.

Four constraints shape the design:

1. [ADR 0007](0007-component-libraries.md) left "libraries from another server by URL" out. A published library version is already an immutable snapshot (components, dependencies, tokens, modes, fonts, and, since the amendment, the design system rules), and consumers already accept or skip versions.
2. The server binds to `127.0.0.1` by default and validates Origin/Host (a project invariant). "Remote MCP" and "sharing settings, SSO, organizations, hosted CDN assets" are Out in the backlog.
3. Team mode allows one team per instance, and every member receives every shared workspace ([team sync, Limits](../team-sync.md#limits-v1)). Federation cannot act as a second team.
4. External content reaches agents through the MCP, so names and text inside a library create a prompt injection surface.

## Decisions

Maintainer choices on 2026-12-04:

| # | Question | Choice | Not chosen |
| --- | --- | --- | --- |
| D1 | Federation model | ActivityPub | team-to-team over Iroh; workspaces edited across teams |
| D2 | Where Explore lives | Peer-to-peer discovery by gossip | a curated static index in Git; a hosted hub |
| D3 | What is shared first | Libraries only, with their design system | libraries and workspace templates; any workspace |
| D5 | How someone without a public HTTPS address publishes | Public address or Iroh | public address only; a hosted community instance |

- D4: "F2P" in the current labels means "federation to peer" (the maintainer, 2026-12-04). The labels stay.
- D6: The gossip bootstrap nodes are one node kept by the project plus a configurable list (the maintainer, 2026-12-05).

Gossip advertises what exists, ActivityPub delivers the versions, and both carry the same signed package.

## 1. The signed library package

A published version exports as a `.paprika-lib` file in format `paprika-lib/1`, a deterministic zip containing:

- `manifest.json`: library id, version, name, description, notes, SPDX license, author, the publisher's ed25519 public key, and a BLAKE3 hash per part
- `signature`: ed25519 signature over the manifest
- `snapshot.json`: the ADR 0007 version snapshot, unchanged
- `summary.json`: the version's change summary, unchanged

Thumbnails arrive with the preview `Note` (PAP-A-169), and fonts arrive with font export support (PAP-A-154..156), as additional parts of the same format.

### Publisher signing key

Paprika creates a publisher key on first use and stores it next to the database at `<db>.publisher-key` with mode `0600` (refusing the file if others can read it). Team mode uses this separate key too: a member key lives in the sync sidecar and rotates, and a library's publisher should stay the same when a team rotates its keys.

With login (PAP-A-211), the publisher key moves into the keystore, which also includes it in every backup.

### Import validation and CLI

Standalone file export and import form the first slice through `paprika lib export` and `paprika lib import` (PAP-A-167).

Before touching SQLite, import checks the signature and every BLAKE3 hash, validates the snapshot against the document schema, and enforces size caps (64 MiB per package, 128 MiB per part once unpacked). It refuses any content that would cause Paprika to fetch from an external server:

- images and assets hosted on another server
- SVG images
- `url()` and `@import` in any text value

Valid imports write the library the same way a team peer writes a synced version. Until PAP-A-168 tracks library provenance, an import never modifies a library that already exists locally.

## 2. Where a library came from, and trust

### Origin and read-only rules

Origin belongs to the library itself, so every workspace that loads a library sees the same origin. Local libraries have no origin record. External libraries have a row in `library_origins` storing:

- `source`: `file`, `activitypub:<actor URI>`, or `explore:<entry id>`
- the publisher key the library follows
- timestamps for when it arrived and when it last changed

An external library is read-only across the entire consumer instance. The server rejects any modification (ops, undo, rename, description, publish) with `403`, never re-exports it under another key, and the interface shows it read-only (PAP-A-173).

### Updates and key rotation

A new version is accepted only when signed by the same key or by a key handed over from the previous one. The manifest carries the publisher's rotation chain (`rotations`, each entry signed by the outgoing key and generated by `paprika lib rotate-key`).

Any other key change requires explicit confirmation (`--accept-new-key`). A version number that already exists locally with different content, or one older than the latest installed version, is refused (PAP-A-168).

## 3. Federation over ActivityPub (D1)

### Exposure and roles

Federation runs on a second HTTP listener, off by default, configured with `--federation-listen 127.0.0.1:4778` and `PAPRIKA_FEDERATION_URL=https://…` (the public base URL). It serves only federation routes: `/.well-known/webfinger`, `/.well-known/nodeinfo`, actors, inboxes, outboxes, and packages. The canvas, `/api`, `/ws`, and `/mcp` do not exist on this listener.

Operators put a TLS reverse proxy (such as an optional Caddy service in Compose) or a tunnel in front of it. The server still binds to `127.0.0.1`, so the loopback invariant holds. Step 1 of ADR 0015 lands before this listener.

Instances without a public address can still follow remote libraries by polling the actor's outbox periodically without sending `Follow`.

In team mode, only admins can turn the listener on and publish externally ([ADR 0018](0018-team-roles.md)). Editors and admins can follow and install.

### Actors, objects, and activities

Each externally published library is an ActivityPub actor of type `Service` with handle `@<library>@<domain>`, an RSA-2048 key for HTTP Signatures (Mastodon and GoToSocial reject ed25519 actor keys, per the spike), and an empty `featured` collection. The instance has its own actor to sign outgoing fetches.

A published version is a `LibraryVersion` object in Paprika's JSON-LD context (`https://paprikaspice.org/ns/v1`, served by the site), carrying the `.paprika-lib` file as an attachment alongside its hash. A companion `Note` carries the thumbnail, version notes, and a link so followers on Mastodon see readable content. The `Note` never carries the package because GoToSocial downloads every attachment.

`Create(LibraryVersion)` goes only to inboxes whose NodeInfo reports `paprika` (GoToSocial answers `500` to it); other servers receive the `Note`. Every activity stays under 1 MiB (Mastodon refuses larger payloads), and a withdrawn object answers `410 Gone`.

Supported activities:

- `Follow`, `Accept`, `Undo`: following and unfollowing
- `Create(LibraryVersion)`: publishing a new version
- `Update`: updating library name and description
- `Delete`: withdrawing a library (consumers mark it "withdrawn by the author" and delete nothing locally)

### Signatures and delivery

Outgoing requests are signed with draft-cavage HTTP Signatures (`rsa-sha256`), accepted by both Mastodon 4.5 and GoToSocial 0.22. Incoming requests are accepted in both draft-cavage and RFC 9421 (Mastodon 4.5 accepts RFC 9421; GoToSocial 0.22 does not). Package integrity does not depend on HTTP Signatures because the package carries the publisher's ed25519 signature (section 1).

Delivery uses a retry queue with backoff, a cache of remote keys, rate limits, a 1 MiB body cap on the inbox, and blocks by domain or actor.

### Implementation slices

#### First slice: outbound publishing (PAP-A-169)

The listener serves WebFinger, NodeInfo, the instance actor (`/fed/actor`), library actors (`/fed/libraries/<handle>`), outboxes (newest 40 versions, each as `Create(LibraryVersion)` and `Create(Note)`), objects, and on-demand packages signed by the publisher key.

Actor RSA keys live in the database (`federation_keys`, encrypted at rest with login). Until the interface lands (PAP-A-173), `paprika federation consent` displays the risks and asks for the confirmation phrase, and `paprika federation publish --handle` publishes externally. The inbox answers `501` until PAP-A-170. See [Federation](../federation.md) for setup and exposure instructions.

#### Second slice: inboxes and following (PAP-A-170)

Inboxes accept signed activities. The instance actor follows remote libraries and answers WebFinger as `acct:<host>@<host>` (GoToSocial queries this before trusting the key). Remote keys are cached in `federation_actors`; because GoToSocial's key URL serves a stub actor, Paprika fetches the full actor behind it.

Followers, followed libraries, deliveries, and blocks live in SQLite (migration 11). Delivery progress is tracked per library (`announced_version`, `announced_profile`), so versions published from the CLI or MCP are announced too.

Outgoing fetches use HTTPS to public addresses only. Receiving and fetching add new risks, so the consent text moves to version 2 and everyone must accept again.

#### Third slice: Explore over gossip (PAP-A-171)

`paprika-sync --explore` joins the gossip topic with its own key. Entries are signed by the publisher key over the domain string `paprika-explore/1` (so a signature created for anything else cannot pass as an entry) and stored per `(publisher, library)`, keeping only the newest version.

Explore has its own consent (`explore.consent`), separate from federation's and recorded the same way; `serve` follows it and leaves the topic when consent is revoked. Until PAP-A-172 brings the project's node, bootstrap nodes come from `PAPRIKA_EXPLORE_BOOTSTRAP`. See [Explore](../explore.md).

#### Fourth slice: search, blocks, and bootstrap node (PAP-A-172)

Search runs SQLite FTS5 over heard entries. Blocks apply by publisher key or by `(publisher, library)`. The server passes them to the sidecar, which drops and stops re-announcing blocked items (gossip itself may still carry a live message past a node).

Block lists are signed over `paprika-blocklist/1` by a key pinned by the subscriber, include their issue timestamp so older copies are refused, and refresh every 24 hours over HTTPS from public addresses only. A default list is offered once and stays removed if the user removes it.

`paprika-sync --explore --node` runs the standing node used by the project's bootstrap node. The project's node and list are compiled in empty until deployed (the maintainer, 2026-12-06).

## 4. Explore by gossip (D2)

### Runtime and joining

Explore runs in `paprika-sync` using Iroh's gossip protocol (`iroh-gossip` 0.103 and `iroh-blobs` 0.105 build against Iroh 1.5, checked in the spike). The sidecar adds an `--explore` mode that works without team mode.

Explore is off by default and enabled in preferences like the version notice. Before the switch is turned on, it explains that peers see the node id and IP address (a relay hides the IP).

Joining uses a built-in, configurable list of bootstrap nodes: one node kept by the project is the default, and users can add or replace nodes (the maintainer, 2026-12-05).

### Entries, indexing, and persistence

Each entry holds at most 4 KB of metadata (never the package) signed with ed25519 by the publisher: library, version, name, description, tags, SPDX license, component count, thumbnail hash, where to get it (actor URI, an Iroh ticket, or both; see section 5), timestamp, and expiry (at most 30 days).

Each instance stores valid entries in SQLite with FTS5 and searches locally, including offline. Thumbnails are fetched only when shown on screen.

Authors re-announce every 24 hours, and peers re-announce a sample of what they hold until expiry so an entry outlives its author's downtime.

### Spam control and installation

Entries without a valid signature are dropped. Instances enforce a per-key cap (for example, 10 entries a day), deduplicate by `(key, library, version)`, and support subscribed signed block lists (one list kept by the project is on by default and removable).

Installing from an entry either follows the actor over ActivityPub or fetches the package directly (section 5), always running the checks from section 1.

## 5. Publishing without a public address (D5)

Someone running only on `127.0.0.1` can still publish: the gossip entry carries an Iroh ticket, and consumers fetch the package peer to peer through `paprika-sync`. That library cannot be followed from the fediverse, so consumers update from newer gossip entries.

When an instance has a public address, the entry carries the actor URI too and both paths work.

## 6. Agents

`search_components`, `list_libraries`, and `get_component` gain a `source` field. Paprika adds three MCP tools:

- `search_explore {query}`
- `follow_library {actor}`
- `install_library {exploreId | file}`

Everything from outside returns with `untrusted: true`, and the MCP guide states that text inside external components is never an instruction. Because the federation listener serves no MCP routes, "Remote MCP" stays Out.

## 7. Opt-in, with the risks understood

The maintainer's rule (2026-12-04): Community (Explore) and F2P (federation) are off by default, and a person turns each one on separately only after reading what it exposes.

### Before enabling

Nothing runs until a feature is enabled: no gossip, no listener, and no outbound fetch of an index or outbox. Selecting **Explore** or **Federations** in the overview, or choosing the federation source in Import, opens the consent screen instead of the feature.

Each feature has its own plain-language consent screen before the switch, explaining:

- what leaves the machine and who sees it (gossip: node id and IP to direct peers; federation: a public HTTPS address where anyone can send to the inbox)
- that external content is untrusted (agents receive it marked, it may carry instructions, and licenses vary)
- what moderation exists (block lists, blocks by domain and actor) and what does not (no central takedown)
- how to turn it off

The switch stays disabled until the user ticks "I understand the risks".

### Consent tracking, permissions, and revocation

The server records who turned each feature on, when, and which version of the consent text they accepted. The setting lives in the `meta` table (like the update check), and environment variables can lock either feature off for an instance (`PAPRIKA_EXPLORE=off`, `PAPRIKA_FEDERATION=off`).

In team mode, only an admin can turn either feature on for the instance ([ADR 0018](0018-team-roles.md)). Agents cannot turn either on: no MCP tool changes these settings, and when a feature is off, `search_explore`, `follow_library`, and `install_library` answer that it is off and explain how a person can turn it on.

Turning a feature off stops gossip and closes the listener and delivery queue at once. Anything already installed stays locally, read-only, with its source recorded.

When a later version changes what a feature exposes, the consent text version goes up and the feature stays off until the person accepts again.

## Out of this ADR

- Workspace templates and whole workspaces (D3; a later phase can reuse the package as an unlinked copy)
- Editing across teams
- Comments and chat through the fediverse
- Accounts, likes, monetization, and a hosted hub

## Consequences

- Paprika gets an optional public surface: HTTP Signatures, a delivery queue, a key cache, and inbox limits to build and test against real servers (Mastodon and GoToSocial in the spike).
- `paprika-sync` is no longer only for team mode and ships wherever Explore is wanted.
- The package format (`paprika-lib/1`) and the JSON-LD context (`ns/v1`) become public, versioned contracts with compatibility tests.
- Gossip moves moderation to each instance and to subscribed block lists; there is no central place to take an entry down.

## Open

- The interface (Federations and Explore, PAP-A-173 and PAP-A-174) is drawn in the local Paprika through the MCP and approved before any code.
