🇺🇸 English | [🇧🇷 Português](../pt-BR/instalar.md)

# Install with Docker

Paprika runs on your own computer. The quickest way is Docker: one image holds the server, the canvas and the renderer, so nothing else has to be installed.

## What you need

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose (Docker Desktop includes both).
- Git, to download the code.

## Start Paprika

```bash
git clone https://github.com/leonardo-moraes360/paprika.git
cd paprika
docker compose up -d --build
```

The first build takes a few minutes. When it finishes, open **http://localhost:4777** in your browser. You'll see your workspaces; double-click one to open its canvas.

### Without building

Each release is also published as a ready image (signed, with its SBOM), so you can skip the build and Git:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:latest
```

How to check its signature, and the Docker Hub name: [published images](docker.md#published-images).

## Stop and start again

```bash
docker compose down   # stop
docker compose up -d  # start again
```

Your designs are kept in a Docker volume, so they survive restarts and upgrades.

## Update

Updating never touches your designs: they stay in the `paprika-data` volume (or in the SQLite file, from source), and a newer version migrates the database on its first start, after copying it to `<db>.v<from>-to-v<to>.<UTC time>.bak`.

From the Compose setup above:

```bash
cd paprika
git pull
docker compose up -d --build
```

From the published image, replace the container and keep the volume:

```bash
VERSION=1.0.0   # the version you are moving to
docker pull ghcr.io/leonardo-moraes360/paprika:$VERSION
docker rm -f paprika
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:$VERSION
```

From source: `git pull`, `pnpm install --frozen-lockfile`, `pnpm build` and start `server/bin/paprika serve` again ([run from source](development.md#run-from-source)).

### Be told when there is a new version

Paprika can tell you when a release comes out. It is **off** by default, so nothing leaves your machine until you turn it on: click the version at the bottom of the side menu (**Paprika 1.0.0**) and tick **Tell me when there is a new version**. Once on, the server asks GitHub for the newest release once a day (an anonymous request to the public releases API: no id, nothing about your workspaces), and a **New version** item appears in the side menu when there is one. It opens the steps above, with a ready prompt to paste into your agent, or the commands to run yourself. **Skip this version** hides it until the next one. Nothing is downloaded or installed on its own.

The server can decide for every browser: `PAPRIKA_UPDATE_CHECK=on` or `off` turns it on or off and locks the box in the app. A development build (`dev`) has no version to compare, so it never checks.

## Desktop app (preview)

Each release also attaches a desktop app to its [GitHub release](https://github.com/leonardo-moraes360/paprika/releases/latest): a `.deb` and an AppImage for Linux, a `.dmg` for Apple Silicon and one for Intel, and a Windows installer (`-setup.exe`, x64). It runs the same server in a window, with login on, and keeps its data in the app data folder (`~/.local/share/org.paprikaspice.desktop/` on Linux). The MCP address is written to `mcp-url.txt` in that folder (port 4777 when it is free).

It is a preview: the macOS and Windows builds are **not signed yet**, so macOS asks on the first open (right click › Open, or System Settings › Privacy & Security › Open Anyway) and Windows SmartScreen warns (More info › Run anyway). It has no updater, and screenshots and raster exports need the Docker image or a source build for now. Details: [`apps/desktop`](../../apps/desktop/README.md).

## Good to know

- Keep the port at **4777**. The server only accepts that port, as a protection against other websites talking to it.
- Paprika listens only on your own machine and has no login by default. An owner login with an encrypted database is an experimental option: `PAPRIKA_LOGIN=1 docker compose up -d`, then follow [first setup with login](docker.md#first-setup-with-login). Either way, don't expose it to a network you don't trust.
- Screenshots and image exports are drawn by Paprika's own renderer, which the image already includes; no browser is needed.

## Next steps

- [Connect your agent](connect-agent.md) so it can draw on the canvas.
- Backups, import and export, team mode and other ports: [Docker](docker.md).
- Prefer not to use Docker? [Run from source](development.md#run-from-source).
