🇺🇸 English | [🇧🇷 Português](../../../pt-BR/research/gpu-parity-2026-11-28/tb-field-notes.md)

# Field notes: toolbelt during the GPU parity check (2026-11-28)

These notes follow toolbelt's `docs/campo` study format so the maintainer can carry them upstream. The task was to run DOM × WASM/GPU parity on the maintainer's RTX 5090, fix any divergences, and open a PR ([report](README.md)).

## Environment

| Field | Value |
|-------|-------|
| `tb` | `toolbelt 1.0.0-rc.4` (commit `06aadc1`) on `PATH` |
| Pinned in the repo | `v1.0.0-rc.3` (`AGENTS.md`, `.claude/hooks/session-start.sh` on `main`) |
| Repo | Paprika, worktree of `origin/main` `dc1c5b2` on branch `claude/gpu-parity-real` |

## tb usage by command

| Command | Result | Impact |
|---------|--------|--------|
| SessionStart hook | Printed "tb on PATH (v1.0.0-rc.4) is not the pinned v1.0.0-rc.5" | Hindered (slightly) |
| `tb mem list` | 11 invariants in 0.013 s | Helped |
| `tb stack verify guard --json` | PASS on the 1st iteration in 98.6 s | Helped |
| `tb stack` guard step | 4 rules, 0 violations, 17 ms, base `HEAD~1` | Hindered |
| `tb verify` (dirty tree) | `WARN` log line on stderr about uncommitted changes | Neutral |
| `tb verify` and manual suites | Not applicable | Neutral |

### SessionStart hook

Three versions were in play: the hook in the maintainer's checkout (an uncommitted change) pins `rc.5`, `AGENTS.md` and the hook on `main` pin `rc.3`, and the binary on `PATH` is `rc.4`. Nothing states which version is authoritative, so I used `rc.4` as installed.

### `tb mem list`

The `Performance` mandate (before/after profiling for `crates/render`) prompted me to measure the blit change on the 18k-node workspace. The seeded invariant `NEVER change thresholds in .toolbelt/thresholds.yaml` still points to a file that does not exist, an issue open since the first field study.

### `tb stack verify guard --json`

The run covered the build (TS + Go), typecheck, `go vet`, unit tests, Go tests, API tests, and E2E tests (including `wasm.e2e` against the rebuilt WASM) in one JSON payload for the final gate. The output only includes booleans per step (`build_passed`, `lint_passed`, and so on), with no per-step durations or test counts. Answering "did the E2E really run the WASM suite?" still requires checking the log.

### `tb stack` guard step

On a branch with two commits, the guard inside `stack` checked only the last one (`base_ref` was the first commit). I had to run the full range check by hand (`tb guard check "$(git merge-base origin/main HEAD)"..HEAD`, which reported 0 violations). `AGENTS.md` already warns about this, which suggests the default bites often.

### `tb verify` (dirty tree)

Running on a dirty tree printed `WARN dirty worktree with head equal to HEAD; build/lint/test may include uncommitted changes` on stderr. The warning is accurate and useful, but it arrives as a JSON log line on stderr while the result goes to stdout, so an agent reading only `--json` stdout misses it.

### `tb verify` and manual suites

The GPU suite needs a headed browser and a GPU, so it cannot run as a `verify` step. `config.yaml` has no place to declare a manual check that a release requires, so that requirement lives only in the backlog and the docs.

## Problems

### P2: the guard inside `tb stack` checks only `HEAD~1`

A two-commit branch passes the stacked guard without checking its first commit. Proposal: default the guard base in `stack` to the merge base with the default branch (as `drift` does with a ticket), or print the checked range next to `ok: true`.

### P3: the pinned version is not discoverable

The repo pins `tb` in two files that disagree with the hook message. Proposal: add `tb version --check` to read a single pin file (for example, `.toolbelt/version`) that hooks and docs can point to.

### P3: `verify --json` lacks step detail

Add `duration_ms` and, when the runner reports it (Vitest, `go test`), the test count per step.
