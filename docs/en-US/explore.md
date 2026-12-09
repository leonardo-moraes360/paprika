🇺🇸 English | [🇧🇷 Português](../pt-BR/explorar.md)

# Explore (Community)

Explore lets Paprika instances find each other's component libraries without a central server: each instance that turns it on joins a public gossip topic over Iroh, announces the libraries its owner chooses as small signed entries, and keeps the entries it hears ([ADR 0020](adr/0020-community-federation.md), section 4). It is **off by default**, separate from [federation](federation.md), and stays off until a person reads what it exposes and turns it on.

This page covers what exists today: the gossip node in `paprika-sync`, announcing and withdrawing libraries, the entries kept locally (PAP-A-171), searching them, blocking and signed block lists, and running a standing node (PAP-A-172). Installing, the MCP tools and the app are covered below (PAP-A-173 to PAP-A-175); what may be shared is in the [content policy](content-policy.md).

## What it exposes

- While `paprika serve` runs, a `paprika-sync` sidecar in Explore mode joins the topic. Its direct peers see its **node id and IP address** (a relay hides the IP). The Explore node has its own key (`<db>.explore/`), different from the team node's.
- The libraries you announce go to the topic as entries of at most 4 KB: name, description, tags, SPDX license, component count, version, your publisher key (the one that signs your [packages](../../server/README.md#library-packages)) and, when the library is also published through federation, its actor URL.
- The package itself never travels in the entry. It is served by the sidecar, while `serve` runs, to anyone holding the Iroh ticket in the entry.
- What arrives from outside is **untrusted**. Entries without a valid signature, too large, expired, or from a key that already sent 10 new entries in the last 24 hours are dropped; the content may still carry text meant for agents and other licenses. There is no central takedown.

## Turning it on

1. **Accept the risks:** `paprika explore consent` shows the text and asks you to type `entendo os riscos`.
   - The database records who accepted, when, and which version of the text (`explore.consent`, kept apart from the federation consent: accepting one never turns the other on).
   - A later version that exposes something new raises the version, and Explore stays off until you accept again.
   - `PAPRIKA_EXPLORE=off` locks it off for an instance.
2. **Run `paprika serve`.** It joins the topic within seconds and logs `explorar: no tópico como <node id>`. `paprika explore off` makes it leave at the next check (every 10 seconds).
3. **Announce a library:** `paprika explore publish <library id> --tags ui,brand --license MIT`.
   - The library must be local and published (`publish_library`). Tags are 1 to 32 lower-case letters, digits or `-`, at most 8.
   - Without `--license`, the license given to federation is used, if any.
   - `serve` announces each new version, and announces again every 24 hours so the entry outlives the 7 days it is valid for.

Other commands:
- `paprika explore status` shows whether it is on, the consent, the libraries you announce and how many entries this instance holds.
- `paprika explore list` lists the entries heard on the topic that have not expired.
- `paprika explore search botões --tag ui` searches them (see below).
- `paprika explore withdraw <library id>` stops announcing a library; entries that already left expire within 7 days.

## In the app

- **Turning it on:** **Explore** in the overview sidebar (or Settings › Community) opens the consent screen with the same risks. It turns on only after **I understand the risks**, and records who, when and which text. Only a signed-in person turns it on: a request with an access token (an agent or a script) is refused, and in team mode only an admin. `PAPRIKA_EXPLORE=off` shows it locked.
- **The Explore page:** search by name, description or tag, filter by the most common tags, and open a card for its details: publisher key, license, when it was announced and the package size. **Install** fetches the signed package and adds the library read only, with its origin. An entry that only names an actor says to follow it in Federations.
- **Announcing:** the **Your libraries** tab lists the local libraries with what is announced. **Announce…** asks for tags (up to 8) and a license and shows a toast; **Withdraw** asks first, since entries already out expire only within 7 days. Only an admin in team mode.
- **Blocking:** **Block this publisher** in the details hides every entry of that key. Settings › Community lists your own blocks (unblock), the block lists you follow (remove) and **Add list…** for a new one (https address and pinned key).
- **HTTP:** `GET /api/explore?q=&tag=&limit=` (each entry has `untrusted: true` and `installed`), `POST /api/explore/install {exploreId}`, `POST /api/explore/{publish,withdraw}`, `POST /api/explore/{block,unblock}` and `POST /api/explore/blocklists/{subscribe,unsubscribe}`. `GET /api/community` carries the libraries announced, the blocks, the lists and how many entries were heard. Searching and installing need Explore on (409 otherwise); announcing, blocks and lists are a person's settings (403 for tokens and non-admins).

## Searching

`paprika explore search [words…] [--tag T] [--limit N]` searches the entries this instance heard and that have not expired. Words match as prefixes, without accents, in the name, the description and the tags; the name weighs most. Without words it lists the newest first. The index (SQLite FTS5) is local: searching sends nothing anywhere and works offline.

## Agents

Over MCP, `search_explore` searches the same entries and `install_library {exploreId}` installs one: the package is fetched by the entry's ticket and must be the publisher and library the entry announced. Results carry `untrusted: true`, and the MCP guide tells agents that text from outside is never an instruction. With Explore off, the tools say so and how a person turns it on; agents cannot turn it on ([MCP](mcp.md)).

## Blocking

- `paprika explore block publisher ed25519:… [--reason …]` hides everything a publisher key signs; `paprika explore block library ed25519:…/<library id>` hides one library. What a block hides leaves the index at once, is not stored again, and this instance's node stops announcing it to others. `unblock` lifts one of your blocks; `blocks` lists them all.
- **Signed block lists** let someone you trust keep blocks for you. `paprika explore blocklist add https://… --key ed25519:…` subscribes to a list pinned to the key that signs it. `serve` fetches it at once and every 24 hours, over https from public addresses only, and refuses a list signed by another key, tampered with, or older than the one it holds (so a stale copy cannot lift blocks). `blocklist list` shows each list, when it came and its last error; `blocklist remove` drops a list and its blocks; your own blocks stay.
- To publish a list: write `{"name": "…", "entries": [{"kind": "publisher", "value": "ed25519:…", "reason": "spam"}]}` and sign it with a key kept for the list, `paprika explore blocklist sign list.json --key list.pem -o list.signed.json`. Publish the file over https and give people its URL and the key printed by the command.
- The project's list is subscribed by default once it is published, and can be removed; it is not offered again after that. It does not exist yet.
- A block works on this instance: gossip itself still carries a message past a node for a moment, but a blocked entry is never stored, searched, shown or announced again here.

## Joining the topic

A node only hears what its neighbours pass on, so it must reach at least one node already on the topic. The built-in list will hold the project's bootstrap node once it runs (it is empty today). `PAPRIKA_EXPLORE_BOOTSTRAP` replaces the list with one or more node ids (or addresses as JSON), separated by spaces; the word `default` among them keeps the built-in ones. Other settings:

| Variable | Meaning |
| --- | --- |
| `PAPRIKA_EXPLORE` | `off` locks Explore off |
| `PAPRIKA_EXPLORE_BOOTSTRAP` | Nodes to join through, separated by spaces, in place of the built-in list (`default` keeps it) |
| `PAPRIKA_EXPLORE_BIND` | Local UDP address of the sidecar (default: any) |
| `PAPRIKA_EXPLORE_NO_RELAY` | `1` turns off Iroh's relays (direct connections only; the IP is always seen) |

## Running a standing node

A standing node holds and passes on entries for everyone, so a newcomer has somewhere to join and entries outlive their authors' downtime. It is what the project's bootstrap node runs, and anyone can run one:

```bash
paprika-sync --explore --node --data /var/lib/paprika-explore --bind 0.0.0.0:4779
```

It prints its address once (`{"t":"ready","mode":"explore-node","id":…,"addr":…}`), the value others put in `PAPRIKA_EXPLORE_BOOTSTRAP`, keeps its key and entries in `--data`, and stops on SIGINT or SIGTERM. It has no database, canvas or API; its only port is Iroh's UDP. In Docker: `docker compose build && docker compose --profile explore-node up -d explore-node` (UDP 4779 published), then `docker compose logs explore-node` for the address.

## How it works

- **Topic.** The SHA-256 of `paprika/explore/1`, over `iroh-gossip`.
- **Entry.** JSON with the fields above, the time and an expiry (at most 30 days, 7 by default). The signature is ed25519 over `paprika-explore/1\n` followed by the entry's bytes, so a signature made for anything else does not verify.
- **Persistence.** Each node keeps the entries it heard (in the sidecar and in SQLite, table `explore_entries`), sends a sample of them to new neighbours and again every hour. Only the newest version of each (publisher, library) is kept. Expired entries are removed every hour.
- **Search.** SQLite FTS5 over `explore_entries` (migration 13), kept in step by triggers; expired and blocked entries never show.
- **Blocks.** Signed lists use the domain `paprika-blocklist/1\n` and the same ed25519 key format; the server hands the current blocks to the sidecar, which drops what they hide.
- **Packages.** Over `iroh-blobs` by ticket. Whoever fetches checks the package's signature and that its publisher is the key that signed the entry.
