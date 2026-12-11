# Docker

The `Dockerfile` at the root builds everything Paprika needs into one image: the Go server (MCP over HTTP and stdio, HTTP/WS API, SQLite), the web app (`apps/web`, with Tailwind) and the Rust/WASM renderer (`crates/render`), plus two sidecars: `paprika-render`, which draws `render_screenshot` and the raster exports without a browser ([ADR 0012](adr/0012-server-render-without-chromium.md)), and the team sync sidecar `paprika-sync` (`crates/sync`). There is no Chrome in it. Nothing else has to be installed on the host.

Português: [docs/pt-BR/docker.md](../pt-BR/docker.md).

## Run

```bash
docker build -t paprika .
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data paprika
# canvas: http://localhost:4777   ·   MCP: http://localhost:4777/mcp
```

Or with Compose (same settings plus the hardening below, in `compose.yaml`):

```bash
docker compose up -d --build
```

Connect an agent exactly as with a local server: `claude mcp add --transport http paprika http://localhost:4777/mcp`.

### Run it hardened

The image is built to run with a read-only root file system and no privileges. `compose.yaml` already does this; with `docker run` it is:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  --read-only --tmpfs /tmp:size=256m,mode=1777 \
  --cap-drop=ALL --security-opt no-new-privileges \
  --memory 2g --pids-limit 512 \
  paprika
