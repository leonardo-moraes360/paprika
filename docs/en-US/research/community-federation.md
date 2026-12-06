🇺🇸 English | [🇧🇷 Português](../../pt-BR/research/comunidade-e-federacao.md)

# Spike: HTTP Signatures, ActivityPub and gossip for community and federation

PAP-A-166, the spike that [ADR 0020](../adr/0020-community-federation.md) waits for. It checks, with running software instead of documentation, what the federation over ActivityPub (D1) and Explore by gossip (D2) need from each side:

- HTTP Signatures in Go, in the format Mastodon accepts (draft-cavage) and in RFC 9421, against a local Mastodon and a local GoToSocial;
- follow, accept, publish, rename, withdraw and unfollow between those servers and a Paprika-shaped actor;
- the largest body and attachment each server takes;
- Iroh gossip with the Iroh 1.5 that `paprika-sync` already uses, and fetching a package over an Iroh ticket.

Baseline: `main` at 36ab1ff, 2026-12-05. Mastodon 4.5.23 (`tootsuite/mastodon:v4.5`), GoToSocial 0.22.3, Go 1.26, `iroh` 1.5.0, `iroh-gossip` 0.103.0, `iroh-blobs` 0.105.0.

## Summary

- **The plan in ADR 0020 holds.** A Paprika actor written from scratch in Go followed, was followed by, published to, renamed itself on and withdrew from both Mastodon and GoToSocial. Gossip carried signed entries three hops in under a millisecond on loopback, dropped forged ones, and a 64 MiB package came over an Iroh ticket in 0.28 s.
- **The HTTP Signatures key must be RSA.** Neither server accepts an ed25519 actor key: Mastodon answers 401 (draft-cavage) or 500 (RFC 9421), and GoToSocial cannot even resolve the actor. RSA-2048 with draft-cavage works on both. The publisher's ed25519 key stays for the package signature (ADR 0020, section 1), so each library actor carries two keys.
- **Sign outgoing requests with draft-cavage; accept both on the way in.** Mastodon 4.5 already accepts RFC 9421 on incoming GETs and POSTs; GoToSocial 0.22 rejects it (401). Both still sign everything they send with draft-cavage.
- **Do not attach the package to the `Note`.** GoToSocial downloads every attachment of a status, the `.paprika-lib` included, and then drops it from the status; Mastodon keeps it as an "unknown" attachment behind its media proxy. The package goes only in the `LibraryVersion`.
- **Send `Create(LibraryVersion)` only to Paprika instances.** Mastodon accepts and ignores it (202); GoToSocial answers **500**. The receiving software is known from NodeInfo.
- **Keep every activity under 1 MiB** and the preview image well under 16 MB. Mastodon refuses bodies over 1 MiB (413) and does not download images over 16 MB; GoToSocial took 4 MiB bodies and a 34 MiB image.
- **Gossip has no memory.** A node that joins after a broadcast never sees it; it gets the entry only when someone announces again. Re-announcing (section 4 of the ADR) is required, not an optimization.
- **Open:** GoToSocial kept a status after our `Delete`, with the object answering 410, while Mastodon removed it. To be solved in PAP-A-170.

## What was built

| Piece | Where | Ships? |
| --- | --- | --- |
| `httpsig`: sign and verify draft-cavage (`rsa-sha256`, `hs2019`) and RFC 9421 (`rsa-v1_5-sha256`, `ed25519`), `Digest` and `Content-Digest` (RFC 9530), a small Structured Fields parser, PEM helpers | `server/internal/federation/httpsig` | Yes, as the base of PAP-A-169 and PAP-A-170. Unit tests, including the ed25519 vector of RFC 9421 (B.2.6). Not wired to any route yet. |
| Lab: Mastodon, Sidekiq, Postgres, Redis, GoToSocial and Caddy with a local CA, plus a Go test that plays a Paprika instance with three actors (`instance`, `brand` with RSA, `edlib` with ed25519) | `server/internal/federation/lab` (`lab.sh`, `compose.yaml`, `Caddyfile`, `*_test.go` behind the `fedlab` build tag) | No. Not built by CI or by `go test ./...`. |
| Explore probe: nodes on loopback with gossip and blobs, signed entries, tickets, timings | `crates/explore-spike` (its own `Cargo.lock`, outside the CI) | No. |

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

Each container trusts the lab's Caddy CA through `SSL_CERT_FILE`. Mastodon needs `ALLOWED_PRIVATE_ADDRESSES` and GoToSocial `GTS_HTTP_CLIENT_ALLOW_IPS` to talk to private addresses, and GoToSocial's rate limit is off so the test can poll.

## Results: ActivityPub

### Signatures

| Request | Mastodon 4.5.23 | GoToSocial 0.22.3 |
| --- | --- | --- |
| Our GET of their actor or outbox, unsigned | 200 | 401 (signed fetch is mandatory) |
| Our GET, draft-cavage, RSA | 200 | 200 |
| Our GET, RFC 9421, RSA | 200 | 401 |
| Our POST to their inbox, draft-cavage, RSA | 202, status created | 202, status created |
| Our POST, RFC 9421, RSA | 202, status created | 401 |
| Our POST, draft-cavage, ed25519 actor | 401 | actor cannot be resolved (500 on search) |
| Our POST, RFC 9421, ed25519 actor | 500 | same |
| What they send us | draft-cavage, `rsa-sha256`, `(request-target) host date digest content-type` | draft-cavage, same headers |
| Unsigned GETs they send us | media downloads | none |

