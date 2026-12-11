# CI

> Português: [docs/pt-BR/ci.md](../pt-BR/ci.md)

Paprika's CI runs **only on pull requests** (`opened`, `synchronize`, `reopened`, `ready_for_review`). The PR run is the gate; after a merge only the light checks below run. A new push to the same PR cancels the run still in progress.

Besides [`main-health.yml`](../../.github/workflows/main-health.yml) (light checks, below), [`pages.yml`](../../.github/workflows/pages.yml) runs on push: it is a deployment, not a check. When a change to the site or the docs reaches `main`, it builds `apps/site` and publishes it to GitHub Pages ([apps/site/README.md](../../apps/site/README.md)). [`docker-cache.yml`](../../.github/workflows/docker-cache.yml) also runs on push, only when something the Docker image packages changes: it is not a check either, it only writes the Docker layer cache that the PR job reads (see [Caches](#caches)). [`release-image.yml`](../../.github/workflows/release-image.yml) runs only on a pushed `v*` tag or by hand: it publishes a release's image, signed and with its SBOM ([docker.md](docker.md#published-images)). [`release-desktop.yml`](../../.github/workflows/release-desktop.yml) runs on a PR that touches the root `package.json` but builds only when its version changes (the release PR), on a pushed `v*` tag, or by hand: it builds the desktop bundles for Linux, macOS and Windows and keeps them as artifacts; it gates nothing ([release](release.md#the-cut)).

Everything lives in one workflow, [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), plus [`.github/dependabot.yml`](../../.github/dependabot.yml).

## Jobs

| Job | What it checks | Runs when the PR touches |
| --- | --- | --- |
| **Plan** | Runs the tests of the CI scripts ([`.github/scripts/test/`](../../.github/scripts/test/)), checks that every third-party action is pinned to a commit SHA ([`check-actions-pinned.mjs`](../../.github/scripts/check-actions-pinned.mjs)), lists the changed files and decides which jobs below run ([`ci-plan.mjs`](../../.github/scripts/ci-plan.mjs)). | always |
| **TS build + tscheck** | `pnpm build` (core, web, the WASM canvas renderer from `crates/render` with `PAPRIKA_REQUIRE_WASM=1`, and the Go server binary), `pnpm typecheck` (including the `packages/e2e` suites). Uploads `dist/` (including `apps/web/dist`), `apps/web/src/wasm` and the Go binary as the `build` artifact for the jobs below, so the e2e suite also runs the WASM renderer tests. | TS (including `apps/web`), Go or Rust code |
| **Unit** `<pkg>` (shard n/2) | Vitest for `@paprika/core`, split in 2 shards. | `packages/core` |
| **e2e / api vs Go server** | The black-box suites of `packages/e2e` against the Go binary: `test:e2e` (canvas in Playwright) and `test:api` (MCP over HTTP and stdio, HTTP API, WebSocket), 2 jobs in parallel. | e2e: core, `packages/e2e`, `apps/web`, `crates/render`, `server`; api: core, `packages/e2e`, `server` |
| **Go fixtures up to date** | `pnpm go:golden` then `git diff --exit-code` on `server/internal/core/testdata` and `server/contract` (the measure script). | core, `server` |
| **golangci-lint** | golangci-lint v2 ([`server/.golangci.yml`](../../server/.golangci.yml)) and `go vet`. | `server` |
| **govulncheck** | Known vulnerabilities reachable from the Go code. | `server` |
| **Go test** (shard n/2) | `go test -shuffle=on` on the affected packages, split in 2 shards. | `server` |
| **Rust lint / test** | `cargo fmt --check`, clippy (native, native with `--features server` and `wasm32-unknown-unknown`, `-D warnings`), `buf lint` on `proto/` and a check that the committed Go code in `server/internal/render/renderv1` matches it, `cargo test --features server`, then the `paprika-render` sidecar built in release against the Go client (`go test ./internal/render/`). | `crates/render`, `proto`, `server/internal/render` |
| **Team sync** | `cargo fmt --check`, clippy (`-D warnings`) and `cargo test` in `crates/sync` (two sidecars over loopback), then `go test ./internal/team` with `PAPRIKA_SYNC` pointing at the built sidecar: two real instances (store + sidecar) connect and share presence. See [team-sync.md](team-sync.md). | `crates/sync`, `server` |
| **Team mode in the browser** | Builds `paprika-sync` and runs `pnpm --filter @paprika/e2e test:team`: two Go servers in team mode, each with its sidecar, over loopback without relays; two browsers create the team, invite, join with the link, share the workspace and edit the canvas both ways (`packages/e2e/test/team`). | `crates/sync`, `server`, `apps/web`, core, `packages/e2e/test/team`, `packages/e2e/test/harness.ts` |
| **WebGPU in the browser (SwiftShader)** | Runs `pnpm --filter @paprika/e2e test:gpu` with `PAPRIKA_GPU_HEADLESS=1`: headless Playwright Chromium on the Vulkan SwiftShader adapter, so the WebGPU layer (device, surface, vello shaders, compositing over the DOM) is compared with vello_cpu and the DOM on every change to it. About 26 minutes; the report is uploaded when it fails. The headed run on a real GPU stays in the release checklist. | `crates/render`, `packages/core/src/displayList.ts`, `packages/core/src/style.ts`, the canvas WASM layer in `apps/web`, `packages/e2e/test/gpu` |
| **CodeQL** `<language>` | `security-and-quality` queries for `actions`, `javascript-typescript`, `go`, `rust`, configured in [`.github/codeql/codeql-config.yml`](../../.github/codeql/codeql-config.yml) (ignoring non-bundled scripts, design boards, tests and spikes); results go to the PR's code scanning. | the language's files |
| **Docker image** | Builds the `Dockerfile` with Buildx and a layer cache in the GitHub Actions cache, and runs [`docker-smoke.sh`](../../.github/scripts/docker-smoke.sh) against it: canvas and WASM asset, foreign `Host` refused, MCP over `/mcp` (`render_screenshot` and `export_image` drawn by `paprika-render`), database kept across a restart, team mode (sidecar up, key kept on the volume); both Compose files are checked with `docker compose config`. See [docker.md](docker.md). | `Dockerfile`, `.dockerignore`, `compose.yaml`, `compose.team.yaml`, core, `apps/web`, `crates/render`, `crates/sync`, `server` |
| **Site build** | `astro build` and Pagefind over `apps/site` ([ADR 0006](adr/0006-astro-site.md)): the landing page rendered from its Paprika document and every docs page. Docs-only changes do not run it; the Pages workflow builds them after merge. | `apps/site`, `scripts/brand`, core |
| **Secret leak scan** | [gitleaks](https://github.com/gitleaks/gitleaks) over the whole git history (checksum-pinned release, findings redacted in the log, SARIF report as an artifact on failure). | always |
| **CI OK** | Fails if any job failed or was cancelled. **This is the one check to require** in branch protection: it is green when the jobs that ran passed and the ones skipped were skipped by the plan. | always |

A change to `.github/workflows/`, `.github/scripts/`, `.github/codeql/`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` or `tsconfig.base.json` runs **everything**. So does the `ci:full` label (applied on the next push to the PR). Docs-only PRs run only Plan and CI OK.

Go jobs install the latest patch of the minor in `GO_VERSION` (top of `ci.yml`), not the exact `go` line of `server/go.mod`: that line is the minimum the modules need (for example `go 1.26.0`), and its standard library would fail govulncheck. Bump `GO_VERSION` when `go.mod` moves to a new minor.

## Running only what changed

Selection works at three levels:

1. **Per area** ([`ci-plan.mjs`](../../.github/scripts/ci-plan.mjs)): a job is skipped when its area did not change (table above).
2. **Per TS test file**: when only one package changed, its unit job runs `vitest --changed <base-sha>`, which runs just the test files whose import graph reaches a changed file. When a package's *dependency* changed, the dependent runs all of its tests, because vitest cannot follow a change through the dependency's built `dist/` (today only `@paprika/core` has `--changed` runs). `@paprika/web` (`apps/web`) always runs all its tests, because its architecture test reads source files that no test imports, and it also runs when only `packages/core` or `crates/render` changed, because it depends on them (the WASM renderer is built into it).
3. **Per Go package** ([`go-affected.sh`](../../.github/scripts/go-affected.sh)): the packages whose files changed (a `testdata/` file belongs to its package) plus every package that imports them, tests included. A change to `go.mod`/`go.sum` selects all packages.

See what CI would run for your branch:

```bash
node .github/scripts/ci-plan.mjs origin/main HEAD
.github/scripts/go-affected.sh origin/main          # all affected Go packages
.github/scripts/go-affected.sh origin/main 1 2      # only shard 1 of 2
```

### Testing the selectors

These rules are code, and a wrong rule means a PR that quietly skips a job nobody watched. The
decision logic lives in [`ci-plan-lib.mjs`](../../.github/scripts/ci-plan-lib.mjs) — a pure function:
changed files plus `CI_FULL` in, the `key=value` outputs out — and
[`ci-plan.mjs`](../../.github/scripts/ci-plan.mjs) is only the CLI around it (the `git diff`, the
environment, `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY`). The tests in
[`.github/scripts/test/`](../../.github/scripts/test/) describe the rules, and the **Plan** job runs
them before planning, with no dependencies to install:

```bash
node --test .github/scripts/test/*.mjs
```

The glob, not the directory: `node --test` stopped accepting a bare directory argument in Node 24.

## Parallelism and sharding

- Jobs without dependencies between them run at the same time: after Plan, the TS build, Go lint, govulncheck, Go tests, Rust and CodeQL start together; unit tests, the black-box suites and the fixture check start once the build artifact exists.
- Vitest uses `--shard=n/2` per package; Go splits the sorted package list round-robin across 2 shards.
- The e2e and api suites run as 2 separate jobs, both against the Go binary.
- Rust runs lint and test as 2 parallel jobs.

To add shards, change `shard: [1, 2]` in the matrix and the `/2` (vitest) or the `2` passed to `go-affected.sh` in the same job.

## Caches

| What | How | Key |
| --- | --- | --- |
| pnpm store | `actions/setup-node` with `cache: pnpm` (composite action [`setup-node-pnpm`](../../.github/actions/setup-node-pnpm/action.yml)) | `pnpm-lock.yaml` |
| Go modules + build/test cache | `actions/setup-go` | `server/go.sum` |
| golangci-lint | `golangci-lint-action` | its own key |
| Rust `target/` and registry | `Swatinem/rust-cache`, one per task, plus one for the release WASM build (composite action [`setup-rust-wasm`](../../.github/actions/setup-rust-wasm/action.yml), which also installs the checksum-pinned `wasm-bindgen` CLI) | `Cargo.lock` + toolchain |
| Playwright Chromium (e2e and api suites) | `actions/cache` on `~/.cache/ms-playwright` (composite action [`setup-playwright`](../../.github/actions/setup-playwright/action.yml)) | Playwright version |
| Build output | `build` artifact (`dist/` + Go binary), built once and reused by 7+ jobs | per run |
| Docker layers | Written on `main` by [`docker-cache.yml`](../../.github/workflows/docker-cache.yml) (`cache-to: type=gha,scope=docker,mode=max`, `outputs: type=cacheonly`); the PR job only reads it (`cache-from`). A stage is rebuilt only when its inputs change (the cold release build of `paprika-sync` alone is ~340 s) | each layer's inputs |

GitHub lets a PR read the caches of its own ref and of its base branch, never another PR's. So the Docker cache is written from `main`, where every PR can read it; writing it from the PR cost ~210 s per run for entries no other PR could use.

## Security of the workflow

- `permissions: contents: read` by default; only CodeQL gets `security-events: write`.
- Every third-party action is pinned by commit SHA with the version in a comment; Dependabot updates both. The **Plan** job enforces it with [`check-actions-pinned.mjs`](../../.github/scripts/check-actions-pinned.mjs), which prints one `file:line` per `uses:` that is a tag, a branch, a short SHA or a SHA without its version comment (local `./…` actions and `docker://…` images are fine). Run it locally:

  ```bash
  node .github/scripts/check-actions-pinned.mjs
  ```
- `actions/checkout` runs with `persist-credentials: false`.
- `pull_request` (not `pull_request_target`): PRs from forks run without secrets and with a read-only token.

## Secrets

The **Secret leak scan** job fails the PR when gitleaks finds a credential in any commit reachable from it, including one that a later commit removed: removing it is not enough, the secret must be **revoked/rotated**, and then the history rewritten if needed.

For a false positive, add `gitleaks:allow` in a comment on that line, or add the finding's fingerprint (printed in the job log) to a `.gitleaksignore` file at the repository root. Run the same check locally:

```bash
gitleaks git --redact -v .
```

GitHub's own **secret scanning** and **push protection** (free on public repositories) complement it by blocking a push that contains a known provider's token before it reaches a PR: **Settings → Code security → Secret Protection**.

## Dependabot

Weekly (Monday) version updates for npm (pnpm workspace), Go modules (`server`), Cargo (`crates/render`), the `Dockerfile` base images and GitHub Actions, with minor and patch bumps grouped per ecosystem. `wasm-bindgen` is excluded because it is pinned with `=` to match `wasm-bindgen-cli` in `crates/render/build.mjs` and `setup-rust-wasm`. Dependabot PRs go through the same CI.

Security updates (PRs for vulnerable dependencies outside the schedule) are a repository setting: **Settings → Code security → Dependabot security updates**.

## Branch protection (manual step)

To block merges on a red CI, add a rule (or ruleset) for `main` in **Settings → Rules** that requires the **CI OK** status check. CodeQL alerts also appear as the `CodeQL` check when code scanning is on.

[`main-health.yml`](../../.github/workflows/main-health.yml) runs on every push to `main`, weekly (Monday 06:17 UTC) and by hand: CodeQL for actions, JavaScript/TypeScript, Go and Rust, plus `go vet` and `govulncheck`. It gives `main` its own code scanning baseline and a check status, which MCP directories such as Glama read for their maintenance grade. It does not gate anything; the PR run still does.
