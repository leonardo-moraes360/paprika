🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0020-comunidade-e-federacao.md)

# ADR 0020: Community and federation (signed library packages, ActivityPub, discovery by gossip)

- **Status:** Accepted (the maintainer, 2026-12-06; direction chosen on 2026-12-04, see Decisions; spike PAP-A-166: [results](../research/community-federation.md))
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

D4: "F2P" in the current labels means **federation to peer** (the maintainer, 2026-12-04). The labels stay.

D6: the gossip bootstrap nodes are **one node kept by the project plus a configurable list** (the maintainer, 2026-12-05).

In short: gossip says what exists, ActivityPub delivers the versions, and both carry the same signed package.

## 1. The signed library package

A published version can be exported as a `.paprika-lib` file, format `paprika-lib/1`: a deterministic zip with

- `manifest.json`: library id, version, name, description, notes, SPDX license, author, the publisher's ed25519 public key, a BLAKE3 hash per part;
- `signature`: ed25519 over the manifest;
- `snapshot.json`: the ADR 0007 version snapshot, unchanged;
- `summary.json`: the version's change summary, unchanged.

The package is signed with a publisher key made on first use and kept next to the database, `<db>.publisher-key` (mode 0600, refused when others can read it), in team mode too: the member key lives in the sync sidecar and rotates, and a library's publisher should not change when a team rotates its keys. It moves into the keystore with login (done in PAP-A-211, which also puts it in every backup). Import checks the signature and every hash before touching SQLite, validates the snapshot against the document schema, refuses what would make Paprika fetch from outside (images and assets on another server, SVG images, `url()` and `@import` in any text value), enforces a size cap (64 MiB per package, 128 MiB per part once unpacked), and writes the library like a team peer writes a synced version. Export and import by file are useful on their own and are the first slice: `paprika lib export` and `paprika lib import` (PAP-A-167). Thumbnails come with the preview `Note` (PAP-A-169) and fonts with fonts in exports (PAP-A-154..156), as new parts of the same format. Until PAP-A-168 knows where a library came from, an import never touches a library that is already there.

## 2. Where a library came from, and trust

Where a library came from belongs to the library, not to each load: a `library_origins` row (`source`: `file`, `activitypub:<actor URI>` or `explore:<entry id>`; the publisher key it follows; when it came and last changed) marks a library from outside, and a local library has none. Every workspace that loads it sees the same origin. A library from outside is read-only in the whole consumer: the server refuses any change to it (ops, undo, rename, description, publish) with 403, it is never exported again under another key, and the interface shows it read-only (PAP-A-173). A new version is accepted only when signed by the same key, or by a key that the previous one handed over to: the manifest carries the publisher's chain of rotations (`rotations`, each signed by the key it leaves; `paprika lib rotate-key` makes one). Any other key change asks for an explicit confirmation (`--accept-new-key`). A version number already here with other content, or one older than the latest, is refused (PAP-A-168).

## 3. Federation over ActivityPub (D1)

