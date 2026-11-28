🇺🇸 English | [🇧🇷 Português](../../../pt-BR/research/gpu-parity-2026-11-28/tb-field-notes.md)

# Field notes: toolbelt during the GPU parity check (2026-11-28)

Written in the shape of toolbelt's `docs/campo` studies, to be carried upstream by the maintainer. Task: run the DOM × WASM/GPU parity on the maintainer's RTX 5090, fix what diverges, open a PR ([report](README.md)).

## Environment

| Field | Value |
|-------|-------|
| `tb` | `toolbelt 1.0.0-rc.4` (commit `06aadc1`) on `PATH` |
| Pinned in the repo | `v1.0.0-rc.3` (`AGENTS.md`, `.claude/hooks/session-start.sh` on `main`) |
| Repo | Paprika, worktree of `origin/main` `dc1c5b2` on branch `claude/gpu-parity-real` |

## tb usage by command

| Command | Result | Helped / hindered / neutral | Evidence |
|---------|--------|-----------------------------|----------|
| SessionStart hook | Printed "tb on PATH (v1.0.0-rc.4) is not the pinned v1.0.0-rc.5" | hindered (slightly) | Three versions in play: the hook in the maintainer's checkout (uncommitted change) pins rc.5, `AGENTS.md` and the hook on `main` pin rc.3, the binary is rc.4. Nothing says which one is authoritative; I used rc.4 as installed. |
| `tb mem list` | 11 invariants in 0.013 s | helped | The `Performance` mandate (before/after profiling for `crates/render`) is what made me measure the blit change on the 18k-node workspace. The seeded `NEVER change thresholds in .toolbelt/thresholds.yaml` still points at a file that does not exist (open since the first field study). |
| `tb stack verify guard --json` | PASS on the 1st iteration in 98.6 s: build (TS + Go), typecheck, `go vet`, unit tests, Go tests, API and E2E (including `wasm.e2e` against the rebuilt WASM) | helped | One JSON for the final gate. The result only carries booleans per step (`build_passed`, `lint_passed`…): no per-step duration, no test counts, so "did the E2E really run the WASM suite?" needs the log. |
| `tb stack` guard step | 4 rules, 0 violations, 17 ms, but base `HEAD~1` | hindered | On a branch with two commits the guard inside `stack` only checked the last one (`base_ref` = the first commit). The range check had to be run by hand (`tb guard check "$(git merge-base origin/main HEAD)"..HEAD`: 0 violations). `AGENTS.md` already warns about this, which suggests the default bites often. |
| `tb verify` (dirty tree) | `WARN dirty worktree with head equal to HEAD; build/lint/test may include uncommitted changes` on stderr | neutral | Correct and useful, but it is a JSON log line on stderr while the result is on stdout; an agent reading only `--json` stdout misses it. |
| `tb verify` and manual suites | Not applicable | neutral | The GPU suite needs a headed browser and a GPU, so it cannot be a `verify` step. There is no place in `config.yaml` to declare a manual check that a release requires, so the requirement lives in the backlog and the docs only. |

## Problems

### P2: the guard inside `tb stack` checks only `HEAD~1`
A two-commit branch passes the stacked guard without its first commit being checked. Proposal: in `stack`, default the guard base to the merge base with the default branch (as `drift` does with a ticket), or print the range it checked next to `ok: true`.

### P3: the pinned version is not discoverable
The repo pins `tb` in two files that disagree with the hook message. Proposal: `tb version --check` reading a single pin (e.g. `.toolbelt/version`) that hooks and docs can point at.

### P3: `verify --json` lacks step detail
Add `duration_ms` and, where the runner says it (Vitest, `go test`), the test count per step.