```

- **Writable paths: two.** `/data` (the volume: database, tokens, undo history, team key) and `/tmp` (the private Unix socket of `paprika-render`). Everything else is read-only, and the binaries are `0555`.
- **No capabilities.** The server binds port 4777 (above 1024), so nothing needs one. `--cap-drop=ALL` leaves `CapEff`/`CapBnd` at zero.
- **Non-root.** `USER 65532:65532` (numeric, so Kubernetes `runAsNonRoot` can verify it). A bind mount for `/data` must belong to that uid: `chown 65532:65532 ./data`. A named volume is created with the right owner.
- **Memory and processes.** With an empty database, the server uses about 12 MiB. It holds the active workspace in memory, plus the two workspaces read most recently (by a tab or an agent); one left alone for five minutes goes back to the database. A workspace costs much more in memory than on disk: one with 15,000 nodes (2.8 MB of JSON) takes about 75 MiB of Go heap with its undo history. `render_screenshot` starts `paprika-render` on first use and keeps it; it holds one pixmap per screenshot (4 bytes per pixel, so 7.7 MB for a 1600x1200 frame) while it draws. That is why the examples allow 2 GiB and 512 pids. In a container, the server gives the Go heap a soft limit of 60% of the memory limit, so the garbage collector works harder before the kernel would kill it. `GOMEMLIMIT` overrides that limit. Past 80% of it, the server logs a warning, at most every ten minutes.
- **No shell, no package manager.** The image has no `sh`, `apt`, `curl` or `tar` (its base is distroless `static`). To look inside a running container use `docker cp` / `docker export`; to debug the data, mount the volume in a throwaway container of your own. Do not add a shell to the image for it.
- **Stop.** `docker stop` sends `SIGTERM`; the server shuts down by itself (exit code 0, well under a second).
- **Health.** `HEALTHCHECK` calls `/app/healthcheck`, a small static client of `GET /api/health` (there is no `curl` to call). It checks port 4777; if you move the server (`--port 5000`), set `-e PAPRIKA_HEALTH_PORT=5000` (in Compose, `healthcheck.test: ["CMD", "/app/healthcheck", "5000"]` also works). For one-shot commands (`mcp`, `import`, `export`) pass `--no-healthcheck`.

### Team mode

`compose.team.yaml` turns on the peer-to-peer team sync ([team-sync.md](team-sync.md)) on top of `compose.yaml`:

```bash
PAPRIKA_TEAM_NAME=Ana docker compose -f compose.yaml -f compose.team.yaml up -d --build
```

- **Name.** `PAPRIKA_TEAM_NAME` is how the other members see you (default `paprika`).
- **Key.** The key, the team file, invites and the operation log live in `/data/paprika.team/`, in the same volume as the database, so they survive `docker rm` and upgrades. Back up the volume: losing the key means being invited again.
- **Network.** The Iroh endpoint binds UDP `4778` in the container. From Docker's NAT, peers still reach each other through relays; uncomment the `4778:4778/udp` port in `compose.team.yaml` for direct connections. Only keys on the team's allowlist are accepted, but that port is open to whoever can reach the host.
- **Sidecar.** `paprika-sync` is at `/app/paprika-sync`. If the server says it cannot find it in the image, the image is broken or custom.
- **Back to local.** `docker compose up -d` (without the second file) starts the server without `--team`; the team data stays in the volume.

### Federation (opt-in)

`compose.yaml` passes `PAPRIKA_FEDERATION_LISTEN`, `PAPRIKA_FEDERATION_URL` and `PAPRIKA_FEDERATION` to the server, and has an optional `federation-proxy` service (Caddy, `caddy:2.11.9-alpine` pinned by digest) that runs only with `--profile federation` and puts TLS in front of the federation listener (TCP 4778 inside the network, never published on the host; the team's UDP 4778 is another socket). Nothing federates until `docker compose exec paprika /app/paprika federation consent`. Steps and risks: [federation](federation.md).

It also passes `PAPRIKA_EXPLORE` and `PAPRIKA_EXPLORE_BOOTSTRAP` (Explore, off until `paprika explore consent`), and has an optional `explore-node` service, only with `--profile explore-node`: a standing Explore node (`paprika-sync --explore --node`) from the same image, UDP 4779 published, its own volume, no database and no API. Build the image first (`docker compose build`). See [explore](explore.md#running-a-standing-node).

### Data, port, exposure

- **Data.** The SQLite database is `/data/paprika.db` inside the container (`PAPRIKA_DB`); `/data` is a volume, so documents, tokens and the undo/redo history survive `docker rm` and image upgrades. Back it up with `paprika export` (below) or by copying the volume.
- **Port.** Keep the host port at **4777**. The server only accepts requests whose `Host`/`Origin` is `localhost:4777`, `127.0.0.1:4777` or `[::1]:4777` (its DNS-rebinding protection: a web page you visit cannot make your browser talk to a Paprika on another name), so `-p 8080:4777` answers `403`. To use another port, change both sides and the server's: `-p 127.0.0.1:5000:5000 paprika serve --host 0.0.0.0 --port 5000` (and the health check, above).
- **Exposure.** Inside the container the server binds `0.0.0.0` (it has to, for Docker's port forwarding). The image sets `PAPRIKA_BIND_INTERNAL=1` so `serve` knows that bind is internal and does not ask for a token. Publish it on the host's loopback (`127.0.0.1:4777:4777`, as above); before publishing it anywhere else, set `PAPRIKA_TOKEN` ([mcp](mcp.md#connecting-an-agent)), because the server cannot see how Docker publishes the port.
- **Variables.** `PAPRIKA_DB` (`/data/paprika.db`), `PAPRIKA_WEB_ROOT` (`/app/web`), `PAPRIKA_SYNC` (`/app/paprika-sync` is found next to the binary), `PAPRIKA_RENDER` (`/app/paprika-render`, found the same way). `PAPRIKA_TOKEN` (empty by default; `compose.yaml` passes it through, and the old `PAPRIKA_MCP_TOKEN` too) makes `/api`, `/ws`, `/mcp` and the app require it: agents send `Authorization: Bearer <token>`, a browser opens `http://localhost:4777/?token=<token>` once ([mcp](mcp.md#connecting-an-agent)). `PAPRIKA_UPDATE_CHECK` (`on`/`off`, unset by default) turns the new version notice on or off for every browser and locks the choice in the app ([update](install.md#update)); `PAPRIKA_INSTALL=docker` is set by the image so the notice shows the Docker steps.

## Import, export and stdio

The image's entrypoint is the `paprika` CLI, so every command works with the same volume:

```bash
# import a .paprika.json into the volume's database
docker run --rm -i --no-healthcheck -v paprika-data:/data paprika import /dev/stdin < packages/e2e/fixtures/demo.paprika.json
# export the active workspace (stdout)
docker run --rm --no-healthcheck -v paprika-data:/data paprika export > design.paprika.json
# list workspaces
docker run --rm --no-healthcheck -v paprika-data:/data paprika list
```

For agents that only speak stdio:

```json
{
  "mcpServers": {
    "paprika": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "--no-healthcheck", "--read-only", "--cap-drop=ALL", "-v", "paprika-data:/data", "paprika", "mcp", "--no-ui"]
    }
  }
}
```

Stop the HTTP container first if both would write to the same volume at once.

