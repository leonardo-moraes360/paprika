🇺🇸 English | [🇧🇷 Português](../pt-BR/explorar.md)

# Explore (Community)

Explore lets Paprika instances find each other's component libraries without a central server: each instance that turns it on joins a public gossip topic over Iroh, announces the libraries its owner chooses as small signed entries, and keeps the entries it hears ([ADR 0020](adr/0020-community-federation.md), section 4). It is **off by default**, separate from [federation](federation.md), and stays off until a person reads what it exposes and turns it on.

This page covers what exists today (PAP-A-171): the gossip node in `paprika-sync`, announcing and withdrawing libraries, and the entries kept locally. Search, block lists and the project's bootstrap node come with PAP-A-172; installing from Explore, the interface and the MCP tools with PAP-A-173 to PAP-A-175.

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
- `paprika explore withdraw <library id>` stops announcing a library; entries that already left expire within 7 days.

## Joining the topic

A node only hears what its neighbours pass on, so it must reach at least one node already on the topic. Until the project's bootstrap node exists (PAP-A-172), set `PAPRIKA_EXPLORE_BOOTSTRAP` to one or more node ids (or addresses as JSON), separated by spaces. Other settings:

| Variable | Meaning |
| --- | --- |
| `PAPRIKA_EXPLORE` | `off` locks Explore off |
| `PAPRIKA_EXPLORE_BOOTSTRAP` | Nodes to join through, separated by spaces |
| `PAPRIKA_EXPLORE_BIND` | Local UDP address of the sidecar (default: any) |
| `PAPRIKA_EXPLORE_NO_RELAY` | `1` turns off Iroh's relays (direct connections only; the IP is always seen) |

## How it works

- **Topic.** The SHA-256 of `paprika/explore/1`, over `iroh-gossip`.
- **Entry.** JSON with the fields above, the time and an expiry (at most 30 days, 7 by default). The signature is ed25519 over `paprika-explore/1\n` followed by the entry's bytes, so a signature made for anything else does not verify.
- **Persistence.** Each node keeps the entries it heard (in the sidecar and in SQLite, table `explore_entries`), sends a sample of them to new neighbours and again every hour. Only the newest version of each (publisher, library) is kept. Expired entries are removed every hour.
- **Packages.** Over `iroh-blobs` by ticket. Whoever fetches checks the package's signature and that its publisher is the key that signed the entry.
