🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0016-texto-no-servidor-alem-da-inter.md)

# ADR 0016: Server text beyond Inter: fonts on demand, shaping in Go

| Field | Value |
| --- | --- |
| Status | Accepted (maintainer's decision, 2026-12-03) |
| Date | 2026-12-03 |
| Backlog | PAP-A-122 |
| Existing code | `server/internal/core/textmetrics.go`, `server/internal/core/displaylist.go` (`TextGlyphRunOf`), `server/internal/server/webfonts.go`, `server/internal/render/`, `proto/render/v1/render.proto`, `crates/render/src/text.rs`, `crates/render/src/server.rs` |

## Context

Since the Docker image dropped Chromium (ADR 0012, PAP-A-089), `paprika-render` draws every screenshot and raster export. Right now it can only draw Inter:

- `TextGlyphRunOf` returns nothing unless the font face is Inter. The Go core breaks lines using Inter tables (`fontmetrics_data.go`) and sends `(code point, x)` pairs per line.
- The sidecar embeds the three Inter weights and maps code points to glyphs with its own charmap.
- Any other family, along with any script Inter does not cover (CJK, Arabic, Devanagari, Thai, Hangul, emoji), is omitted from the PNG and triggers a warning.

Running from source with a local Chromium still falls back to Chromium, while the Docker image has no browser.

Two relevant pieces are already in place:

- `webfonts.go` fetches and caches Google Fonts CSS and font files for the Chromium path, requesting WOFF2 files with a Chrome user agent.
- The core uses `estimate` (`FontAvg`) advances for any family other than Inter or monospace. Both cores (TS and Go) use these advances to size `hug` text boxes, while the canvas draws text in the DOM with the real browser font.

## Decision

On 2026-12-03, the maintainer chose to fetch fonts from Google Fonts on demand (cached in the data directory, with Noto as the script fallback) and to run text layout and shaping in the Go server. Go sends positioned glyphs to the sidecar, which does no shaping or line breaking.

### Fonts

A new `fonts` package (`server/internal/fonts`) resolves `(family, weight, style)` to a font file in this order:

1. A file under `PAPRIKA_FONT_DIRS`, a list of folders defaulting to `<data>/fonts/local` where offline installations can place TTF or OTF files.
2. The cache at `<data>/fonts/cache/<sha256>`.
3. Google Fonts `css2` fetched with a non-browser user agent, which returns plain TTF URLs on `fonts.gstatic.com`. It reuses the host allowlist, retry back-off, and `PAPRIKA_WEB_FONTS=off` switch from `webfonts.go`, and raises the per-file size limit to 32 MB for CJK fonts.

Inter keeps its embedded files (`server/internal/export/fonts`), so the default face works without network access.

When the requested face lacks a code point, fallback follows a fixed chain:

1. Inter.
2. The Noto family for the code point's script: Noto Sans JP, SC, TC, or KR based on the text's `lang` (defaulting to JP for Han), plus Noto Sans Arabic, Hebrew, Devanagari, Bengali, Thai, and other scripts.
3. Noto Color Emoji.

Because browsers fall back to OS fonts, CJK and emoji glyphs will not match the canvas pixel for pixel, though the PNG displays the right characters in a similar face. If a face cannot be loaded (offline install, unknown family, or file too large), the existing behavior remains: the text is omitted and a warning names the family.

### Layout and shaping

The Go server uses `github.com/go-text/typesetting` (a pure-Go HarfBuzz port that works with `CGO_ENABLED=0`) to itemize text by script, direction, and face (including bidi), shape each item, and break lines at the box width with real advances.

`TextGlyphRunOf` gains a path for non-Inter faces where each line becomes runs of `(font id, size, glyph id, x, y)`. Baseline placement keeps the rule measured against Chromium (line top + floor of half leading + ascent, on the device grid), using the ascent and descent of the run's face. The Inter path keeps its tables and golden tests unchanged.

Box sizes stay unchanged. Both cores keep sizing `hug` text with the shared tables (Inter, monospace, and `estimate`), so the canvas, the TS core, and the Go core agree on every box. Real advances only decide glyph positions and line breaks inside the box, as the browser does in the DOM. Moving `hug` sizing to real metrics requires loading the same font in the browser measurement path, which is out of scope here and tracked in PAP-A-133.

### Sidecar protocol

A new `LoadFont(LoadFontRequest{id, data})` RPC sends font data to the sidecar, using the file's SHA-256 hash as `id`. The Go client calls it once per font per sidecar process, outside `Render`, so large CJK files do not travel with every frame. The gRPC message limit for this call is raised to fit the file limit.

Text lines in `Render` gain a glyph-id form that identifies each font by `id`. If the sidecar has not loaded a referenced font, it responds with `NOT_FOUND` and the missing ids. The Go client loads those fonts and retries once, which also covers sidecar restarts.

The sidecar stores loaded fonts in a byte-bounded LRU cache (default 256 MB) and draws glyphs by id with vello, including color glyphs (COLR). Color formats that vello cannot draw still produce a warning.

## Consequences

- Screenshots, `export_image` raster formats, and `fit_to_reference` render text in any Google Fonts family and in the main scripts without Chromium.
- First use of a family requires network access. Offline installs can place font files in `PAPRIKA_FONT_DIRS`, and the warning points to that option.
- The Docker image size does not change. The data directory grows with the fonts used (a CJK file is 5 to 20 MB).
- Fixed-width text line breaks match the canvas when the server and browser use the same font file. For CJK and emoji, glyph shapes differ from the browser, while the rendered characters match.
- `hug` boxes for non-Inter text keep using estimated metrics until PAP-A-133 adds real measurement in both cores. Until then, fixed-width text may wrap into more or fewer lines than its box height holds, overflowing or leaving extra space just as it already does in the canvas.
- Rich-text runs that use other families are shaped per run.

## Plan

1. Build the `fonts` package to resolve, fetch, and cache fonts alongside local folders. Unit tests run against a fake HTTP server so CI never touches the network.
2. Add shaping to the Go core in `TextGlyphRunOf` for non-Inter faces behind a font provider interface, keeping network access out of the core. Cover line breaks, alignment, bidi, and the fallback chain with tests using Inter and a fixture OFL font.
3. Update the sidecar and Go client: add `LoadFont`, the glyph-id text form, and the font LRU to the sidecar; add load-and-retry logic to the Go client; and stop `PainterNotes` from warning on text the sidecar can now draw.
4. Add a parity gate with a fixture containing Roboto, a serif face, and a CJK line, rendered by Chromium and by `paprika-render`. The target is ≥ 0.99 on the Latin text and characters present on the CJK line. Then update the docs (Docker, MCP) and the backlog.

## Options not taken

### Embedding Noto in the image

Bundling Noto fonts would support scripts offline, at the cost of adding tens of MB to an image built to stay small.

### Shaping in the sidecar (`harfrust`)

Shaping in the sidecar would keep layout outside the core. The Go core could not reuse it when `hug` sizing moves to real metrics or for `ExportSVG`/PDF text, so two layouts of the same text would drift apart.
