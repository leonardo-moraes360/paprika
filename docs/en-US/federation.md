🇺🇸 English | [🇧🇷 Português](../pt-BR/federacao.md)

# Federation (F2P)

Paprika can publish component libraries to the fediverse over ActivityPub, so other Paprika instances can follow and install them, and people on Mastodon or GoToSocial can follow a library and see its new versions ([ADR 0020](adr/0020-community-federation.md)). It is **off by default** and stays off until a person reads what it exposes and turns it on.

This page covers the part that exists today (PAP-A-169): the listener, publishing a library outside, and how to expose it safely. Receiving follows and activities (the inbox), the interface and the MCP tools come with PAP-A-170, PAP-A-173 and PAP-A-175.

## What it exposes

- A **separate listener** that serves only federation routes:
  - `/.well-known/webfinger` and `/.well-known/nodeinfo`, plus `/nodeinfo/2.1`;
  - the instance actor `/fed/actor`;
  - one `Service` actor per library published outside, `/fed/libraries/<handle>`, with its outbox, one `LibraryVersion` and one preview `Note` per version, and the signed `.paprika-lib` packages.
- The canvas, `/api`, `/ws` and `/mcp` do not exist on it and stay on `127.0.0.1`.
- Anyone on the internet can read what you publish outside: the library's name, description, version notes and packages. Publishing is per library, and a library that came from outside is never published again from here.
- Each library actor has its own RSA-2048 key (Mastodon and GoToSocial do not accept ed25519 actor keys). The keys are kept in the database, so they are encrypted at rest with login. The packages are signed with your publisher key (`<db>.publisher-key`, see the [server README](../../server/README.md#library-packages)).
- Withdrawing a library makes its URLs answer `410 Gone`. Copies that already left are not deleted anywhere, and there is no central takedown.
- Until PAP-A-170, `POST` to an inbox answers `501`: following from Mastodon is not accepted yet. Reading works: a Paprika instance can read the outbox, and Mastodon can look up the actor.

## Turning it on

1. **Accept the risks:** `paprika federation consent` shows the text and asks you to type `entendo os riscos`.
   - The database records who accepted, when, and which version of the text.
   - A later version of Paprika that exposes something new raises that version, and the listener stays off until you accept again.
   - `PAPRIKA_FEDERATION=off` locks it off for an instance.
2. **Publish a library outside:** `paprika federation publish <library id> --handle brand --license CC-BY-4.0 --author "Your name"`.
   - The library must be local and published (`publish_library`).
   - The handle is 1 to 30 lower-case letters, digits or `_`, and becomes `@brand@your.domain`.
3. **Start the listener:** `PAPRIKA_FEDERATION_URL=https://fed.example.org paprika serve --federation-listen 127.0.0.1:4778`, or `PAPRIKA_FEDERATION_LISTEN`.
   - `serve` refuses to start it without the public URL, with an older consent, without consent, or on an address outside the loopback.
   - In Docker the container's own bind is internal (`PAPRIKA_BIND_INTERNAL=1`), and the port is reached only through the proxy below.
4. **Put TLS in front** (see below). The public URL must be `https://`, except `localhost` and `*.test` for tests.

Other commands:
- `paprika federation status` shows whether it is on, the consent, and the libraries published outside.
- `paprika federation withdraw <library id>` withdraws one library.
- `paprika federation off` turns federation off. The listener stops answering at once (`503`) and does not start again until a new consent.

## Exposing it

The listener speaks plain HTTP on the loopback. Put a reverse proxy with TLS or a tunnel in front of it, and point only the federation routes at it. Never point it at port 4777.

- **Docker Compose:** the optional `federation-proxy` service (Caddy, with an automatic Let's Encrypt certificate) runs only with the `federation` profile:

  ```bash
  PAPRIKA_FEDERATION_DOMAIN=fed.example.org \
  PAPRIKA_FEDERATION_URL=https://fed.example.org \
  PAPRIKA_FEDERATION_LISTEN=0.0.0.0:4778 \
  docker compose --profile federation up -d
  docker compose exec paprika /app/paprika federation consent
  ```

  The domain must point at the host, with ports 80 and 443 open. Port 4778 is never published on the host.
- **Your own proxy:** forward `https://fed.example.org/*` to `http://127.0.0.1:4778`. Keep the `Host` header, so WebFinger answers for `acct:<handle>@fed.example.org`.
- **A tunnel** (Cloudflare Tunnel, Tailscale Funnel and the like) works the same way: the public URL is the tunnel's.

The listener enforces its own limits:
- about 30 requests a second per client address (behind a proxy this becomes a limit for the whole listener);
- 1 MiB bodies, 16 KiB headers, and short timeouts;
- `nosniff` and `default-src 'none'` on every answer.

Answers are cacheable for 5 minutes, packages for an hour.
