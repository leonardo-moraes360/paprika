🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0021-conta-chaves-backups.md)

# ADR 0021: Account, keys and backups across the desktop app, team mode and federation

| Field | Value |
| --- | --- |
| Status | Accepted (2026-12-10, PAP-A-177). The maintainer chose D1 to D4 on 2026-12-04, and PAP-A-178..189 are implemented. See [Implementation notes](#implementation-notes-2026-12-10) where the code differs from the original text. |
| Date | 2026-12-04 |
| Backlog | PAP-A-177 (this ADR) to PAP-A-189, section AK |
| Builds on | [ADR 0015](0015-access-encryption-backups.md) (accepted 2026-12-02), which stays in force. This ADR keeps its decisions intact and fills in what changed afterward. |
| Related | [ADR 0017](0017-desktop-app-tauri.md) (desktop app), [ADR 0018](0018-team-roles.md) (roles), [ADR 0020](0020-community-federation.md) (community and federation), [ADR 0014](0014-sqlite-migrations-goose.md) (`VACUUM INTO`) |

## Context

ADR 0015 decided login, a keystore with slots, recovery codes, an encrypting VFS on `ncruces/go-sqlite3`, age-encrypted backups, and the order of work. On main `46fb603`, none of it is implemented yet and there were no backlog items for it. Only `/mcp` accepts a credential (and only when `PAPRIKA_MCP_TOKEN` is set), while `/api/*`, `/ws`, and `/api/team/*` still check only Host and Origin.

Three later ADRs interact with ADR 0015:

| ADR | What it changes here |
| --- | --- |
| [0017](0017-desktop-app-tauri.md) Desktop app (accepted) | The shell starts `paprika serve` itself in the app data folder, on port 4777 or a free port. If an instance always starts locked, every launch asks for the password. Other OS users can reach `127.0.0.1`. |
| [0018](0018-team-roles.md) Roles (accepted) | Each instance is a member with a role. Agents are capped by their member's role and by one cap per instance. `/api/team/*` gained role changes, founder handover, and agent caps, which raises the cost of leaving those routes open. |
| [0020](0020-community-federation.md) Community and F2P (proposed) | Adds a publisher key (ed25519) described as "kept in the data volume, 0600", HTTP Signatures keys, follower lists, and a delivery queue. The federation listener waits for step 1 of ADR 0015. |

The desktop app also introduces a scenario ADR 0015 did not have to cover: one person running two instances, such as the app on a laptop and Docker on a server.

## Decisions (maintainer, 2026-12-04)

| | Question | Choice |
| --- | --- | --- |
| D1 | What is enough to restore a backup on a new computer | The password or a recovery code |
| D2 | How the same person uses Paprika on several computers | One profile per instance (keeps ADR 0015) |
| D3 | Can the desktop app remember the key in the OS keychain | Opt-in, desktop only |
| D4 | Where this goes on the roadmap | Close the gap now; the rest staged |

## 1. Restoring a backup (D1)

On a new computer, `paprika restore` asks only for the instance password or a recovery code, so nothing else needs to be saved separately. Restoring with a recovery code spends it, just like code unlocks in ADR 0015: the restored instance prompts for a new password and drops that code's slot. If you want a third, offline secret, `paprika backup export-key` still prints the age identity.

### Archive format and encryption

A backup is a tar archive with `VACUUM INTO` of the database, `<db>.team/`, and the federation state (followers, consents, and the delivery queue). Paprika encrypts it with age to the instance's X25519 backup public key, so scheduled backups run without a password.

The archive header carries the backup private key wrapped in the same slots as the keystore: one slot under `Argon2id(password)` and one slot per recovery code.

### Offline password guessing

Anyone who holds the archive file, such as an S3 provider, can try to guess the password offline. Two mitigations limit that risk: Argon2id runs with a high cost (the same keystore parameters benchmarked in PAP-A-182), and passwords must be at least 12 characters long. Recovery codes carry at least 100 bits each and cannot be guessed.

### Before passwords exist (pre-step 4)

Before step 4 introduces passwords, the first `paprika backup` creates the age identity, writes it next to the database (`<db>.backup-key`, mode 0600), and tells you to keep a copy elsewhere. Once the keystore arrives, the identity moves into the keystore and into the archive slots, and the file is removed after confirmation.

## 2. One profile per instance (D2)

ADR 0015 stands: each instance has one owner profile with its own password, keystore, and member key. To work across a laptop and a server, join the two instances through team mode so each instance is a member with its own role (ADR 0018). Moving to a new computer is a backup restore.

Two alternatives were left out for now: storing a "person" with multiple device keys in the team file (which would change `paprika-team/2` and ADR 0018, and may return as a P3 item), and building a central account server (which contradicts the local-first design).

## 3. The desktop app (D3)

The app window opens on the running server's unlock screen, or on onboarding on first launch. The shell passes the first-access credential to `paprika serve` over stdin. That binds ADR 0015's onboarding claim to the app window so another browser cannot open the port and claim it first.

### OS keychain opt-in

**Remember on this computer** is off by default, exists only in the desktop app, and asks for the password to turn on. Turning it on stores the database key in the OS keychain: Keychain on macOS, Credential Manager on Windows, or Secret Service on Linux.

The screen warns that anyone with access to the OS session can then open the data. Turning the option off removes the keychain entry. When no keychain is available (such as Linux without a Secret Service), the option appears disabled with the reason.

### Docker and standalone server

Docker and `paprika serve` keep ADR 0015's rule: they always start locked, use no OS keychain, and accept `--key-file` only for an instance that is already set up. The key file holds the full vault key (which covers team mode and backups alongside the database), so everything starts without a person present (PAP-A-186).

## 4. Roles, agents and keys (ADR 0018 and 0020)

### Per-agent token scopes

Per-agent tokens from ADR 0015 gain a scope: viewer, commenter, or editor, never above the member's role. The scope is written into the agent's delegation certificate so peers check it too. For agents that have a token, the token scope replaces the single cap per instance, while the instance cap stays as the default for new tokens.

### Private keys in the keystore

Every private key lives in the keystore: the Iroh member key, the publisher key from ADR 0020, and the HTTP Signatures key. ADR 0020's "publisher key kept in the data volume, 0600" moves into the keystore once PAP-A-182 lands. Before that, it stays a 0600 file like the Iroh key today.

### Restoring in team mode and federation

If a member key was rotated after a backup was taken, the restored key is no longer in the allowlist and the person must ask an admin for a new invite. A founder who loses every key and every recovery code cannot hand over founder status, so the docs recommend having a second admin.

The federation listener (PAP-A-169) depends on PAP-A-178 by id.

## 5. Order (D4)

| Horizon | Items |
| --- | --- |
| Now (P1) | PAP-A-178 close the gap |
| Next (P2) | PAP-A-179, 180 backups; PAP-A-181 driver swap; PAP-A-182..185 profile, keystore, login, agent tokens, settings panel, first setup |
| Later (P3) | PAP-A-186 encryption on; PAP-A-187 migration from old images; PAP-A-188 TOTP; PAP-A-189 desktop unlock and keychain (after PAP-A-135) |

Backups ship before encryption because step 5 changes the file format. If the driver swap breaks the performance budgets, step 5 stops and comes back as a decision.

## Interface

Every UI item is drawn first in local Paprika over MCP with the brand guide's components, and approved before code: PAP-A-184, 185, 187, 188, and 189. PAP-A-178 has no new screen.

## Implementation notes (2026-12-10)

Checked against main `a4fae5f` when the ADR was accepted. Where the implementation differs from the original text above, the code is the reference.

### Publisher key (ADR 0020)

When this ADR was accepted, the publisher key was still stored as `<db>.publisher-key` (ed25519, 0600), outside both the keystore and backups, so a restore on a new computer lost it (which broke D1). PAP-A-211 fixed this: with login enabled, the key lives in the keystore (an old file is copied in on the first unlock and stays until the person deletes it); without login, it stays a file; every archive now carries it. PAP-A-212 added rotation with login enabled through `POST /api/auth/publisher-key/rotate` and `paprika lib rotate-key` (talking to the running server on loopback), keeping the previous key in the keystore (`publisher.prev`) and the public rotation chain in `<db>.publisher-key.rotations`.

### HTTP Signatures keys

The RSA-2048 actor keys (used because Mastodon and GoToSocial refuse ed25519) live in the `federation_keys` table, outside the keystore. They are encrypted at rest with the database once encryption is on (PAP-A-186), and they travel in every backup.

### Desktop keychain (§3)

Unlike the database-key-only plan in §3, **Remember on this computer** stores the full vault key, like `--key-file` (PAP-A-189). The desktop shell writes and deletes the entry when the server asks over stdout, and passes the key back on stdin at the next start.

### `<db>.backup-key` (§1)

When login arrives, the backup identity moves into the keystore and the public half goes to `<db>.backup-pub`. Paprika does not delete the old `<db>.backup-key` file automatically, because archives made earlier still need it. The CLI tells you to delete it once those archives are no longer needed.

### Recovery code on restore (§1)

`paprika restore` accepts a recovery code without spending it immediately. The code is spent on the first unlock of the restored instance, which prompts for a new password.

## Consequences

- Before step 4, a new file sits next to the database (`<db>.backup-key`). After step 4, the keystore holds the identity and the file stays until the person deletes it (see [Implementation notes](#implementation-notes-2026-12-10)).
- Default retention is 7 daily and 4 weekly backups (PAP-A-179).
- The archive format is versioned (`paprika-backup/1`) so `paprika restore` can read old archives.
- The desktop app's keychain integration lives in the Tauri shell (Rust), so the Go server has no OS keychain dependency.
- SECURITY.md changes twice: after PAP-A-178 (every surface needs a credential) and after PAP-A-186 (data encrypted at rest).

## Open

The Argon2id parameters still need to be measured on low-end hardware in PAP-A-182 (still unmeasured on 2026-12-10). Part 1 starts from RFC 9106's second recommendation (t=3, 64 MiB, 4 lanes): about 50 ms on 4 cloud vCPUs, or 150 ms with one lane. Because the keystore stores its parameters, they can be raised later without breaking existing files. Run `go test ./internal/keystore -bench Argon2id` to measure them on another machine.
