🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0015-acesso-criptografia-backups.md)

# ADR 0015: Access control, encryption at rest and encrypted backups

- Status: Accepted (maintainer's decisions, 2026-12-02); implemented through [ADR 0021](0021-account-keys-backups.md) (PAP-A-178..189), which revised the plan
- Date: 2026-12-02
- Followed by: [ADR 0021](0021-account-keys-backups.md) (2026-12-04), covering backup restore, desktop keychain, agent token scopes, and the backlog items (section AK)
- Code today: `server/internal/server/http.go` (`AllowedRequest`, `/mcp`), `server/internal/server/mcp_token.go`, `server/cmd/paprika/serve.go`, `server/internal/team/team.go` (`/api/team/*`), `crates/sync/src/keys.rs`, `compose*.yaml`

## Context

Paprika was built as a 100% local tool with no authentication ([SECURITY.md](../../../SECURITY.md)). Team sync (ADR 0004) and the Docker images changed who can reach an instance, so the maintainer asked how feasible five additions are:

- login with a user and password;
- asymmetric keys derived from the password;
- a second factor to recover the password;
- an encrypted local database;
- encrypted backups to object storage or another target.

### Current behavior (main `5c2ec6c`)

| Surface | Protection |
| --- | --- |
| `/api/*`, `/ws`, static app | `Host` and `Origin` must be `localhost`, `127.0.0.1`, `[::1]`, or the bind host on the server's port. No credential. |
| `/mcp` (HTTP) | Same Host/Origin check, plus `Authorization: Bearer` only when `PAPRIKA_MCP_TOKEN` is set (empty by default). |
| `/api/team/*` (team mode) | Host/Origin check only. Creating invites, removing members, rotating keys, and leaving the team are plain HTTP calls. |
| `paprika mcp` (stdio) | Opens the SQLite file directly as the OS user. |
| SQLite (`modernc.org/sqlite` 1.63, pure Go, `CGO_ENABLED=0`) | File permissions only; stored in plain text. |
| `<db>.team/` (sidecar) | `key` (ed25519, Iroh identity and member key) has mode `0600`; the team file, invites, and Loro operation log are in plain text. |
| Iroh between peers | QUIC end to end, member-key allowlist, signed envelopes, and expiring single-use invites. |

`PAPRIKA_MCP_TOKEN` creates a false sense of safety. When `--host 0.0.0.0` (the Docker `CMD`) is combined with a port published beyond loopback, setting the token protects `/mcp`, while anyone on the network can still read and edit everything through `/api/ops` and `/ws`. In team mode, they can also issue an invite to themselves through `/api/team/invites`. Docker Compose publishes on `127.0.0.1` by default, so the default setup is not exposed.

## Threat model

| Attacker location | Current exposure | Mitigation |
| --- | --- | --- |
| A web page in the user's browser | Blocked by Host/Origin checks (DNS rebinding, CSRF). | Already covered. |
| Another OS user or container on the same host reaching `127.0.0.1:4777` | Full read/write access and team administration. | Require a credential on every HTTP surface. |
| A process running as the same OS user (malware, rogue agent) | Full access to the database file, Iroh key, and server memory. | Out of scope, as today. Encryption at rest only helps while the instance is locked or stopped. |
| The LAN, when the port is exposed (`--host`, Docker without `127.0.0.1:`) | Full read/write access and team administration, even with `PAPRIKA_MCP_TOKEN`. | Require login or a token on every surface, plus TLS (or a reverse proxy) on untrusted networks. |
| A peer over Iroh | Restricted to the team protocol; non-members are dropped before sync. | Already covered by ADR 0004. |
| Someone with the disk, a lost laptop, or a copied Docker volume | Full database, Iroh key (allowing member impersonation), and oplog. | Encryption at rest (OS disk encryption or Paprika's own). |
| A backup storage provider | Full backup contents. | Client-side encryption before upload. |
| An agent over MCP | Full edit rights by design. | Per-agent tokens: revocable, attributable, and later scoped (read-only). |

## Feasibility by item

### 1. Login with user and password (feasible, medium effort)

Each person runs their own instance, so Paprika uses a single owner account per instance instead of multi-user authentication.

- Passwords are stored as Argon2id hashes (`golang.org/x/crypto/argon2`, pure Go). Sessions live in an `HttpOnly`, `SameSite=Strict` cookie checked on `/api/*`, `/ws`, and the app, backed by login/logout routes and rate limiting on failed attempts.
- Agents cannot type a password. MCP needs per-agent access tokens created in the app (with a name, expiry, and later a read-only scope), shown once and stored hashed. The token also identifies the agent in history and team signatures (replacing `User-Agent`). `PAPRIKA_MCP_TOKEN` stays supported as one of these tokens.
- `paprika mcp` over stdio runs as the OS user, who can already read the file. It stays without login while the database is plain text, and needs the key once encryption at rest is enabled (see item 4).
- The UI (login screen, first-run setup, token list) must be drawn first in Paprika under the design-first rule.

Estimated effort is 4 to 6 days, including updates to the E2E suites, which currently assume no login.

### 2. Asymmetric keys derived from the password (feasible via key wrapping)

Deriving the ed25519 key straight from the password using `Argon2id(password, salt)` as the seed has three drawbacks:

1. Changing the password changes the key, which is both the Iroh endpoint ID and the member key. Every password change would force a key rotation in the team file.
2. Key strength is capped by password strength. Anyone who sees a signed envelope gets the salt and public key and can attempt offline password guessing.
3. Forgetting the password permanently destroys the team identity.

Key wrapping solves all three problems:

- Keep random keys: a 256-bit data encryption key (DEK) and the existing random Iroh key.
- Store them encrypted (XChaCha20-Poly1305) in a keystore file under a key-encryption key (KEK) derived from the password with Argon2id, alongside a second copy wrapped by a recovery key shown once at setup.
- Changing the password rewraps the keystore while leaving the team identity and data untouched.
- Agent keys remain derived from the member key, as defined in ADR 0004.

Under this design, the password unlocks the keys without binding the user's identity to the password. Estimated effort is 2 to 3 days on top of item 1, plus updating the sidecar to receive the key over stdin instead of reading `key` from disk.

### 3. Second factor to recover the password (concept needs revision)

Because there is no central server to send a code or hold a copy of the key, this requirement conflates two separate mechanisms:

- 2FA at login (TOTP or passkey) protects online access to an exposed instance. TOTP takes about 2 days in pure Go. Passkeys require a secure context, so they work on `localhost` but not on `http://<LAN IP>` without TLS.
- Recovering encrypted data requires a second key that also wraps the DEK, because a TOTP secret stored next to the data adds no cryptographic strength. That second key is a recovery key (24 words or a printable code) kept offline by the user.

Team-assisted recovery (splitting the recovery key across members with Shamir's secret sharing) is a possible future option, though it adds complexity for little gain at current team sizes and is not proposed now.

With encryption at rest, losing both the password and the recovery key permanently loses local data. To reduce that risk, setup requires confirming the recovery key before continuing, backups stay encrypted (item 5), and other peers retain shared workspaces in team mode.

### 4. Encrypting the local database (feasible, three viable options)

| Option | Approach | Pros | Cons |
| --- | --- | --- | --- |
| A. OS or volume encryption (LUKS, FileVault, BitLocker, encrypted Docker volume) | Documented, no code changes. | Zero code, covers the DB, team directory, and temp files, with no performance penalty. | Depends on the user; does not protect a volume copied to an unencrypted machine. |
| B. Encrypting VFS with `ncruces/go-sqlite3` (`vfs/adiantum` or `vfs/xts`) | Swap the driver to SQLite compiled to WASM and run by wazero (still without CGO); the VFS encrypts every page. | Encrypts the entire file, including indexes and WAL; keeps `CGO_ENABLED=0` and the `FROM scratch` image; key passed on open. | Requires revalidating goose, all SQL, and performance budgets (WASM SQLite is slower than modernc on some workloads); file format differs from SQLCipher (`sqlite3` cannot open it). |
| C. SQLCipher or SQLite3 Multiple Ciphers via CGO | `mattn/go-sqlite3` with a SQLCipher build or fork. | Standard, widely audited format. | Gives up `CGO_ENABLED=0` (which ADR 0001 and ADR 0004 rely on) and complicates cross-compilation and the static image. |
| D. Application-level encryption of JSON columns | Encrypt values before `INSERT`. | Keeps modernc. | Leaks structure (IDs, sizes, table shapes), breaks content queries, and touches every write path in `store.go`. Not recommended. |

`modernc.org/sqlite` has no built-in encryption, and third-party forks that add it have limited adoption.

#### Team directory and unattended starts

Regardless of the database option, the team directory must be encrypted too. The Iroh key moves into the keystore, and the Rust sidecar encrypts its oplog and Loro state with the DEK (`chacha20poly1305`), otherwise protection remains partial.

An encrypted instance cannot start unattended (`restart: unless-stopped`) without the key. Under the proposed behavior, the server starts locked, serves only the unlock screen, and returns `423 Locked` to agents until the owner unlocks it. A `--key-file` flag or OS keyring would allow unattended starts, at the cost of storing the key next to the data.

Estimated effort is about 1 day for option A (documentation) and 6 to 10 days for option B (driver swap, keystore, sidecar changes, migrating existing plain databases via `VACUUM INTO`, and performance work).

### 5. Encrypted backups (feasible, best value for effort)

Backups do not depend on login or encryption at rest, and they reduce the risk those two introduce if a password is lost. Estimated effort is 3 to 5 days for local folder and S3 targets, `age` encryption, scheduling, and restore.

#### Snapshots and encryption

`VACUUM INTO` (already used by migrations, ADR 0014) creates a consistent database copy without stopping the server, and the team directory goes into the same archive.

Archives are encrypted with [age](https://age-encryption.org) (`filippo.io/age`, pure Go) to an X25519 public key. Asymmetric keys fit well here: scheduled backups need only the public key, so they run without the password. The private key is needed only to restore and can live offline or be wrapped by the recovery key.

#### Targets and operations

- Supported targets are a local folder (another disk or a synced folder) and S3-compatible storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO) using `minio-go` or `aws-sdk-go-v2`. Other targets (WebDAV, SFTP, Google Drive) can be added later or handled via `rclone` as an external command. Using a database as a backup target is not recommended, since a backup should be a file.
- Operations include `paprika backup` and `paprika restore`, an optional schedule in `serve`, retention (keeping N daily and M weekly backups), a "last backup" indicator in the app, and a restore test in CI.
- Target credentials (such as S3 keys) are secrets and must live in environment variables or the keystore, never in the database in plain text.

### 6. Closing the current token gap (small, urgent if exposed)

- Enforce a single access check across every HTTP surface (`/api/*`, `/ws`, `/mcp`, `/api/team/*`), instead of checking `/mcp` alone.
- Make `serve` refuse a non-loopback `--host` (and `--team`) without a credential unless `--insecure-no-auth` is passed explicitly. Because Docker binds `0.0.0.0` inside the container while publishing on `127.0.0.1`, this check needs to account for Docker (through an environment variable set in the image, or by accepting the bind when a token is present).

Estimated effort is 1 to 2 days, mostly tests. Until item 1 ships, the browser also needs the credential via a cookie set on first access to the local address (the same claim flow described in the onboarding section below).

## Maintainer decisions (2026-12-02)

- Rollout order: close the gap first, then encrypted backups, then login, then encryption at rest.
- Keys stay separate from the password. Random keys live in a keystore that the password and recovery codes unlock; the identity key is never derived from the password.
- 2FA (TOTP) is opt-in and never required.
- Encryption at rest uses `ncruces/go-sqlite3` with an encrypting VFS (option B). Options A, C, and D are not adopted, though option A remains in the documentation as extra advice.
- Backups stay client-side encrypted with `age`.
- User profile becomes its own concept, paired with a settings/admin panel.
- Onboarding supports both fresh installations and upgrades from older images (no login, plain database).
- Recovery uses 6 recovery codes shown once; storing them is the user's responsibility.

## Resulting design

### Profile and settings panel

Each instance has one owner profile (maintainer's choice, 2026-12-02) containing a display name (currently `--team-name`), avatar, password, optional TOTP, recovery codes, agent tokens, and the read-only Iroh public member key.

The profile lives inside the encrypted database. The keystore sits in a separate file next to it (`<db>.keys`, mode `0600`) because the server must read the keystore before opening the database.

The settings panel (drawn first in Paprika under the design-first rule) has five sections:

| Section | Contents |
| --- | --- |
| **Profile** | Display name, avatar, and read-only Iroh public member key. |
| **Security** | Change password, enable or disable 2FA, regenerate recovery codes, and manage active sessions. |
| **Agents** | Create, name, expire, and revoke MCP tokens, and show the MCP config to paste. |
| **Backups** | Target, schedule, retention, backup public key, last result, and restore instructions. |
| **Team** | Existing team management controls. |

### Keystore and recovery codes

The keystore holds three random keys: the database key (DEK) for the encrypting VFS, the encryption key for the sidecar's state, and the Iroh member key. All three are encrypted with XChaCha20-Poly1305 into slots: one slot wrapped by `Argon2id(password)` and one slot per recovery code. Changing the password rewrites only its slot; everything else stays unchanged.

At setup, Paprika generates 6 recovery codes, each with at least 100 bits of entropy (for example, 20 base32 characters formatted as `XXXXX-XXXXX-XXXXX-XXXXX`), so each code can unlock the data on its own. Setup shows the codes once with copy, download (`.txt`), and print options, and waits until the user types one code back to confirm.

Each code is single-use: unlocking with a code requires picking a new password and deletes that code's slot. The panel displays how many codes remain and can regenerate all 6 after confirming the password (invalidating the old ones).

Losing both the password and all 6 codes permanently loses the local data. Onboarding states this plainly; the mitigations are encrypted backups and, in a team, copies held by other peers.

### Login, sessions, and agents

Login is always active, including on `localhost`, because the password is what unlocks the encrypted database.

The server starts locked: only the unlock screen responds, the API returns `423 Locked`, and MCP returns an error telling the agent the instance is locked. Once unlocked, the browser receives an `HttpOnly`, `SameSite=Strict` session cookie.

#### Unattended starts

By maintainer choice (2026-12-02), the server always starts locked by default, with no OS keyring support in the first version.

`--key-file <path>` is accepted only when the keystore and encrypted database already exist. It unlocks an already-configured instance and never creates one, so first-time setup always goes through onboarding. The file contains the unwrapped database key and must have mode `0600` (the server refuses any looser permissions). Documentation warns that this option trades protection at rest for unattended restarts.

#### Agents and stdio MCP

Agents use per-agent tokens created in the settings panel (stored hashed and shown once). `PAPRIKA_MCP_TOKEN` is imported as the first token during migration.

`paprika mcp` (stdio) becomes a client of the running server authenticated with a token, instead of opening the database file directly.

### Onboarding

#### First setup (empty instance)

1. Create a profile and password.
2. View the 6 recovery codes and confirm one.
3. Optionally enable 2FA.
4. Optionally configure a backup target.
5. Create the first agent token and view the MCP config.

#### Upgrading from an older image

When the server finds a plain database with no keystore, it starts in *setup required* mode and runs the same steps, with a migration at the end:

- Take an automatic plain backup with `VACUUM INTO` before changing anything.
- Copy the plain database into the encrypted one using `VACUUM INTO` through the encrypting VFS.
- Move the Iroh key into the keystore and re-encrypt the sidecar state.
- Import `PAPRIKA_MCP_TOKEN` as the first agent token.

The plain copy stays on disk until the user confirms the encrypted database opens, then gets deleted. The docs warn that deleting a file on an SSD does not guarantee the data is gone.

#### Claiming the initial setup

By maintainer choice (2026-12-02), the first access to the local address claims setup. Non-technical users do not read logs, so nothing is printed there.

While an instance has no profile, the first browser to open `http://localhost:4777` gets a one-time onboarding link (a random setup token in an `HttpOnly` cookie) that binds setup to that browser. A second visitor sees "setup already in progress". If setup is not finished before the link expires (proposed: 30 minutes), the instance refuses any new setup until restarted (taking the container down and back up), which opens a new first-access window.

Because the default Compose setup publishes only on the host's `127.0.0.1`, the first visitor is local. The risk applies when someone exposes the instance to the network (`--host` or a port published beyond loopback) before setup, letting another person on the network claim it first. Three safeguards reduce that risk:

- the server logs and shows on the onboarding screen that setup was claimed and from which address;
- `serve` refuses an exposed bind before first setup (the rule from step 1);
- a claimed but unfinished setup leaves existing data untouched, since migration starts only at the final step.

On 2026-12-02, the maintainer accepted this risk as the user's responsibility. The docs state it clearly, and these mitigations are safeguards, not guarantees.

## Revised plan

Each step ships as a separate PR, and UI steps are drawn first in Paprika:

1. Close the gap (item 6): enforce one credential across every HTTP surface and refuse an exposed bind without it.
2. Encrypted backups (item 5): `paprika backup` and `paprika restore`, `VACUUM INTO` plus the team directory, `age` encryption to a public key, folder and S3-compatible targets, scheduling, and retention (CLI first; the settings panel section arrives in step 4).
3. Driver swap to `ncruces/go-sqlite3` without encryption: revalidate goose, every query, and `pnpm test:perf` on their own so performance or compatibility issues appear before encryption is added.
4. Profile, keystore, login, agent tokens, settings panel, and first-setup onboarding.
5. Enable encryption (encrypting VFS plus sidecar state) and migration onboarding for older images.
6. Opt-in TOTP.

Excluded from the plan: deriving the identity key from the password, literal "2FA to recover the password", application-level column encryption, CGO SQLCipher, and using a database as a backup target.

## Backup targets

Local folders and S3-compatible storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO) cover the first version (maintainer's choice, 2026-12-02). Other targets will come later.

## Consequences

- Steps 1 to 4 are reversible; step 5 changes the file format, so step 2 must ship first.
- The E2E and API suites gain a login and unlock fixture, and agent setup docs (`docs/*/mcp.md`, `connect-agent.md`) gain a "create a token" step.
- `SECURITY.md` updates its threat model from "no authentication" to "login always on, data encrypted at rest".
