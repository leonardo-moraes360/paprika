🇺🇸 English | [🇧🇷 Português](../pt-BR/federacao.md)

# Federation (F2P)

Paprika can publish component libraries to the fediverse over ActivityPub, so other Paprika instances can follow and install them, and people on Mastodon or GoToSocial can follow a library and see its new versions ([ADR 0020](adr/0020-community-federation.md)). It is **off by default** and stays off until a person reads what it exposes and turns it on.

This page covers the listener and publishing a library outside (PAP-A-169), following and being followed (PAP-A-170), the interface (PAP-A-173) and how to expose it safely. Agents use the MCP tools of PAP-A-175 ([MCP](mcp.md)).

## What it exposes

- A **separate listener** that serves only federation routes:
  - `/.well-known/webfinger` and `/.well-known/nodeinfo`, plus `/nodeinfo/2.1`;
  - the instance actor `/fed/actor`;
  - one `Service` actor per library published outside, `/fed/libraries/<handle>`, with its outbox, one `LibraryVersion` and one preview `Note` per version, and the signed `.paprika-lib` packages.
- The canvas, `/api`, `/ws` and `/mcp` do not exist on it and stay on `127.0.0.1`.
- Anyone on the internet can read what you publish outside: the library's name, description, version notes and packages. Publishing is per library, and a library that came from outside is never published again from here.
- Each library actor has its own RSA-2048 key (Mastodon and GoToSocial do not accept ed25519 actor keys). The keys are kept in the database, so they are encrypted at rest with login. The packages are signed with your publisher key (in the keystore with login, otherwise `<db>.publisher-key`; every backup carries it; see the [server README](../../server/README.md#library-packages)).
- Withdrawing a library makes its URLs answer `410 Gone`. Copies that already left are not deleted anywhere, and there is no central takedown.
- The **inboxes** take activities from any server, each one checked by its HTTP signature against the sender's key (fetched once and cached). People on Mastodon or GoToSocial follow a library and see each new version as a post; another Paprika gets the `LibraryVersion` and installs the package. Block a domain or an actor with `paprika federation block`.
- **Following** a library on another server makes this instance fetch documents and packages from that server, which sees your address. Only `https` URLs on public addresses are fetched, so a remote document cannot point Paprika at your local network.

## Turning it on

1. **Accept the risks:** in the app, click **Federations (F2P)** in the overview sidebar (or Settings > Community with login), read the risks, tick **I understand the risks** and turn it on. From the command line, `paprika federation consent` shows the text and asks you to type `entendo os riscos`.
   - Only a person turns it on: a request with an `Authorization` header (an agent or a script with the access token) is refused, with login on only a signed-in browser session counts, and in team mode only an admin.
   - The database records who accepted, when, and which version of the text.
   - A later version of Paprika that exposes something new raises that version, and the listener stays off until you accept again.
   - `PAPRIKA_FEDERATION=off` locks it off for an instance.
2. **Publish a library outside:** `paprika federation publish <library id> --handle brand --license CC-BY-4.0 --author "Your name"`.
   - The library must be local and published (`publish_library`).
   - The handle is 1 to 30 lower-case letters, digits or `_`, and becomes `@brand@your.domain`.
3. **Start the listener:** `PAPRIKA_FEDERATION_URL=https://fed.example.org paprika serve --federation-listen 127.0.0.1:4778`, or `PAPRIKA_FEDERATION_LISTEN`.
   - `serve` refuses to start it without the public URL or on an address outside the loopback. Without a current consent it starts but answers nothing (`503`), so turning federation on in the app takes effect without a restart.
   - In Docker the container's own bind is internal (`PAPRIKA_BIND_INTERNAL=1`), and the port is reached only through the proxy below.
4. **Put TLS in front** (see below). The public URL must be `https://`, except `localhost` and `*.test` for tests.

In the app, the **Federations** page (overview sidebar, once on) shows the listener, the delivery queue and three tabs: **Following** (follow by handle, check now, unfollow), **Published** (publish one of your libraries outside with a handle and a license, withdraw it) and **Blocks** (domains and actors). In the editor, **Import › Origin** follows a library by handle too, or leads to the risks while federation is off. **Turn off** is on the page and in Settings > Community. The HTTP routes behind it are `GET /api/community`, `POST /api/community/{explore|federation}/consent` (`{version, understood: true}`) and `/off`, and `POST /api/federation/{follow|unfollow|poll|publish|withdraw|block|unblock}`.

Other commands:
- `paprika federation status` shows whether it is on, the consent, the libraries published outside, the libraries followed, the blocks and how many deliveries wait.
- `paprika federation withdraw <library id>` withdraws one library.
- `paprika federation off` turns federation off. The listener stops answering at once (`503`) until a new consent.

## Being followed

With the listener on, a library published outside can be followed like any account: search for `@brand@fed.example.org` on Mastodon or GoToSocial and follow it. Paprika accepts at once (the library actor does not ask for approval).

- Every new version you publish (`publish_library`) reaches the followers within seconds: a `Create` with the `LibraryVersion` for another Paprika, with the preview `Note` for everyone else.
- A new name or description goes out as an `Update`. Withdrawing the library sends a `Delete`; Mastodon and GoToSocial then drop the account and its posts.
- Deliveries wait in a queue in the database and are tried again with a growing wait (30 seconds, doubling up to 12 hours) for about two days. A server that answers 4xx (other than 408 and 429) is not tried again.
- `GET /fed/libraries/<handle>/followers` shows how many follow, never who.

## Following a library

`paprika federation follow @brand@fed.example.org` finds the library's actor, brings its newest version at once (read-only, checked by its signature as any [package](../../server/README.md#library-packages)) and keeps it up to date:

- **With a public address** (`serve --federation-listen` and `PAPRIKA_FEDERATION_URL`), `serve` sends a `Follow` signed by the instance actor and new versions arrive through the inbox. The outbox is also read once a day, in case a delivery was lost.
- **Without one**, nothing is sent: while `serve` runs it reads the library's outbox every 30 minutes. `paprika federation poll` reads them all now.

`paprika federation unfollow @brand@fed.example.org` stops following (an `Undo` goes out when there is a public address). The library stays here, read-only, with its source. When the author withdraws a library, `status` shows it as withdrawn and the copy stays.

A version is only installed when it is signed by the key the library already follows, or by one it handed over to ([trust](adr/0020-community-federation.md)); anything else is refused and shows as `lastError` in `status`.

An agent follows over MCP with `follow_library {actor}`, which needs the same consent: with federation off it answers how a person turns it on. What it returns carries `untrusted: true` ([MCP](mcp.md)).

## Blocking

`paprika federation block domain spam.example` refuses every activity from that domain and its subdomains, drops its accounts from your followers and stops following its libraries. `paprika federation block actor https://spam.example/users/x` does the same for one actor. `unblock` undoes either. Blocks are checked before any key is fetched.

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

`PAPRIKA_FEDERATION_ALLOW_PRIVATE` (a comma separated list of CIDR ranges, for example `172.16.0.0/12`) lets the instance fetch from those private ranges. It exists for a local lab ([`server/internal/federation/lab`](../../server/internal/federation/lab)); leave it unset otherwise.