`rsa-sha256` is RSASSA-PKCS1-v1_5 by definition, and it is the only RSA scheme Mastodon and GoToSocial verify, so `httpsig` cannot use PSS for it. Sonar flags that as S5542; the maintainer accepted it (2026-12-05) as an exception for that rule scoped to `httpsig.go`. Sonar's automatic analysis ignores `sonar.issue.ignore.multicriteria` in `.sonarcloud.properties`, so the exception lives in the SonarCloud project settings.

Every inbound POST verified with `httpsig` (draft-cavage, keys fetched from the sender's actor with a signed GET).

### Following and publishing

| Step | Mastodon | GoToSocial |
| --- | --- | --- |
| WebFinger + actor resolution of `@brand@paprika.test` | ok; fetched actor and outbox | ok; fetched actor (it asks WebFinger with `Accept: application/jrd+json` only, and answers 406 to an ActivityStreams `Accept`) |
| `Follow` reaches our inbox; our `Accept` makes it `following` | ok | ok |
| Delivery target | `endpoints.sharedInbox` | the user's `inbox` (its actors advertise no shared inbox) |
| `Create(Note)` with an image, a `Document` (`application/vnd.paprika.lib+zip`) and a `Link` | status with the image (local copy) and the package as `unknown`, served from its media proxy; the package was not downloaded | status with the image only; **the package was downloaded** and dropped |
| `Create(LibraryVersion)` | 202, ignored | **500** |
| `Update` of the actor (new name) | applied | applied |
| `Delete(Note)` with a `Tombstone`, object answering 410 | status removed | **status kept** (also with the object as a plain id) |
| Unfollow | `Undo(Follow)` received | `Undo(Follow)` received |

GoToSocial also asked for the actor's `featured` collection and logged an error because the actor has none; adding an empty `featured` avoids it.

### Sizes

| Payload | Mastodon | GoToSocial |
| --- | --- | --- |
| Activity body 65 KiB, 513 KiB, 1001 KiB | 202 | 202 |
| Activity body 1101 KiB, 4097 KiB | **413** | 202 |
| PNG preview 0.3 MiB, 4 MiB | downloaded | downloaded |
| PNG preview 16 MiB, 34 MiB | not downloaded (`unknown`) | downloaded |

The package itself is never fetched by these servers once it is out of the `Note`, so its size is only bounded by Paprika's own cap (ADR 0020, section 1).

## Results: Iroh gossip and tickets

Five nodes on loopback, relay off, a chain a ← b ← c ← d plus a late joiner.

| Check | Result |
| --- | --- |
| Usable payload with the default `max_message_size` (4096) | 4055 bytes; a larger broadcast fails at the sender with an error |
| Signed entry (ed25519 over the JSON entry) | 654 bytes; 780 with an Iroh ticket |
| `BlobTicket` with one direct IPv4 address | 126 characters |
| a → d, three hops | 0.5 ms |
| Forged entry (wrong publisher) and tampered entry | both dropped by the receiver's signature check |
| Entry of 3654 bytes | delivered; 4654 and 8654 bytes refused at the sender |
| Late joiner, before the author announces again | nothing |
| Late joiner, after the author announces again | received |
| Burst of 200 entries a → d | all 200 in 99 ms |
| Package of 1, 16 and 64 MiB over a ticket, a → d | 9 ms, 71 ms, 281 ms; content checked |

The 4 KB entry limit in the ADR fits Iroh's default with room to spare. `iroh-gossip` 0.103 and `iroh-blobs` 0.105 both build against `iroh` 1.5 with no change to `paprika-sync`.

Not measured here: NAT traversal and relays (everything ran on one machine), a swarm larger than five nodes, churn, and abuse beyond forged signatures.

## What changes in ADR 0020

Applied to the ADR in the same change, while it is still Proposed:

1. Each library actor has an **RSA-2048 key for HTTP Signatures**, separate from the publisher's ed25519 key that signs packages. Outgoing requests use draft-cavage; incoming requests are accepted in draft-cavage and RFC 9421.
2. The preview `Note` carries the thumbnail and a link, **never the package**. The package travels only in the `LibraryVersion`.
3. `Create(LibraryVersion)` goes only to inboxes whose NodeInfo says `paprika`; everyone else gets the `Note`.
4. Activities stay **under 1 MiB**, the inbox refuses more, and the preview image stays small (Paprika's own thumbnail, well under 16 MB).
5. Withdrawn objects answer **410 Gone**, and the actor has an empty `featured` collection.

## Next

- PAP-A-165: the maintainer accepts ADR 0020 or asks for changes; the bootstrap nodes question is still open.
- PAP-A-167 (the signed package) does not depend on anything here and can start.
- PAP-A-170 investigates the GoToSocial `Delete` before the inbox ships.
