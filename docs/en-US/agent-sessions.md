# Agent sessions and `tb`

Every agent session in this repository needs `tb` (toolbelt), because `AGENTS.md` asks for `tb mem list` before starting and `tb stack verify guard` before a pull request. Cloud sessions start in a fresh container, so the repository installs `tb` itself.

## How it works

`.claude/settings.json` registers a Claude Code `SessionStart` hook at `.claude/hooks/session-start.sh`. It runs on every session start, resume, clear, and compact. The hook is synchronous, so the session waits for it to finish and `tb` is available from the first turn.

### Cloud sessions (`CLAUDE_CODE_REMOTE=true`)

In a cloud container, the hook:

- Checks `tb` on `PATH` (or in `$(go env GOPATH)/bin`). If it is not the exact pinned module, it runs `go install github.com/leonardo-moraes360/toolbelt/cmd/tb@v1.0.0-rc.3`.
- Adds `tb` to `PATH` through `CLAUDE_ENV_FILE`.
- Runs `pnpm install --frozen-lockfile` when the manifests changed.
- Sets `PAPRIKA_CHROMIUM=/opt/pw-browsers/chromium` when that browser exists.

The first run in a new container takes about 30 s while Go downloads the toolchain requested by toolbelt's `go.mod` and builds `tb`. Later runs check the existing binary and return in milliseconds.

### Local sessions

In a local session, the hook installs nothing. It accepts a `tb` binary whose module version matches the pinned version (a build from a toolbelt checkout has no module hash). Otherwise, it tells the agent the install command.

## Integrity

The hook verifies both the `tb` binary and the Go toolchain it downloads:

- It pins the version (`TB_VERSION`) alongside its module hash (`TB_SUM`, the `h1:` line from `sum.golang.org`).
- `go install` runs outside any module with checksum verification forced on: it sets `GOSUMDB=sum.golang.org` and clears `GOFLAGS`, `GONOSUMDB`, `GOPRIVATE`, and `GOINSECURE`, so the environment cannot turn verification off. Go verifies the toolchain it fetches (`GOTOOLCHAIN=auto`) the same way.
- After installing, the hook reads the module line embedded in the binary (`go version -m`) and fails if it is not `v1.0.0-rc.3` with that exact hash.

### Build metadata and cloud limitations

For a `go install` build, `tb version` prints the version alongside `commit: unknown` and `embed: unavailable (built without embednative)`. Because the cloud build has no native embedding engine, `tb graph search --mode semantic|hybrid` is unavailable there; lexical search, verify, guard, and mem work.

To see the installed module version and hash, run:

```sh
go version -m "$(command -v tb)"
```

## Bumping `tb`

1. Look up the module hash and take the line without `/go.mod`:

   ```sh
   curl -s https://sum.golang.org/lookup/github.com/leonardo-moraes360/toolbelt@<version>
   ```

2. Update `TB_VERSION` and `TB_SUM` together in `.claude/hooks/session-start.sh`, and update the version in `AGENTS.md`.
3. Test the hook locally:

   ```sh
   CLAUDE_CODE_REMOTE=true CLAUDE_ENV_FILE=/dev/null .claude/hooks/session-start.sh
   ```

## When `tb` still isn't available

If the hook fails (for example, if a network policy blocks `proxy.golang.org` or `sum.golang.org`), do not skip verification silently:

- Run the same checks by hand: `pnpm check` and the invariants from `.toolbelt/invariants.yaml`.
- Note in the pull request that `tb stack verify guard` did not run and explain why.