### Importing files by path

The MCP tools that read an image or a sprite from a path (`import_image`, `import_sprite`, `compare_reference`, `analyze_image`, `render_screenshot` with `compare`) read it on the server's disk, and the container does not see the host's files. `compose.yaml` mounts `./import` (next to `compose.yaml`) as `/import`, read-only, and sets `PAPRIKA_IMPORT_DIRS=/import:/data`, so:

```bash
mkdir -p import && cp ~/art/hero.aseprite import/
# then ask the agent to import /import/hero.aseprite
```

`PAPRIKA_IMPORT_HOST=/some/folder docker compose up -d` mounts another host folder there instead, and `PAPRIKA_IMPORT_DIRS` (a `:`-separated list of container paths) replaces the allowed folders. A path that does not exist, or one outside those folders, is refused with an error that lists them. With `docker run`, add `-v "$PWD/import:/import:ro" -e PAPRIKA_IMPORT_DIRS=/import:/data`. A data URL works without any of this, up to 3,500,000 bytes.

### Backups

`paprika backup` runs next to the server, in the same container, and writes into the volume (with Compose, `docker compose exec paprika /app/paprika backup …`):

```bash
docker exec paprika /app/paprika backup --to /data/backups
# without login, keep the key somewhere else: without it the backups do not open
docker exec paprika /app/paprika backup export-key > paprika-backup-key.txt
docker cp paprika:/data/backups ./paprika-backups
```

With login on (`PAPRIKA_LOGIN=1`), skip the key file: the backup opens with the password or a recovery code, `docker run --rm -it --no-healthcheck -v paprika-new:/data -v "$PWD/paprika-backups:/in:ro" paprika restore /in/<file>.paprika-backup` asks for it. Without login, restore into a fresh volume passing the key on stdin (`--key -`), since the container's user cannot read a 0600 file of yours:

```bash
docker run --rm -i --no-healthcheck -v paprika-new:/data -v "$PWD/paprika-backups:/in:ro" \
  paprika restore /in/<file>.paprika-backup --key - < paprika-backup-key.txt
```

For a scheduled backup out of the machine, give the container a destination and the bucket's credentials; the server backs up once a day (`serve --backup-every` changes it):

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  -e PAPRIKA_BACKUP_TO=s3://my-bucket/paprika \
  -e PAPRIKA_BACKUP_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com \
  -e PAPRIKA_BACKUP_S3_ACCESS_KEY_ID=<id> -e PAPRIKA_BACKUP_S3_SECRET_ACCESS_KEY=<secret> \
  paprika
curl -s http://127.0.0.1:4777/api/backup/status
```

Format, retention, the S3 variables and the checks are in [the server README](../../server/README.md#backups).

### First setup with login

Turn login on with `PAPRIKA_LOGIN=1 docker compose up -d` (`compose.yaml` passes it through; with `docker run`, add `-e PAPRIKA_LOGIN=1`). With login on, the first setup is reserved for a browser on the same computer as the server. Behind Docker's port mapping the server sees your browser coming from the bridge (`172.x`), not from loopback, so the page asks you to set it up from the terminal. Ask the container for a one-time link and open it:

```sh
docker compose exec paprika /app/paprika setup-link
# or: docker exec <container> /app/paprika setup-link
```

The command talks to the server over the container's own loopback, so only someone who can run commands in the container gets a link. The link works once and lasts 10 minutes, asking for another one cancels the previous one, and nothing secret goes to the log. Opening it reserves the setup for that browser for the usual 30 minutes. With a different host port, pass `--open http://localhost:<port>` so the printed link points at it.

### Unattended start with login

With login on, a restarted container comes up locked until someone types the password. For a server that must come back alone, write a key file once, after the first setup in the browser, into a folder outside the volume that belongs to the container's user, and mount it read-only:

```bash
mkdir paprika-key && sudo chown 65532:65532 paprika-key
docker run --rm -it --no-healthcheck -v paprika-data:/data -v "$PWD/paprika-key:/out" paprika key-file --out /out/paprika.key
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  -e PAPRIKA_LOGIN=1 -e PAPRIKA_KEY_FILE=/run/paprika.key \
  -v "$PWD/paprika-key/paprika.key:/run/paprika.key:ro" \
  paprika
```