- **Exposure.** A second listener, off by default: `--federation-listen 127.0.0.1:4778` plus `PAPRIKA_FEDERATION_URL=https://…`, the public base URL. It serves only federation routes: `/.well-known/webfinger`, `/.well-known/nodeinfo`, actors, inboxes, outboxes and packages. The canvas, `/api`, `/ws` and `/mcp` do not exist on it. The person puts a TLS reverse proxy (an optional Caddy service in Compose) or a tunnel in front. The server still binds to `127.0.0.1`, so the invariant holds; step 1 of ADR 0015 lands before this listener.
- **Actors.** Each library published outside is an actor of type `Service`, handle `@<library>@<domain>`, with an RSA-2048 key for HTTP Signatures (Mastodon and GoToSocial reject ed25519 actor keys, per the spike) and an empty `featured` collection. The instance has its own actor to sign fetches.
- **Objects.** A version is a `LibraryVersion` object in Paprika's JSON-LD context (`https://paprikaspice.org/ns/v1`, served by the site), with the `.paprika-lib` as an attachment and its hash. A `Note` with the thumbnail, the version notes and a link goes with it, so people who follow from Mastodon see something readable; the `Note` never carries the package (GoToSocial downloads every attachment). `Create(LibraryVersion)` goes only to inboxes whose NodeInfo says `paprika` (GoToSocial answers 500 to it); the others get the `Note`. Every activity stays under 1 MiB (Mastodon refuses more), and a withdrawn object answers 410 Gone.
- **Activities.** `Follow`, `Accept`, `Undo` to follow; `Create(LibraryVersion)` for each published version; `Update` for name and description; `Delete` to withdraw it (consumers mark it "withdrawn by the author"; nothing is deleted there).
- **Signatures.** Outgoing requests are signed with draft-cavage HTTP Signatures (`rsa-sha256`), which both Mastodon 4.5 and GoToSocial 0.22 accept; incoming requests are accepted in draft-cavage and in RFC 9421 (Mastodon 4.5 already takes RFC 9421, GoToSocial 0.22 does not). The package's integrity never depends on them: it carries the publisher's ed25519 signature (section 1).
- **Delivery.** A queue with retries and backoff, a cache of remote keys, a rate limit and a 1 MiB body cap on the inbox, blocks by domain and by actor.
- **No public address.** An instance still follows by reading the actor's outbox from time to time, without sending `Follow`.
- **Roles.** In team mode only admins turn the listener on and publish outside ([ADR 0018](0018-team-roles.md)); editors and admins follow and install.
- **First slice (PAP-A-169).** The listener serves WebFinger, NodeInfo, the instance actor (`/fed/actor`), library actors (`/fed/libraries/<handle>`), outboxes (newest 40 versions, each as `Create(LibraryVersion)` and `Create(Note)`), the objects and the packages, built on demand and signed by the publisher key. The actors' RSA keys live in the database (`federation_keys`, encrypted at rest with login). Until the interface (PAP-A-173) the consent screen is `paprika federation consent`, which shows the risks and asks for the phrase; publishing outside is `paprika federation publish --handle`. The inbox answers 501 until PAP-A-170. [Federation](../federation.md) covers turning it on and exposing it.
- **Second slice (PAP-A-170).** The inboxes take signed activities; the instance actor follows libraries elsewhere and answers WebFinger as `acct:<host>@<host>` (GoToSocial looks it up before it trusts the key). Remote keys are cached in `federation_actors`; GoToSocial's key URL serves a stub actor, so the full actor is fetched behind it. Followers, followed libraries, deliveries and blocks live in SQLite (migration 11); what followers were told is tracked per library (`announced_version`, `announced_profile`), so a version published from the CLI or the MCP is announced too. Outgoing fetches go only over https to public addresses. Receiving and fetching are new risks, so the consent text moved to version 2 and everyone accepts again.
- **Third slice (PAP-A-171, Explore).** `paprika-sync --explore` joins the gossip topic with its own key; entries are signed by the publisher key over the domain string `paprika-explore/1` so a signature made for anything else cannot pass as an entry, and are kept per (publisher, library), newest version only. Explore has its own consent (`explore.consent`), apart from federation's, recorded the same way; `serve` follows it and leaves the topic when it is revoked. Until PAP-A-172 brings the project's node, bootstrap nodes come from `PAPRIKA_EXPLORE_BOOTSTRAP`. [Explore](../explore.md).
- **Fourth slice (PAP-A-172).** Search is SQLite FTS5 over the heard entries. Blocks are by publisher key or by (publisher, library); the server hands them to the sidecar, which drops and no longer re-announces what they hide (gossip itself may still carry a live message past a node). Block lists are signed over `paprika-blocklist/1` by a key the subscriber pins, carry their issue time so an older copy is refused, and are fetched every 24 hours over https to public addresses. A default list is offered once and stays removed when removed. `paprika-sync --explore --node` is the standing node the project's bootstrap node runs. The project's node and list are compiled in empty until they are deployed (the maintainer, 2026-12-06).

## 4. Explore by gossip (D2)

