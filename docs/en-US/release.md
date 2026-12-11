🇺🇸 English | [🇧🇷 Português](../pt-BR/lancamento.md)

# Releases

Paprika is released by hand. Nothing tags, publishes or pushes an image on its own: a release is cut only after the maintainer says so explicitly, for that version.

## Versions

- Versions follow [Semantic Versioning](https://semver.org). The tag is `v<version>` (`v1.0.0`), and the version inside the build is the same number without the `v`.
- The binary takes its version at build time: `server.Version` in `server/internal/server/mcp.go` is `"dev"` unless the build passes `-ldflags "-X github.com/leonardo-moraes360/paprika/server/internal/server.Version=<version>"`. `paprika --version` prints it, and the MCP `initialize` answer reports it as `serverInfo.version`.
- The Docker image takes it from the `VERSION` build argument, which sets both the binary's version and the `org.opencontainers.image.version` label (`docs/en-US/docker.md`). An image build that does not pass it (`docker compose up --build`) takes the `version` of the root [`package.json`](../../package.json) with `+src` appended (`0.2.0+src`), so the [new version notice](install.md#be-told-when-there-is-a-new-version) can compare it with the releases (build metadata does not count in the comparison). `pnpm build` and every other build say `dev`, which never checks.
- [`CHANGELOG.md`](../../CHANGELOG.md) keeps an **Unreleased** section that every user-visible change adds to. Cutting a release turns it into the version's section.

## Before the cut

Run the whole list on the commit you are going to tag. A step that fails stops the release until it is fixed.

1. **The gate is closed.** Every item that the backlog's priority order puts before the release is done (for 1.0.0: the [1.0 gate](backlog.md#priority-order-10-gate-2026-12-09); for v0.1.0 it was the [v0.1.0 gate](backlog.md#priority-order-reconciled-2026-11-28)).
2. **A release PR.** Open one PR that moves the **Unreleased** section of `CHANGELOG.md` (and [its pt-BR copy](../pt-BR/CHANGELOG.md)) to `## <version> - <date>` and sets the `version` of every `package.json` to it (`release-image.yml` refuses a tag whose root `package.json` says otherwise). Put the `ci:full` label on it before the last push, so CI runs every job instead of the ones the change selects ([CI](ci.md)). It merges only green.
3. **The full local check.** `pnpm check` on that commit, on a clean checkout (`pnpm install --frozen-lockfile`).
4. **GPU parity on a real GPU.** Build the WASM renderer and the app first (`pnpm --filter ./apps/web build:wasm`, then `pnpm build`; the run fails without them), then `pnpm test:gpu` on a machine with a hardware WebGPU adapter and a headed browser (CI has neither). No scene may end `gpu-divergent`. How to run it and read the report: [GPU parity run](research/gpu-parity-2026-11-28/README.md).
5. **Performance.** `pnpm test:perf`: no budget with `enforce: true` may fail ([performance](performance.md)).
6. **The image.** Build the image with the version and check what it reports:

   ```bash
   VERSION=1.0.0   # the version you are cutting
   docker build \
     --build-arg VERSION=$VERSION \
     --build-arg REVISION=$(git rev-parse HEAD) \
     --build-arg CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
     -t paprika:$VERSION .
   docker run --rm --no-healthcheck paprika:$VERSION --version        # prints the version, not "dev"
   .github/scripts/docker-smoke.sh paprika:$VERSION                   # the same smoke test as CI
   ```

7. **The maintainer's ok.** Ask for it with the list above and its results. Without an explicit yes for this version, stop here.

## The cut

```bash
VERSION=1.0.0                     # the version you are cutting
git fetch origin main
git switch --detach origin/main   # the merge commit of the release PR
git tag -a v$VERSION -m "Paprika $VERSION"
git push origin v$VERSION
```

Then create the GitHub release from that tag, with the version's section of `CHANGELOG.md` as its notes. Pushing the tag starts [`release-image.yml`](../../.github/workflows/release-image.yml), which builds the image from the tag, smoke-tests it and publishes it to GHCR and Docker Hub, signed and with its SBOM ([published images](docker.md#published-images)). Check that the run is green and that the tags it lists in its summary are there before announcing the release. A tag that was cut before the workflow existed (v0.1.0) is published by hand: **Actions → Release image → Run workflow** with the tag and **dry run** off.

The desktop app (preview, [ADR 0017](adr/0017-desktop-app-tauri.md) accepted) has its own workflow, [`release-desktop.yml`](../../.github/workflows/release-desktop.yml), which runs only at a release: on the release PR (the one that changes the root `package.json` version) and on the tag. It builds the Linux `.deb` and AppImage, a macOS `.dmg` for Apple Silicon and one for Intel, and a Windows installer (NSIS `-setup.exe`, x64), all with the release version. Each one is smoke-tested on its own system (Linux under Xvfb; a fresh install waits for the first setup, the bundled server reports the version, killing the app leaves no server behind) and kept, with `SHA256SUMS`, as a workflow artifact per platform. The macOS and Windows builds are **not signed yet** (PAP-A-141): macOS asks on the first open (right click › Open, or System Settings › Privacy & Security › Open Anyway; the app carries an ad-hoc signature so it runs on Apple Silicon) and Windows SmartScreen warns (More info › Run anyway). Say so in the release notes. It publishes nothing: download the artifact from the tag's run and attach the files to the GitHub release. Between releases, package locally with `pnpm desktop:package` (needs Go, Rust and the WebKitGTK headers, see `apps/desktop/README.md`).

## After the cut

- Add an empty **Unreleased** section back to the top of both changelogs in the next PR.
- If something is wrong with a release, fix it in a new patch version. A tag is never moved or reused.
