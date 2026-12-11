🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/comunidade-e-federacao.md)

# Spike: HTTP Signatures, ActivityPub and gossip for community and federation

This spike (PAP-A-166) tests the assumptions in [ADR 0020](../adr/0020-community-federation.md) against running software. It checks what ActivityPub federation (D1) and gossip-based Explore (D2) require on both sides:

- HTTP Signatures in Go, using both draft-cavage (the format Mastodon accepts) and RFC 9421, against local Mastodon and GoToSocial servers.
- Follow, accept, publish, rename, withdraw, and unfollow flows between those servers and a Paprika-shaped actor.
- Maximum activity body and attachment sizes accepted by each server.
- Iroh gossip using the Iroh 1.5 release that `paprika-sync` already runs, plus fetching a package over an Iroh ticket.

Test baseline (`main` at `36ab1ff`, 2026-12-05): Mastodon 4.5.23 (`tootsuite/mastodon:v4.5`), GoToSocial 0.22.3, Go 1.26, `iroh` 1.5.0, `iroh-gossip` 0.103.0, and `iroh-blobs` 0.105.0.

## Summary

The plan in ADR 0020 holds. A Paprika actor written from scratch in Go followed, was followed by, published to, renamed itself on, and withdrew from both Mastodon and GoToSocial. On loopback, Iroh gossip delivered signed entries across three hops in under a millisecond, dropped forged entries, and transferred a 64 MiB package over an Iroh ticket in 0.28 s.

The tests turned up six constraints for the implementation:

- Use RSA for HTTP Signatures. Neither server accepts an ed25519 actor key: Mastodon returns 401 for draft-cavage or 500 for RFC 9421, and GoToSocial cannot resolve the actor at all. RSA-2048 with draft-cavage works on both. The publisher's ed25519 key stays for package signing (ADR 0020, section 1), so each library actor carries two keys.
- Sign outgoing requests with draft-cavage and accept both formats on incoming requests. Mastodon 4.5 accepts RFC 9421 on incoming GETs and POSTs, while GoToSocial 0.22 rejects it with 401. Both servers still sign all outgoing requests with draft-cavage.
- Leave the package out of the `Note`. GoToSocial downloads every attachment on a status, including `.paprika-lib`, and then discards it; Mastodon keeps it as an "unknown" attachment behind its media proxy. Send the package only in `LibraryVersion`.
- Send `Create(LibraryVersion)` only to Paprika instances. Mastodon accepts and ignores it (202), while GoToSocial returns 500. Use NodeInfo to identify the receiving software.
- Keep every activity body under 1 MiB and the preview image well under 16 MB. Mastodon refuses bodies over 1 MiB (413) and skipped downloading 16 MiB and 34 MiB images; GoToSocial accepted 4 MiB bodies and a 34 MiB image.
- Re-announce entries in gossip. Gossip keeps no history, so a node that joins after a broadcast misses it until someone announces again. Re-announcing (ADR 0020, section 4) is required for late joiners to see existing libraries.

One issue remains open for PAP-A-170: GoToSocial kept a status after our `Delete`, even with the object answering 410, whereas Mastodon removed it.

## What was built

| Piece | Path | Ships? |
| --- | --- | --- |
| `httpsig` package | `server/internal/federation/httpsig` | Yes (base for PAP-A-169 and PAP-A-170) |
| ActivityPub lab | `server/internal/federation/lab` | No (excluded from CI and `go test ./...`) |
| Explore probe | `crates/explore-spike` | No (separate `Cargo.lock`, outside CI) |

- `httpsig` signs and verifies draft-cavage (`rsa-sha256`, `hs2019`) and RFC 9421 (`rsa-v1_5-sha256`, `ed25519`), handles `Digest` and `Content-Digest` (RFC 9530), and includes a small Structured Fields parser and PEM helpers. Unit tests cover the RFC 9421 ed25519 test vector (B.2.6). It is not wired to any route yet.
- The ActivityPub lab (`lab.sh`, `compose.yaml`, `Caddyfile`, and `*_test.go` behind the `fedlab` build tag) runs Mastodon, Sidekiq, Postgres, Redis, GoToSocial, and Caddy with a local CA. Its Go test simulates a Paprika instance with three actors: `instance`, `brand` (RSA), and `edlib` (ed25519).
- The Explore probe runs loopback nodes with gossip and blobs to measure signed entries, tickets, and transfer timings.

### Running it again

```sh
# Lab (Docker, about 2 GB of images)
echo "172.30.0.10 masto.test gts.test paprika.test" | sudo tee -a /etc/hosts
server/internal/federation/lab/lab.sh up      # writes mastodon.env and root.crt (gitignored)
server/internal/federation/lab/lab.sh users   # ana@masto.test, bia@gts.test and their API tokens
cd server/internal/federation/lab && go test -tags fedlab -run TestFedLab -v -count=1 .
server/internal/federation/lab/lab.sh down    # removes containers and volumes

# Gossip and tickets
cd crates/explore-spike && cargo run --release
```

Each container trusts the lab's Caddy CA through `SSL_CERT_FILE`. Mastodon uses `ALLOWED_PRIVATE_ADDRESSES` and GoToSocial uses `GTS_HTTP_CLIENT_ALLOW_IPS` to allow private addresses, and GoToSocial's rate limit is turned off so the test can poll.

## Results: ActivityPub

### Signatures