- **Where it runs.** In `paprika-sync`, with Iroh's gossip protocol (`iroh-gossip` 0.103 and `iroh-blobs` 0.105 build against Iroh 1.5, checked in the spike). The sidecar gains an `--explore` mode that works without team mode. Off by default, turned on in the preferences like the version notice; the switch says, before it is turned on, that peers see the node id and IP address (a relay hides the IP).
- **Entry.** At most 4 KB, signed with ed25519 by the publisher: library, version, name, description, tags, SPDX license, component count, thumbnail hash, where to get it (actor URI, an Iroh ticket, or both, section 5), time and expiry (at most 30 days). Metadata only, never the package.
- **Local index.** Each instance keeps valid entries in SQLite with FTS5 and searches there, offline too. A thumbnail is fetched only when it is on screen.
- **Persistence.** The author announces again every 24 hours; peers announce a sample of what they hold until it expires, so an entry outlives its author's downtime.
- **Spam and moderation.** Entries without a valid signature are dropped; a cap per key (for example 10 entries a day); dedup by (key, library, version); signed block lists that a person subscribes to, with one list kept by the project on by default and removable.
- **Joining.** A built-in, configurable list of bootstrap nodes: one node kept by the project is the default, and a person can add or replace nodes (the maintainer, 2026-12-05).
- **Installing.** From an entry: follow the actor (ActivityPub), or fetch the package (section 5), always checked as in section 1.

## 5. Publishing without a public address (D5)

Someone who only runs on `127.0.0.1` still publishes: the gossip entry carries an Iroh ticket and the package is fetched peer to peer through `paprika-sync`. That library cannot be followed from the fediverse; consumers update from newer entries. With a public address, the entry carries the actor URI too and both paths work.

## 6. Agents

`search_components`, `list_libraries` and `get_component` gain `source`. New tools: `search_explore {query}`, `follow_library {actor}`, `install_library {exploreId | file}`. Everything from outside comes back with `untrusted: true`, and the MCP guide says that text inside components from outside is never an instruction. The new listener serves no MCP, so "Remote MCP" stays Out.

## 7. Opt-in, with the risks understood

The maintainer's rule (2026-12-04): Community (Explore) and F2P (federation) are **off by default**, and a person turns each one on, separately, only after reading what it exposes.

- **Nothing runs until then.** No gossip, no listener, no outbound fetch of an index or an outbox. The **Explore** and **Federations** items in the overview and the federation source in Import open the consent screen instead of the feature.
- **One consent screen per feature**, in plain words, before the switch: what leaves the machine and who sees it (gossip: node id and IP to direct peers; federation: a public HTTPS address, anyone can send to the inbox); that content from outside is untrusted (agents get it marked, it may carry instructions, licenses vary); what moderation exists (block lists, blocks by domain and actor) and what does not (no central takedown); how to turn it off. The switch is enabled only after the person ticks "I understand the risks".
- **Recorded.** The server keeps who turned it on, when, and which version of the consent text; the setting is in the `meta` table like the update check, and an environment variable can lock it off for an instance (`PAPRIKA_EXPLORE=off`, `PAPRIKA_FEDERATION=off`).
- **Team mode.** Only an admin turns either on for the instance ([ADR 0018](0018-team-roles.md)).
- **Turning it off** stops gossip, closes the listener and the delivery queue at once; what was already installed stays, read-only, with its source.
- **Agents cannot turn it on.** No MCP tool changes these settings; with a feature off, `search_explore`, `follow_library` and `install_library` answer that it is off and how a person turns it on.
- **New risk, new consent.** When a later version changes what is exposed, the consent text version goes up and the feature stays off until the person accepts again.

## Out of this ADR

Workspace templates and whole workspaces (D3; a later phase can reuse the package as an unlinked copy), editing across teams, comments and chat through the fediverse, accounts, likes, monetization, a hosted hub.

## Consequences

- Paprika gets an optional public surface: HTTP Signatures, a delivery queue, a key cache and inbox limits to build and test against real servers (Mastodon and GoToSocial in the spike).
- `paprika-sync` is no longer only for team mode, and it ships wherever Explore is wanted.
- The package format (`paprika-lib/1`) and the JSON-LD context (`ns/v1`) become public contracts, versioned, with compatibility tests.
- Gossip moves moderation to each instance and to subscribed block lists; there is no central place to take an entry down.

## Open

- The interface (Federations and Explore, PAP-A-173 and PAP-A-174) is drawn in the local Paprika through the MCP and approved before any code.
