🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0021-conta-chaves-backups.md)

# ADR 0021: Account, keys and backups across the desktop app, team mode and federation

- **Status:** Accepted (2026-12-10, PAP-A-177). The maintainer chose D1 to D4 on 2026-12-04; PAP-A-178..189 are implemented. Where the code differs from the text, see [Implementation notes](#implementation-notes-2026-12-10)
- **Date:** 2026-12-04
- **Backlog:** PAP-A-177 (this ADR) to PAP-A-189, section AK
- **Builds on:** [ADR 0015](0015-access-encryption-backups.md) (accepted 2026-12-02), which stays in force. This ADR does not reopen its decisions; it fills what changed after it.
- **Related:** [ADR 0017](0017-desktop-app-tauri.md) (desktop app), [ADR 0018](0018-team-roles.md) (roles), [ADR 0020](0020-community-federation.md) (community and federation), [ADR 0014](0014-sqlite-migrations-goose.md) (`VACUUM INTO`)

## Context

ADR 0015 decided login, a keystore with slots, recovery codes, an encrypting VFS on `ncruces/go-sqlite3`, age-encrypted
backups and the order of the work. Nothing of it is implemented on main `46fb603`: only `/mcp` accepts a credential,
and only when `PAPRIKA_MCP_TOKEN` is set; `/api/*`, `/ws` and `/api/team/*` still check only Host and Origin. There were
no backlog items for it.

Three ADRs came after it and touch it:

| ADR | What it changes here |
| --- | --- |
| [0017](0017-desktop-app-tauri.md) Desktop app (accepted) | The shell starts `paprika serve` itself, in the app data folder, on 4777 or a free port. With an instance that always starts locked, every app launch asks for the password. Other OS users can reach `127.0.0.1`. |
| [0018](0018-team-roles.md) Roles (accepted) | Each instance is a member with a role. Agents are capped by their member's role and by one cap per instance. `/api/team/*` gained role changes, founder handover and agent caps, so the open gap now costs more. |
| [0020](0020-community-federation.md) Community and F2P (proposed) | A publisher key (ed25519) "kept in the data volume, 0600", HTTP Signatures keys, follower lists and a delivery queue. The federation listener waits for step 1 of ADR 0015. |

The desktop app also raises a question ADR 0015 did not need: the same person may now run two instances (the app on a
laptop and Docker on a server).

## Decisions (maintainer, 2026-12-04)

| | Question | Choice |
| --- | --- | --- |
| D1 | What is enough to restore a backup on a new computer | **The password or a recovery code** |
| D2 | How the same person uses Paprika on several computers | **One profile per instance** (keeps ADR 0015) |
| D3 | Can the desktop app remember the key in the OS keychain | **Opt-in, desktop only** |
| D4 | Where this goes on the roadmap | **Close the gap now; the rest staged** |

## 1. Restoring a backup (D1)

- A backup is a tar of `VACUUM INTO` of the database, `<db>.team/` and the federation state (followers, consents,
  delivery queue), encrypted with age to the instance's **backup public key** (X25519), so scheduled backups run with
  no password.
- The archive header carries the **backup private key wrapped in the same slots as the keystore**: one slot under
  `Argon2id(password)` and one slot per recovery code. On a new computer, `paprika restore` asks for the password or a
  recovery code; nothing else has to be kept.
- Restoring with a recovery code spends it, as any unlock with a code does in ADR 0015: the restored instance asks for a
  new password and drops that code's slot.
- Trade-off accepted: whoever holds the file (the S3 provider) can try to guess the password offline. Mitigations:
  Argon2id with a high cost (the same parameters as the keystore, benchmarked in PAP-A-182) and a minimum password
  length of 12 characters. Codes have at least 100 bits each and are not guessable.
- Before step 4 there is no password. The first `paprika backup` makes the age identity, writes it next to the database
  (`<db>.backup-key`, mode 0600) and says to keep a copy elsewhere. When the keystore arrives, the identity moves into it
  and into the archive slots, and the file is removed after confirmation.
- `paprika backup export-key` still prints the age identity for people who want a third, offline secret.

## 2. One profile per instance (D2)

- ADR 0015 stands: one owner profile per instance, its own password, keystore and member key.
- To work on the laptop and on a server, a person joins them with team mode: each instance is a member with its own
  role (ADR 0018). Moving to a new computer is a restore.
- Not adopted now: a "person" with several device keys in the team file (it would change `paprika-team/2` and ADR 0018),
  and any central account server (it contradicts the local-first design). The first may come back as a P3 item.

## 3. The desktop app (D3)

- The window opens on the unlock screen of the running server; on first launch, the onboarding. The shell hands the
  first-access credential to `paprika serve` over stdin, so the onboarding claim of ADR 0015 is bound to the app window,
  not to whichever browser opens the port first.
- **Remember on this computer** is off by default, exists only in the desktop app, and asks for the password to turn on.
  It stores the database key in the OS keychain: Keychain on macOS, Credential Manager on Windows, Secret Service on
  Linux. The screen says that anyone with the OS session can then open the data. Turning it off removes the entry.
- Docker and `paprika serve` keep ADR 0015's rule: always locked, `--key-file` only for an instance already set up. No
  keychain there. The key file holds the vault key, not only the database key, so the team and the backups also start
  without a person (PAP-A-186).
- If the keychain is missing (Linux without a Secret Service), the option is shown disabled with the reason.

## 4. Roles, agents and keys (ADR 0018 and 0020)

- **Per-agent tokens** (ADR 0015) get a scope: viewer, commenter or editor, never above the member's role. The scope is
  written into the agent's delegation certificate, so peers check it too, and it replaces the single cap per instance
  for agents that have a token. The instance cap stays as the default for new tokens.
- **Every private key lives in the keystore:** the Iroh member key, the publisher key of ADR 0020 and the HTTP
  Signatures key. ADR 0020's "publisher key kept in the data volume, 0600" becomes "in the keystore" once PAP-A-182
  lands; before that it stays a 0600 file like the Iroh key today.
- **Restoring in team mode:** if the member key was rotated after the backup, the restored key is no longer in the
  allowlist; the person asks an admin for a new invite. A founder who loses every key and every code cannot hand over;
  docs recommend a second admin.
- The federation listener (PAP-A-169) depends on PAP-A-178 by id.

## 5. Order (D4)

| Horizon | Items |
| --- | --- |
| Now (P1) | PAP-A-178 close the gap |
| Next (P2) | PAP-A-179, 180 backups; PAP-A-181 driver swap; PAP-A-182..185 profile, keystore, login, agent tokens, settings panel, first setup |
| Later (P3) | PAP-A-186 encryption on; PAP-A-187 migration from old images; PAP-A-188 TOTP; PAP-A-189 desktop unlock and keychain (after PAP-A-135) |

Backups ship before encryption because step 5 changes the file format. If the driver swap breaks the performance
budgets, step 5 stops and comes back as a decision.

## Interface

Every (UI) item is drawn first in the local Paprika, through the MCP, with the brand guide's components, and approved
before code: PAP-A-184, 185, 187, 188 and 189. PAP-A-178 has no new screen.

## Implementation notes (2026-12-10)

Checked against main `a4fae5f` when the ADR was accepted. These are the places where the code differs from the text above. The code is the reference:

- **Publisher key (ADR 0020):** when the ADR was accepted it was still the file `<db>.publisher-key` (ed25519, 0600), outside the keystore and outside the backup, so a restore on a new computer lost it, against D1. PAP-A-211 fixed it: with login the key lives in the keystore (an old file is copied in on the first unlock and stays until the person deletes it), without login it stays a file, and every archive carries it. Rotating it with login is not possible yet, because only the server writes the keystore (PAP-A-212).
- **HTTP Signatures keys:** the RSA-2048 actor keys (Mastodon and GoToSocial refuse ed25519) live in the `federation_keys` table, not in the keystore. They are encrypted at rest with the database once encryption is on (PAP-A-186), and they travel in every backup.
- **Desktop keychain (§3):** "Remember on this computer" stores the vault key, not only the database key, as `--key-file` does (PAP-A-189). The desktop shell writes and deletes the entry when the server asks over stdout, and passes the key back on stdin at the next start.
- **`<db>.backup-key` (§1):** when login arrives, the identity moves into the keystore and the public half goes to `<db>.backup-pub`. The old file is not deleted for you, because archives made before still need it. The CLI says to delete it once they are no longer needed.
- **Recovery code on restore (§1):** `paprika restore` accepts a code but does not spend it. The code is spent on the first unlock of the restored instance, which asks for a new password.

## Consequences

- One new file next to the database before step 4 (`<db>.backup-key`). After step 4 the keystore holds the identity and the file stays until the person deletes it (see Implementation notes).
- Retention defaults: 7 daily and 4 weekly backups (PAP-A-179).
- `paprika restore` must read old archives: the archive format is versioned (`paprika-backup/1`).
- The desktop app depends on a keychain library in the Tauri shell (Rust), not in the Go server.
- SECURITY.md changes twice: after PAP-A-178 (every surface needs a credential) and after PAP-A-186 (data encrypted at
  rest).

## Open

- The Argon2id parameters, measured on low-end hardware in PAP-A-182 (still not measured on 2026-12-10). Part 1 starts from RFC 9106's second recommendation (t=3, 64 MiB, 4 lanes): about 50 ms on 4 cloud vCPUs, 150 ms with one lane. The keystore stores its parameters, so they can rise without breaking existing files; `go test ./internal/keystore -bench Argon2id` measures them on another machine.