| Request | Mastodon 4.5.23 | GoToSocial 0.22.3 |
| --- | --- | --- |
| Outbound GET of their actor or outbox, unsigned | 200 | 401 (signed fetch is mandatory) |
| Outbound GET, draft-cavage, RSA | 200 | 200 |
| Outbound GET, RFC 9421, RSA | 200 | 401 |
| Outbound POST to their inbox, draft-cavage, RSA | 202, status created | 202, status created |
| Outbound POST, RFC 9421, RSA | 202, status created | 401 |
| Outbound POST, draft-cavage, ed25519 actor | 401 | Actor cannot be resolved (500 on search) |
| Outbound POST, RFC 9421, ed25519 actor | 500 | Same |
| Requests they send us | draft-cavage, `rsa-sha256`, `(request-target) host date digest content-type` | draft-cavage, same headers |
| Unsigned GETs they send us | Media downloads | None |

Every inbound POST passed verification in `httpsig` using draft-cavage, with keys fetched from the sender's actor over a signed GET.

`rsa-sha256` is RSASSA-PKCS1-v1_5 by definition, and it is the only RSA scheme Mastodon and GoToSocial verify, so `httpsig` cannot use PSS for it. Sonar flags that as S5542. The maintainer accepted an exception on 2026-12-05 scoped to `httpsig.go`. Because Sonar's automatic analysis ignores `sonar.issue.ignore.multicriteria` in `.sonarcloud.properties`, the exception lives in the SonarCloud project settings.

### Following and publishing

| Step | Mastodon | GoToSocial |
| --- | --- | --- |
| WebFinger + actor resolution of `@brand@paprika.test` | OK; fetched actor and outbox | OK; fetched actor (requests WebFinger with `Accept: application/jrd+json` only, and returns 406 to an ActivityStreams `Accept`) |
| `Follow` reaches our inbox; our `Accept` sets status to `following` | OK | OK |
| Delivery target | `endpoints.sharedInbox` | User's `inbox` (actors advertise no shared inbox) |
| `Create(Note)` with an image, a `Document` (`application/vnd.paprika.lib+zip`), and a `Link` | Status with a local copy of the image and the package as `unknown` behind its media proxy; package was not downloaded | Status with the image only; the package was downloaded and dropped |
| `Create(LibraryVersion)` | 202, ignored | 500 |
| `Update` of the actor (new name) | Applied | Applied |
| `Delete(Note)` with a `Tombstone`, object answering 410 | Status removed | Status kept (also when the object is a plain ID) |
| Unfollow | `Undo(Follow)` received | `Undo(Follow)` received |

GoToSocial also requested the actor's `featured` collection and logged an error because none existed. Adding an empty `featured` collection avoids that error.

### Sizes

| Payload | Mastodon | GoToSocial |
| --- | --- | --- |
| Activity body: 65 KiB, 513 KiB, 1001 KiB | 202 | 202 |
| Activity body: 1101 KiB, 4097 KiB | 413 | 202 |
| PNG preview: 0.3 MiB, 4 MiB | Downloaded | Downloaded |
| PNG preview: 16 MiB, 34 MiB | Not downloaded (`unknown`) | Downloaded |

Once the package is left out of the `Note`, neither server fetches it, so package size is bounded only by Paprika's own cap (ADR 0020, section 1).

## Results: Iroh gossip and tickets

The probe ran five nodes on loopback with relays disabled: a chain (`a ← b ← c ← d`) plus one late-joining node.

| Check | Result |
| --- | --- |
| Usable payload with default `max_message_size` (4096) | 4055 bytes; larger broadcasts fail at the sender with an error |
| Signed entry (ed25519 over the JSON entry) | 654 bytes; 780 bytes with an Iroh ticket |
| `BlobTicket` with one direct IPv4 address | 126 characters |
| Three hops (`a → d`) | 0.5 ms |
| Forged entry (wrong publisher) and tampered entry | Both dropped by the receiver's signature check |
| Entry of 3654 bytes | Delivered; 4654 and 8654 bytes refused at the sender |
| Late joiner, before the author announces again | Nothing |
| Late joiner, after the author announces again | Received |
| Burst of 200 entries (`a → d`) | All 200 delivered in 99 ms |
| Package of 1, 16, and 64 MiB over a ticket (`a → d`) | 9 ms, 71 ms, 281 ms; content verified |

The 4 KB entry limit in ADR 0020 fits Iroh's default with room to spare. `iroh-gossip` 0.103 and `iroh-blobs` 0.105 both compile against `iroh` 1.5 without changing `paprika-sync`.

This probe did not measure NAT traversal or relays (everything ran on one machine), swarms larger than five nodes, node churn, or abuse beyond forged signatures.

## What changes in ADR 0020

These updates went into ADR 0020 in the same change, while it was still Proposed:

1. Each library actor gets an RSA-2048 key for HTTP Signatures, separate from the publisher's ed25519 key that signs packages. Outgoing requests use draft-cavage; incoming requests accept both draft-cavage and RFC 9421.
2. The preview `Note` carries the thumbnail and a link, never the package. The package travels only in `LibraryVersion`.
3. `Create(LibraryVersion)` goes only to inboxes whose NodeInfo reports `paprika`; all other inboxes receive only the `Note`.
4. Activities stay under 1 MiB, the inbox refuses larger payloads, and the preview image stays small (Paprika's own thumbnail, well under 16 MB).
5. Withdrawn objects answer 410 Gone, and each actor has an empty `featured` collection.

## Next

- PAP-A-165: the maintainer accepts ADR 0020 or asks for changes; the bootstrap nodes question is still open.
- PAP-A-167 (the signed package) has no dependency on this spike and can start.
- PAP-A-170 investigates the GoToSocial `Delete` behavior before the inbox ships.
