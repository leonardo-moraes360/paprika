🇺🇸 English | [🇧🇷 Português](docs/pt-BR/CHANGELOG.md)

# Changelog

Every user-visible change goes into **Unreleased**. A release turns that section into `## <version> - <date>` ([releases](docs/en-US/release.md)). Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

- `render_screenshot` fetches the fonts a design names from Google Fonts (only the weights and character subsets the text uses) and caches them next to the database, so a screenshot in Noto Sans KR, Lobster or any other Google family no longer falls back to the built-in fonts, and Korean text is no longer blank in Docker. A font that Google Fonts does not have, or that cannot be fetched offline, falls back and is listed in the result's `warnings`. `PAPRIKA_WEB_FONTS=off` turns it off.
- `/mcp` can require a token: with `PAPRIKA_MCP_TOKEN` set, a request without `Authorization: Bearer <token>` gets 401. It is off by default, and the startup log warns when the server listens beyond localhost or runs with `--team` without one. `compose.yaml` passes the variable through.
- The MCP server now speaks protocol 2026-07-28 next to the earlier versions, on HTTP and stdio. A 2026-07-28 client works without `initialize` and without a session: `server/discover`, `tools/list` and `tools/call` carry the version and client in `_meta`, and the headers are checked against the body. Earlier clients keep `initialize` as before. In both eras, an unknown tool is now a protocol error (`-32602`) instead of a tool result with `isError`, and an unsupported version answers `-32022` with the supported list. A batch with a version header is refused (batches left the spec in 2025-06-18), `2024-10-07` is gone from the list (it was never a spec version), and the server no longer announces `tools.listChanged`, which it never sent.
- The server no longer keeps every workspace it has read in memory. It keeps the active one and the two read most recently, and one left alone for five minutes goes back to the database. Before, memory grew with each workspace a tab or an agent opened, until the container ran out (six workspaces of 15,000 nodes: 445 MiB of heap before, 315 MiB now, and no longer growing). In a container, the server also gives the Go heap a soft limit of 60% of the memory limit (`GOMEMLIMIT` overrides it), and logs a warning past 80% of it. `compose.yaml` now allows 2 GiB.
- The frame inspector has a **Contour** picker (Rectangle, Ellipse, Path) in "Fill and border". Ellipse hides the radius, which is kept. Path shows a preview of the outline, its segment count and fill rule. It also has **Replace with selected path…**: click a path on the canvas to copy its outline into the frame, fitted to the frame and in one undo step; the path stays where it was, and Esc cancels. On a path contour the conic gradient cannot be picked. Switching between contours keeps the path outline, so going back to Path restores it, and `contourPath` may now stay stored while `contour` is `rect` or `ellipse`. The layers menu has **Convert to frame** for a rectangle, an oval or a path (disabled on a copy inside an instance).
- Any ellipse and any path can now become a frame that holds content: `convert_to_frame` gives an oval `contour: "ellipse"` and a path `contour: "path"`, keeping the rotation, the place in an auto-layout flow and the look, and undo restores the shape exactly. An agent can also give `children` to a `rect`, `ellipse` or `path` in `create_nodes`: it is created as a frame with that contour and the result says so. A path contour now keeps the path's stroke caps and joins (`strokeCap`, `strokeJoin`, round by default).
- A frame can take any outline: `contour: "path"` with `contourPath {d, viewBox}` paints, strokes and clips the frame as that path, stretched over its box, in the canvas, the screenshot and every export. The outline scales with the frame and the stroke keeps its width. A shadow or a conic gradient is not supported on it yet.
- Nesting is limited to 64 levels for every container (frame, group, page) in both the canvas and the server: a write that puts a node deeper is refused with a message that names the node and how to fix it. A document that is already deeper still opens and accepts writes that do not make it deeper.
- A frame can be an oval: `contour: "ellipse"` paints, strokes and clips the frame as the ellipse inscribed in its box, in the canvas, the screenshot and every export, so text and other content can sit inside a non-circular ellipse.
- Editing a component master no longer sends the whole document to every open tab: the instance copies keep their place, so the tabs get only the copies that changed (384 KB instead of 5.9 MB on a document with 1,000 instances), and the server write is about 20% faster.

## 0.1.0 - 2026-11-29

The first release. What it brings:

- **A canvas in the browser** (`http://localhost:4777`): workspaces in an overview with folders and covers, pages, frames with auto layout, shapes, text, images, paths with bezier editing, components and instances, design tokens with theme modes, and a shared undo history with the agents.
- **An MCP server built in** (HTTP at `/mcp` and stdio): 71 tools to read, draw, check and export a design, every one with MCP annotations. Agents see each other and the person live on the canvas, and the person can point at the canvas to ask an agent for a change.
- **Checks and exports:** `lint_design` (contrast, overflow, tokens, small text and more), `render_screenshot`, export to PNG, JPEG, WebP, AVIF, PDF and SVG, and code export to HTML, React, Tailwind, CSS Modules, Angular and Svelte.
- **Local data:** one Go binary with SQLite; `.paprika.json` files in and out with `paprika import` and `paprika export`.
- **Renderers:** the DOM by default, and an optional Rust/WASM renderer (WebGPU, with a CPU fallback) checked pixel by pixel against the DOM.
- **Team mode** (`paprika serve --team`): peer-to-peer sync between the machines of a team.
- **Docker images:** `runtime` (with Chrome for screenshots) and `slim`.
- **Interface in English and Brazilian Portuguese.**
