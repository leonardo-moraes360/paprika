🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0016-texto-no-servidor-alem-da-inter.md)

# ADR 0016: Server text beyond Inter: fonts on demand, shaping in Go

- **Status:** Accepted (maintainer's decision, 2026-12-03)
- **Date:** 2026-12-03
- **Backlog:** PAP-A-122
- **Code today:** `server/internal/core/textmetrics.go`, `server/internal/core/displaylist.go` (`TextGlyphRunOf`), `server/internal/server/webfonts.go`, `server/internal/render/`, `proto/render/v1/render.proto`, `crates/render/src/text.rs`, `crates/render/src/server.rs`

## Context

Since the Docker image dropped Chromium (ADR 0012, PAP-A-089), `paprika-render` draws every screenshot and raster export.
It can only draw Inter:

- `TextGlyphRunOf` returns nothing unless the face is Inter.
  - The Go core breaks lines with Inter tables (`fontmetrics_data.go`).
  - It sends `(code point, x)` pairs per line.
- The sidecar embeds the three Inter weights and maps code points to glyphs with its own charmap.
- Any other family, and any script Inter does not cover (CJK, Arabic, Devanagari, Thai, Hangul, emoji), is left out of the PNG. A warning says so.

Running from source with a local Chromium still falls back to Chromium, but the image has no browser.

Two pieces already exist:

- `webfonts.go` fetches and caches Google Fonts CSS and font files for the Chromium path. Those are WOFF2 files, with a Chrome user agent.
- The core uses `estimate` (`FontAvg`) advances for any family other than Inter or monospace.
  - Both cores (TS and Go) use these advances to size `hug` text boxes.
  - The canvas draws the text in the DOM, with the real browser font.

## Decision

The maintainer chose, on 2026-12-03:

- **Fonts come from Google Fonts on demand**, cached in the data directory, with Noto as the fallback for scripts.
- **The Go server lays out and shapes the text** and sends positioned glyphs to the sidecar.

The sidecar does no shaping and no line breaking.

### Fonts

- A new `fonts` package (`server/internal/fonts`) resolves `(family, weight, style)` to a font file, in this order:
  1. A file under `PAPRIKA_FONT_DIRS`, a list of folders. It defaults to `<data>/fonts/local` and lets an offline install drop TTF/OTF files.
  2. The cache `<data>/fonts/cache/<sha256>`.
  3. Google Fonts `css2` fetched with a non-browser user agent, which returns plain TTF URLs on `fonts.gstatic.com`.
     - It uses the same host allowlist, retry back-off and `PAPRIKA_WEB_FONTS=off` switch as `webfonts.go`.
     - The size limit per file rises to 32 MB, for CJK.
- Inter keeps its embedded files (`server/internal/export/fonts`), so the default face needs no network.
- Fallback for code points the requested face lacks follows a fixed chain:
  1. Inter.
  2. The Noto family for the code point's script: Noto Sans JP, SC, TC or KR by the text's `lang` (default JP for Han), Noto Sans Arabic, Hebrew, Devanagari, Bengali, Thai, and so on.
  3. Noto Color Emoji.

  The browser falls back to OS fonts, so CJK and emoji glyphs will not match the canvas pixel for pixel. The PNG has the right characters in a similar face instead of nothing.
- A face that cannot be loaded (offline, unknown family, file too large) keeps today's behaviour: the text is left out and a warning names the family.

### Layout and shaping

- `github.com/go-text/typesetting` (pure Go, a HarfBuzz port; works with `CGO_ENABLED=0`) does three things:
  - itemizes the text by script, direction and face (bidi included);
  - shapes each item;
  - breaks lines at the box width with the real advances.
- `TextGlyphRunOf` gains a path for non-Inter faces:
  - Each line becomes runs of `(font id, size, glyph id, x, y)`.
  - The baseline rule stays the one measured against Chromium (line top + floor of half leading + ascent, on the device grid), with the ascent and descent of the run's face.
- **Box sizes do not change.** Both cores keep sizing `hug` text with the shared tables (Inter, monospace, `estimate`), so the canvas, the TS core and the Go core agree on every box. Real advances only decide the glyph positions and the line breaks inside the box, which is what the browser does in the DOM.
  - Moving `hug` sizing to real metrics needs the same font in the browser measure.
  - That is out of scope; it is PAP-A-133.
- The Inter path keeps its tables and its golden tests unchanged.

### Sidecar protocol

- A new RPC, `LoadFont(LoadFontRequest{id, data})`:
  - `id` is the SHA-256 of the file.
  - It is called once per font per sidecar process.
  - It is not part of `Render`, so a large CJK file does not travel with every frame. The gRPC message limit for this call is raised to fit the file limit.
- `Render` text lines gain a glyph-id form that names the font by `id`.
  - The sidecar answers `NOT_FOUND` with the missing ids when it has not loaded one.
  - The Go client loads the fonts and retries once, which also covers a sidecar restart.
- The sidecar keeps fonts in an LRU bounded by bytes (default 256 MB).
- It draws glyphs by id with vello, color glyphs (COLR) included. A color format vello cannot draw stays a warning.

## Consequences

- Screenshots, `export_image` raster formats and `fit_to_reference` show text in any Google Fonts family and in the main scripts without Chromium.
- First use of a family needs network. Offline installs add files to `PAPRIKA_FONT_DIRS`, and the warning says so.
- The image size does not change. The data directory grows with the fonts used (a CJK file is 5 to 20 MB).
- Line breaks of fixed-width text match the canvas when the server and the browser use the same file. CJK and emoji differ in glyph shape, not in which characters show.
- `hug` boxes for non-Inter text keep the estimate. A follow-up backlog item, PAP-A-133, covers real measurement in both cores.
  - Until then, a fixed-width text may break into more or fewer lines than its box height holds.
  - It then overflows or leaves room, as it already does in the canvas.
- Rich-text runs with other families shape per run.

## Plan

1. **Fonts package:** resolve, fetch and cache, plus local folders. Unit tests run against a fake HTTP server; nothing touches the network in CI.
2. **Shaping in the Go core:** `TextGlyphRunOf` for non-Inter faces, behind a font provider interface, so the core keeps no network. Tests with Inter and a fixture OFL font cover line breaks, alignment, bidi and the fallback chain.
3. **Sidecar:**
   - `LoadFont`, the glyph-id text form and the font LRU.
   - In the Go client: load and retry.
   - `PainterNotes` stops warning for text it can now draw.
4. **Parity gate:** a fixture with Roboto, a serif and a CJK line, rendered by Chromium and by `paprika-render`. The target is ≥ 0.99 on the Latin text and characters present on the CJK line. Then the docs (Docker, MCP) and the backlog.

## Options not taken

- **Noto embedded in the image:** offline scripts, but tens of MB more in an image built to be small.
- **Shaping in the sidecar (`harfrust`):** shaping would live outside the core. The Go core could not reuse it for the later move of `hug` sizing to real metrics, nor for `ExportSVG`/PDF text, so two layouts of the same text would drift apart.
