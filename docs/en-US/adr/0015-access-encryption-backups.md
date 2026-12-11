🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0015-acesso-criptografia-backups.md)

# ADR 0015: Access control, encryption at rest and encrypted backups

- **Status:** Accepted (maintainer's decisions, 2026-12-02); implemented through [ADR 0021](0021-account-keys-backups.md) (PAP-A-178..189), which revised the plan
- **Date:** 2026-12-02
- **Followed by:** [ADR 0021](0021-account-keys-backups.md) (2026-12-04): backup restore, desktop keychain, agent token scopes and the backlog items (section AK).
- **Code today:** `server/internal/server/http.go` (`AllowedRequest`, `/mcp`), `server/internal/server/mcp_token.go`, `server/cmd/paprika/serve.go`, `server/internal/team/team.go` (`/api/team/*`), `crates/sync/src/keys.rs`, `compose*.yaml`

## Context

Paprika was designed as a 100% local tool with no authentication ([SECURITY.md](../../../SECURITY.md)). Team
sync (ADR 0004) and the Docker images changed who can reach an instance. The maintainer asked how feasible
these are:

- login with user and password;
- asymmetric keys derived from the password;
- a second factor to recover the password;
- an encrypted local database;
- encrypted backups to object storage or another target.

### What the code does today (main `5c2ec6c`)

| Surface | Protection |
| --- | --- |
| `/api/*`, `/ws`, static app | `Host` and `Origin` must be `localhost`/`127.0.0.1`/`[::1]` or the bind host, on the server's port. **No credential.** |
| `/mcp` (HTTP) | Same check, plus `Authorization: Bearer` **only if** `PAPRIKA_MCP_TOKEN` is set. Empty by default. |
| `/api/team/*` (team mode) | Only the Host/Origin check. Creating invites, removing members, rotating the key and leaving the team are plain HTTP calls. |
| `paprika mcp` (stdio) | Opens the SQLite file directly, as the OS user. |
| SQLite (`modernc.org/sqlite` 1.63, pure Go, `CGO_ENABLED=0`) | File permissions only. Plain text. |
| `<db>.team/` (sidecar) | `key` (ed25519, Iroh identity and member key) with mode `0600`; team file, invites and the Loro operation log in plain text. |
| Iroh between peers | Strong: QUIC end to end, allowlist of member keys, signed envelopes, expiring single-use invites. |

Finding: `PAPRIKA_MCP_TOKEN` gives a false sense of safety. With `--host 0.0.0.0` (the Docker `CMD`) and the port
published beyond loopback, setting the token protects `/mcp` but anyone on the network can still read and edit
everything through `/api/ops` and `/ws`, and in team mode issue an invite to themselves through
`/api/team/invites`. Compose publishes on `127.0.0.1` by default, so the default setup is not exposed.

## Threat model

| Where the attacker is | What they get today | What helps |
| --- | --- | --- |
| A web page in the user's browser | Blocked by Host/Origin (DNS rebinding, CSRF). | Already covered. |
| Another OS user, or a container on the same host, reaching `127.0.0.1:4777` | Full read/write, team administration. | A credential on every HTTP surface. |
| A process running as the same OS user (malware, a rogue agent) | Everything: it can read the DB file, the Iroh key, and the memory of the running server. | Nothing in Paprika stops this. Encryption at rest only helps while the instance is locked or stopped. Out of scope, as today. |
| The LAN, when the port is exposed (`--host`, Docker without `127.0.0.1:`) | Full read/write, team administration, even with `PAPRIKA_MCP_TOKEN`. | Login or token on every surface, TLS (or a reverse proxy) if the network is untrusted. |
| A peer over Iroh | Only what the team protocol allows; a non-member is closed before sync. | Already covered by ADR 0004. |
| Someone with the disk, a lost laptop, a copied Docker volume | The whole database, the Iroh key (can impersonate the member) and the oplog. | Encryption at rest (OS disk encryption, or Paprika's own). |
| The storage provider of a backup | Whatever the backup contains. | Client-side encryption before upload. |
| An agent over MCP | Full edit rights by design. | Per-agent tokens: revocable, attributable, later scoped (read-only). |

## Feasibility, item by item

### 1. Login with user and password: feasible, medium effort

Each person runs their own instance, so this is an **owner account per instance**, not a multi-user server.

- Password stored as an Argon2id hash (`golang.org/x/crypto/argon2`, pure Go). Session in an `HttpOnly`,
  `SameSite=Strict` cookie, checked on `/api/*`, `/ws` and the app; login and logout routes; rate limit on
  failed attempts.
- **Agents cannot type a password.** MCP needs **per-agent access tokens**, created in the app (name, expiry,
  later read-only scope), shown once, stored hashed. The token also becomes the agent's identity in history and
  in team signatures (today it comes from `User-Agent`). `PAPRIKA_MCP_TOKEN` becomes one such token, for
  compatibility.
- `paprika mcp` over stdio is the OS user, who can already read the file: it stays without login while the DB is
  in plain text. With encryption at rest it needs the key (see item 4).
- The UI (login screen, first-run setup, token list) must be drawn first in Paprika (design-first rule).
- Effort: about 4 to 6 days, including the E2E suites, which today assume no login.

### 2. Asymmetric keys derived from the password: feasible, but **not directly**

Deriving the ed25519 key straight from the password (`Argon2id(password, salt)` → seed) has three problems:

1. Changing the password changes the key, which is the Iroh endpoint id and the member key: every password
   change would be a key rotation in the team file.
2. The key is only as strong as the password, and the salt plus the public key allow offline guessing by anyone
   who sees a signed envelope.
3. Forgetting the password loses the team identity with no way back.

The usual and recommended design is **key wrapping**:

- Random keys: the data key (DEK, 256 bits) and the existing random Iroh key.
- A **keystore** file holds them encrypted (XChaCha20-Poly1305) under a key-encryption key (KEK) derived from
  the password with Argon2id, and a second copy under a **recovery key** shown once at setup.
- Changing the password rewraps the keystore; the team identity and the data do not change.
- Agent keys stay derived from the member key, as in ADR 0004.

So "keys derived from the password" holds in the sense that the password unlocks them, without tying the identity
to the password. Effort: 2 to 3 days on top of item 1, plus the sidecar change to receive the key over stdin
instead of reading `key` from disk.

### 3. Second factor to recover the password: the concept needs to change

There is no server to send a code or to hold a copy of the key. Two different things are being mixed:

- **2FA at login** (TOTP, or a passkey) protects **online access** to an exposed instance. Feasible: TOTP is about
  2 days, pure Go. Passkeys need a secure context: they work on `localhost`, not on `http://<LAN IP>` without TLS.
- **Recovering access to encrypted data** cannot come from a second factor: a TOTP secret stored next to the data
  adds no cryptographic strength. It can only come from **another key** that also wraps the DEK: the recovery
  key (24 words or a printable code), kept offline by the user.

A later option is team-assisted recovery (split the recovery key among members with Shamir's secret sharing).
It adds complexity for little gain at today's team size; not proposed now.

**Material risk:** with encryption at rest, losing both the password and the recovery key means losing the local
data. Mitigations: recovery key mandatory at setup (confirm it before continuing), encrypted backups (item 5), and in
team mode the other peers still hold the shared workspaces.

### 4. Encrypting the local database: feasible, three real options

| Option | How | Pros | Cons |
| --- | --- | --- | --- |
| **A. OS or volume encryption** (LUKS, FileVault, BitLocker, encrypted Docker volume) | Documented, not coded. | Zero code, covers DB, team dir and temp files, no performance cost. | Depends on the user; does not protect a copied volume on a machine without it. |
| **B. Encrypting VFS with `ncruces/go-sqlite3`** (`vfs/adiantum` or `vfs/xts`) | Swap the driver: SQLite compiled to WASM and run by wazero, still **without CGO**; the VFS encrypts every page. | Whole file encrypted, including indexes and the WAL; keeps `CGO_ENABLED=0` and the `FROM scratch` image; key passed on open. | Driver swap: goose, all SQL and the perf budgets must be revalidated (WASM SQLite is slower than modernc in some workloads); the file format is not SQLCipher's (tools like `sqlite3` cannot open it). |
| **C. SQLCipher or SQLite3 Multiple Ciphers via CGO** | `mattn/go-sqlite3` with a SQLCipher build, or a fork. | Standard, widely audited format. | Gives up `CGO_ENABLED=0` (ADR 0001 and ADR 0004 rely on it), cross compilation and the static image get harder. |
| D. Application-level encryption of JSON columns | Encrypt values before `INSERT`. | Keeps modernc. | Leaks structure (ids, sizes, table shapes), breaks any query over content, touches every write path in `store.go`. Not recommended. |

`modernc.org/sqlite` has no built-in encryption; the forks that add it are third-party and little used.

Whatever the option, the **team directory** must be encrypted too: the Iroh key moves into the keystore, and the
sidecar must encrypt its oplog and Loro state with the DEK (Rust side, `chacha20poly1305`), or the protection is
partial.

Operational consequence: an encrypted instance cannot start unattended (`restart: unless-stopped`) without the
key. Proposed behaviour: the server starts **locked**, serves only the unlock screen, and agents get
`423 Locked` until the owner unlocks. A `--key-file` or OS keyring would allow unattended starts at the cost of
storing the key next to the data.

Effort: option A about 1 day (docs); option B about 6 to 10 days (driver swap, keystore, sidecar, migration of an
existing plain database with `VACUUM INTO` into the encrypted one, perf).

### 5. Encrypted backups: feasible and the best value for effort

- **Snapshot:** `VACUUM INTO` (already used by the migrations, ADR 0014) gives a consistent copy without
  stopping the server; the team directory goes in the same archive.
- **Encryption:** [age](https://age-encryption.org) (`filippo.io/age`, pure Go) to an **X25519 public key**.
  This is where asymmetric keys fit best: the server only needs the public key to back up, so scheduled backups
  run without the password; the private key is needed only to restore and can live offline or be wrapped by the
  recovery key.
- **Targets:** a local folder (another disk, a synced folder) and S3-compatible storage (AWS S3, Cloudflare R2,
  Backblaze B2, MinIO) with `minio-go` or `aws-sdk-go-v2`. Other targets (WebDAV, SFTP, Google Drive) later, or
  through `rclone` as an external command. A database as a target is not recommended: a backup is a file.
- **Operations:** `paprika backup` and `paprika restore`, an optional schedule in `serve`, retention (keep N
  daily and M weekly), a "last backup" indicator in the app, a restore test in CI.
- Credentials for the target (S3 keys) are secrets: environment variables or the keystore, never the database
  in plain text.
- Effort: about 3 to 5 days for folder + S3 + age + schedule + restore.

Backups do not depend on login or on encryption at rest, and they reduce the risk those two add (a lost password).

### 6. Close the gap of the current token: small, urgent if anyone exposes the port

- One access check for every HTTP surface (`/api/*`, `/ws`, `/mcp`, `/api/team/*`), not only `/mcp`.
- `serve` refuses a non-loopback `--host` (and `--team`) without a credential, unless an explicit
  `--insecure-no-auth` is given. In Docker, the container binds `0.0.0.0` but is published on `127.0.0.1`, so the
  rule needs to know about it (an env var set in the image, or accepting it when the token is present).
- Effort: 1 to 2 days, mostly tests (the browser needs the credential too: a cookie set on the first access to the
  local address, the same claim as the onboarding below, until item 1 exists).

## Maintainer decisions (2026-12-02)

- **Order:** close the gap → backups → login → encryption.
- **Keys stay separate from the password**, each in its own place: random keys in a keystore that the password
  (and the recovery codes) only unlock. The identity key is never derived from the password.
- **2FA (TOTP) is opt-in**, never required.
- **Encryption at rest: migrate to `ncruces/go-sqlite3`** with an encrypting VFS (option B). Options A, C and D are
  not adopted (A stays as extra advice in the docs).
- **Backups stay encrypted** (age, client side).
- **A user profile** becomes a concept of its own, with a **settings/admin panel**.
- **Onboarding** covers both the first setup and people coming from the old images (no login, plain database).
- **Recovery: 6 recovery codes** shown once; storing them is the user's responsibility.

## Design that follows

### Profile and settings panel

- One **owner profile per instance** (maintainer's choice, 2026-12-02): display name (today `--team-name`),
  avatar, password, optional TOTP, recovery codes, agent tokens, and the public member key (Iroh) shown read-only.
- The profile lives in the encrypted database; the **keystore** is a separate file next to it (`<db>.keys`,
  mode `0600`), because it has to be read before the database can be opened.
- Settings panel sections: **Profile**, **Security** (change password, enable/disable 2FA, regenerate recovery
  codes, active sessions), **Agents** (create, name, expire and revoke MCP tokens; show the MCP config to paste),
  **Backups** (target, schedule, retention, backup public key, last result, restore instructions), **Team** (what
  exists today). Drawn first in Paprika (design-first).

### Keystore and recovery codes

- Random keys: the database key (DEK) used by the encrypting VFS, the key that encrypts the sidecar's state, and the
  Iroh member key.
- The keystore holds them encrypted (XChaCha20-Poly1305) in **slots**: one slot wrapped by
  `Argon2id(password)`, and **one slot per recovery code**. Changing the password rewrites one slot; nothing else
  changes.
- **6 codes**, each with at least 100 bits of entropy (for example 20 base32 characters, `XXXXX-XXXXX-XXXXX-XXXXX`),
  so each one can independently unlock the data. Shown once at setup, with copy, download (`.txt`) and print, and the
  setup only continues after the user types one back.
- A code is **single-use**: unlocking with it requires choosing a new password, and its slot is removed. The panel
  shows how many remain and can regenerate all 6 (asks for the password; the old ones stop working).
- Losing the password **and** all codes means losing the local data. The onboarding says so in plain words; the
  mitigations are the encrypted backups and, in a team, the copies held by the other peers.

### Login, sessions and agents

- Login is always on, also on `localhost`: with an encrypted database the password is what opens it.
- The server starts **locked**: only the unlock screen answers, the API returns `423 Locked`, and MCP returns an
  error that tells the agent the instance is locked. After unlock, the browser gets an `HttpOnly`, `SameSite=Strict`
  session cookie.
- **Unattended start** (maintainer's choice, 2026-12-02): always locked by default. `--key-file <path>` is accepted
  only when the keystore and the encrypted database **already exist** (it unlocks an instance that was set up; it
  never creates one, so the first setup always goes through the onboarding). The file holds the unwrapped database
  key, must be mode `0600` (the server refuses it otherwise), and the docs say it trades protection at rest for
  restarts without a person. No OS keyring in the first version.
- Agents use **per-agent tokens** created in the panel (stored hashed, shown once). `PAPRIKA_MCP_TOKEN` is imported
  as the first token during migration.
- `paprika mcp` (stdio) becomes a client of the running server, authenticated with a token, instead of opening the
  database file itself.

### Onboarding

- **First setup** (empty instance): create profile and password → show the 6 codes and confirm one → optional 2FA →
  optional backup target → create the first agent token and show the MCP config.
- **Coming from an old image** (plain database, no keystore): the server starts in *setup required* mode. Same
  steps, plus: an automatic plain backup with `VACUUM INTO` before anything changes, the copy of the plain database
  into the encrypted one (`VACUUM INTO` through the encrypting VFS), the Iroh key moved into the keystore and the
  sidecar state re-encrypted, `PAPRIKA_MCP_TOKEN` imported. The plain copy is kept until the user confirms the new
  one opens, then deleted (the docs warn that deleting a file on an SSD does not guarantee it is gone).
- **Who may run the setup (maintainer's choice, 2026-12-02): the first access to the local address.** Non-technical
  users do not read logs, so nothing is printed there. While the instance has no profile, the first browser that opens
  `http://localhost:4777` gets a **one-time onboarding link** (a random setup token in an `HttpOnly` cookie) and the
  setup is bound to that browser: a second visitor sees "setup already in progress". The link expires (proposed: 30
  minutes without finishing); after that the instance refuses any new setup until the server is restarted (take the
  container down and up again), which issues a new first-access window.
- Why this is acceptable: the default Compose publishes only on the host's `127.0.0.1`, so the first visitor is
  someone on that machine. The risk is an instance exposed to the network (`--host`, a port published beyond
  loopback) before it is set up: someone else on the network could claim it first. Mitigations: the server logs
  and shows on the onboarding screen that a setup was claimed and from which address, `serve` refuses an exposed
  bind before the first setup (rule from step 1), and a claimed but unfinished setup leaves the data untouched
  (migration starts only at the last step).
- The maintainer accepted this risk on 2026-12-02 as the user's responsibility: the docs state it, and the
  mitigations above stay as safeguards, not as guarantees.

## Revised plan

Each step a separate PR; UI steps drawn first in Paprika.

1. **Close the gap** (item 6): one credential across every HTTP surface; refuse an exposed bind without it.
2. **Encrypted backups** (item 5): `paprika backup`/`restore`, `VACUUM INTO` + team dir, age to a public key, folder
   and S3-compatible targets, schedule and retention (CLI first; the panel section comes with step 4).
3. **Driver swap to `ncruces/go-sqlite3`, still unencrypted**: goose, every query and `pnpm test:perf` revalidated on
   their own, so a performance or compatibility problem shows up before encryption is mixed in.
4. **Profile, keystore, login, agent tokens, settings panel and first-setup onboarding.**
5. **Encryption on** (encrypting VFS + sidecar state) and the **migration onboarding** for old images.
6. **Opt-in TOTP.**

Not adopted: deriving the identity key from the password; "2FA to recover the password" in the literal sense;
application-level column encryption; CGO SQLCipher; a database as a backup target.

## Backup targets

Folder and S3-compatible storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO) are enough for the first version
(maintainer's choice, 2026-12-02). Other targets later.

## Consequences

- Steps 1 to 4 are reversible; step 5 changes the file format, so step 2 must ship first.
- The E2E and API suites gain a login and unlock fixture; agents' setup docs (`docs/*/mcp.md`,
  `connect-agent.md`) gain a "create a token" step.
- SECURITY.md changes its threat model: "no authentication" becomes "login always on, data encrypted at rest".