The server refuses the file if other users can read it or if the instance was never set up. Whoever reads it opens the data, so keep it out of the backups; to revoke it, delete it and restart. See [SECURITY.md](../../SECURITY.md#threat-model-and-scope) and [the server README](../../server/README.md#login-experimental).

## Screenshots without a browser

`render_screenshot` (both renderers), `/api/screenshot`, `export_image` in PNG, JPEG, WebP and AVIF, `compare_reference` and `fit_to_reference` are drawn by `paprika-render` from a display list the Go core builds ([ADR 0012](adr/0012-server-render-without-chromium.md)). The result has `painter: "paprika-render"`. It matches Chrome at 0.997 or more on every fixture board. What it does not draw, `warnings` names, grouped by rule:

- **Text in other fonts** ([ADR 0016](adr/0016-server-text-beyond-inter.md)).
  - **How it is drawn.** Text in a family other than Inter is drawn with that family's font file, fetched from Google Fonts the first time it is used and cached in `/data/fonts/cache`. Characters the family lacks fall back to Inter and then to the Noto family of their script: CJK (Japanese by default), Arabic, Hebrew, Indic scripts, Thai and so on. Emoji use Noto Color Emoji.
  - **Generic names.** `serif` uses Noto Serif and `monospace` uses Noto Sans Mono.
  - **Offline.** Put TTF or OTF files in `/data/fonts/local`, or in the folders listed in `PAPRIKA_FONT_DIRS`. They are matched by the family name inside the file. `PAPRIKA_WEB_FONTS=off` stops the downloads.
  - **What `warnings` names.** A family that could not be loaded, with the reason and the folder to use, and characters no font covers (drawn as empty boxes).
  - **Not drawn yet.** Rich runs and links are still left out.
  - **Box sizes.** They keep the estimate the canvas uses (PAP-A-133).
- **Color filters.** `saturate`, `grayscale`, `brightness`, `sepia`, `invert` and `hue-rotate` (in `filter` or `backdropFilter`) are drawn without their effect; the blur is kept.
- **A few shapes.** A backdrop filter on an ellipse or a path, and remote, GIF and SVG images.

`render_screenshot` with `renderer: "wasm"` is drawn by `paprika-render` too; capturing the real canvas in a browser, and `import_html` with `computed: true`, need a Chromium, which the image does not have (and, with no libc, cannot run). Running Paprika from source with Chromium installed (`PAPRIKA_CHROMIUM`), those work, a screenshot that has nodes the sidecar does not draw goes back to Chrome by itself, and `PAPRIKA_PAINTER=chromium` sends every screenshot there.

## Targets

One image, on distroless `static-debian13:nonroot`. `--target slim` still builds it, for scripts that pass that name; `runtime` is the default. Its size is in the "Image sizes" step of the CI `docker` job (the old image with Chrome was 354 MB / 162 MB).

It runs as uid/gid 65532, like the images before it, so an existing volume keeps working.

Labels (`org.opencontainers.image.source`, `.licenses`, `.version`, `.revision`, `.created`) come from build arguments: `docker build --build-arg VERSION=1.2.3 --build-arg REVISION=$(git rev-parse HEAD) .` (Compose reads `PAPRIKA_VERSION` and `PAPRIKA_REVISION`). `VERSION` also sets the binary's version (`paprika --version`, MCP `serverInfo.version`); without it the label says `dev` and the binary takes the root `package.json` version with `+src` (`0.2.0+src`), which the [new version notice](install.md#be-told-when-there-is-a-new-version) compares with the releases. Cutting a release: [releases](release.md).

## Published images

Each release is published by [`release-image.yml`](../../.github/workflows/release-image.yml) to the GitHub Container Registry and to Docker Hub, for linux/amd64 and linux/arm64 under the same tags (`docker pull` picks the machine's one):

| Registry | Image |
| --- | --- |
| GHCR | `ghcr.io/leonardo-moraes360/paprika` |
| Docker Hub | the repository variable `DOCKERHUB_IMAGE` (`<namespace>/paprika`) |

Tags: the version (`0.1.0`) always; `<major>.<minor>` (`0.1`), `<major>` (from 1.0 on) and `latest` only when the release is stable and the newest one, so a patch on an older line or a pre-release never moves them. Run a published image instead of building one:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:1.0.0
```

What the workflow does, in order: builds the image from the tag with `VERSION`, `REVISION` and `CREATED` (the tag's commit time) set; checks that `paprika --version` prints the version; runs the CI smoke test ([CI](#ci)); does the same for the arm64 build, run under QEMU; pushes both platforms as one image index with a BuildKit **SBOM** (SPDX) and **provenance** (`mode=max`) attached; checks that every tag points to the pushed digest; **signs** the digest in each registry with cosign (`--recursive`: the index and each platform's image), keyless (Sigstore: the certificate names this workflow and the tag, no key is stored); **attests** the SBOM of each platform with the same signature; verifies both; and keeps `sbom-amd64.spdx.json`, `sbom-arm64.spdx.json` (and `sbom.spdx.json`, the amd64 one under its old name), `digests.txt` and `SHA256SUMS` as a workflow artifact. The digest (`sha256:…`) is the image's checksum: pull and run by digest to get exactly what was signed.

Verify a published image before running it:

```bash
IMAGE=ghcr.io/leonardo-moraes360/paprika@sha256:<digest>   # or :<version>
ID='^https://github.com/leonardo-moraes360/paprika/.github/workflows/release-image.yml@refs/(tags/v.+|heads/main)$'
cosign verify "$IMAGE" \
  --certificate-identity-regexp "$ID" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
cosign verify-attestation "$IMAGE" --type spdxjson \
  --certificate-identity-regexp "$ID" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  | jq -r '.payload' | base64 -d | jq '.predicate.packages | length'   # the SBOM's package count
docker buildx imagetools inspect "$IMAGE" --format '{{ json .SBOM }}'   # the SBOM BuildKit attached
docker buildx imagetools inspect "$IMAGE" --format '{{ json .Provenance }}'
```

It runs when a `v*` tag is pushed (the cut in [releases](release.md)), and by hand from the Actions tab (**Release image → Run workflow**) for a tag that already exists, with **dry run** on by default (build and smoke test, nothing pushed). Nothing else publishes an image.

One-time setup in the repository settings:

- **Secrets and variables → Actions → Variables:** `DOCKERHUB_IMAGE` = `<namespace>/paprika`. Without it the workflow publishes to GHCR only and says so in a warning.
- **Secrets:** `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (a Docker Hub personal access token with *Read & Write* on that repository; not the password).
- GHCR needs nothing: the job's `GITHUB_TOKEN` pushes. After the first push, set the package to **Public** in the package settings (GHCR creates it private), so it can be pulled without logging in.

`cosign-release` in the workflow is not an action, so Dependabot does not bump it: update it by hand with the installer.

Both platforms come from one build on an amd64 runner, with no emulation: every stage that compiles runs on the build machine (`--platform=$BUILDPLATFORM`) and cross-compiles to the target (PAP-A-200). See [how the image is built](#how-the-image-is-built).

## How the image is built

`# syntax=docker/dockerfile:1`, BuildKit, for `linux/amd64` and `linux/arm64` (`docker buildx build --platform linux/amd64,linux/arm64 .`). Every stage that compiles runs on the build machine and cross-compiles: the WASM and the web app do not depend on the target, Go builds with `GOARCH=$TARGETARCH`, and the Rust sidecars build for `<arch>-unknown-linux-musl`, with the Debian cross gcc (`gcc-<arch>-linux-gnu`) as linker and C compiler (for `ring`) when the target differs from the build machine. The last stage only copies, so no stage needs QEMU. `wasm-bindgen` runs on the build machine, so it has one checksum-pinned download per build architecture. The stages are independent, so the Rust, Go and Node builds run in parallel; each splits "dependencies" from "our code" so an edit to a source file rebuilds only the last step:

1. **wasm** (`rust`): `cargo build --release --target wasm32-unknown-unknown` + `wasm-bindgen` (release binary, checksum-pinned, same version and checksum as `.github/actions/setup-rust-wasm`). Dependencies compile first against an empty crate (a layer keyed by `Cargo.toml`/`Cargo.lock`/`.cargo/config.toml`, which turns on WASM SIMD), then the crate itself. The stage fails if `WASM_BINDGEN_VERSION` differs from the `=` pin in `crates/render/Cargo.toml`.
2. **sync** (`rust` + `musl-tools`, or the cross gcc): the sidecar `paprika-sync`, a static musl binary with symbols stripped and build paths remapped (through cargo's environment, not `Cargo.toml`), same dependency split.
   **render** (`rust` + `musl-tools`, or the cross gcc): the render sidecar `paprika-render` (`--features server`), built the same way; `build.rs` compiles `proto/render/v1/render.proto` with `protox`, so no `protoc` is needed.
3. **web** (`node`, pnpm from `packageManager`, checked): `pnpm install --frozen-lockfile --ignore-scripts --filter @paprika/web...` with the pnpm store in a cache mount, then `packages/core` build and `vite build` with the WASM from stage 1 copied to `apps/web/src/wasm`. It checks that `dist/client/_shell.html` and a `.wasm` exist.
4. **server** (`golang`): modules in one layer, the compiled third-party packages in the next (their list comes from `go list -deps`), then the server itself; `CGO_ENABLED=0 -tags nodynamic -trimpath -ldflags "-s -w"` (`modernc.org/sqlite` is pure Go; webp/avif stay on WASM so purego does not pull libc). A cache mount seeded from that layer keeps local rebuilds at a few seconds. The **healthcheck** client is a small program written out in the same Dockerfile.
5. **slim** / **runtime** (distroless `static`): binary at `/app/paprika` (and `/app/paprika-sync` next to it, found by `serve --team`, and `/app/paprika-render`), canvas at `/app/web` (`PAPRIKA_WEB_ROOT`).

`.dockerignore` is an allowlist: the build context only carries what the stages copy (tests, test fixtures and the other apps stay out, so editing them never invalidates a layer). The context is 5.6 MB.

Base images and downloads are pinned: every `FROM` is `name:tag@sha256:digest`; `wasm-bindgen` and pnpm (the npm tarball) are `ADD --checksum`.

## Keeping the pins up to date

- **Base image digests.** Dependabot (`docker` ecosystem in `.github/dependabot.yml`) updates the tag and the digest in the `FROM` lines together. By hand: `docker buildx imagetools inspect <image>:<tag> --format '{{.Manifest.Digest}}'`, then replace the `@sha256:` part.
- **Overriding a base** (a mirror, an internal registry, a CA injected for a proxy): the name to override is the full pinned reference: `docker buildx build --build-context rust:1.100-slim-trixie@sha256:<digest>=docker-image://<other> .`
- **wasm-bindgen.** `wasm-bindgen = "=…"` in `crates/render/Cargo.toml` → `WASM_BINDGEN_VERSION` and its checksums in the `wasm-bindgen-tgz-amd64` and `wasm-bindgen-tgz-arm64` stages, and the x86_64 one in `.github/actions/setup-rust-wasm` (the build checks the first two against each other; Dependabot ignores that crate).
- **pnpm.** `packageManager` in `package.json` → `PNPM_VERSION` and the checksum in the `pnpm-tgz` stage (the build fails if the version differs; the checksum is `curl -sL https://registry.npmjs.org/pnpm/-/pnpm-<version>.tgz | sha256sum`).
- **Go.** The `golang:` tag must be at least the `go` line of `server/go.mod` (`GOTOOLCHAIN=local` stops the toolchain from downloading another one).
- **Node.** The `node:` tag follows the `engines` floor and what CI uses.

## CI

The `docker` job of `.github/workflows/ci.yml` lints the `Dockerfile` with hadolint, builds the image with a layer cache in the GitHub Actions cache, and runs `.github/scripts/docker-smoke.sh` against it. The smoke test runs the image hardened (`--read-only --cap-drop=ALL --security-opt no-new-privileges`, memory and pid limits) and checks: numeric non-root user, no shell, the `HEALTHCHECK` turning healthy, no capabilities left, the canvas and WASM asset served, foreign `Host` refused, MCP `initialize` + `tools/list` + `create_nodes` + `render_screenshot` (drawn by `paprika-render`, with no warnings) + `export_image` over `/mcp`, `/app/paprika-sync` present and `0555`, the database surviving a container restart, team mode (sidecar up, key kept on the volume) and a clean `docker stop` in under 8 seconds. Then it builds the arm64 image and runs the same smoke test on it under QEMU, with `SLOW=10` (ten times the waits). It runs when the PR touches the `Dockerfile`, `.dockerignore`, `compose.yaml`, or anything that goes into the image (`server/`, `apps/web/`, `crates/render/`, `crates/sync/`, `packages/core/`), plus on full runs. See [ci.md](ci.md).

Run the same checks locally (the port must be 4777):

```bash
docker build -t paprika:dev . && .github/scripts/docker-smoke.sh paprika:dev
```
