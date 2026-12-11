🇺🇸 English | [🇧🇷 Português](../../pt-BR/adr/0006-site-astro.md)

# ADR 0006: Astro (static) for the site

- Status: Accepted
- Date: 2026-11-25
- Code: [`apps/site/`](../../../apps/site) (`astro.config.mjs`, `src/docs.config.ts`, `src/lib/`, `src/layouts/`)
- Board: [`docs/en-US/assets/boards/site`](../assets/boards/site) (drawn in Paprika before the code, by `apps/site/scripts/draw-docs.mjs` and `draw-landing.mjs`)

## Context

The site at paprika.js.org used to be a single 320-line Node script (`apps/site/scripts/build.mjs`). It rendered the landing page from a Paprika document and built every doc page from Markdown with `marked`.

That script worked at first, but every new requirement landed in the same file. The site still had several limitations:

- A flat list of 15 pages (10 docs in the repository were missing)
- No search and no table of contents
- A single theme with hard-coded colors
- No syntax highlighting

The new design adds a grouped sidebar, search, light and dark themes, and a home page for the docs.

## Decision

The site is now an [Astro](https://astro.build) project with static output (`output: "static"`, SSG), with no server and no client framework.

### Documentation pages

Docs stay in the repository's Markdown files with no frontmatter. `src/docs.config.ts` lists the groups and pages in both languages at the same positions.

`src/lib/markdown.ts` renders each file with `marked` and highlights code with Shiki, which Astro already depends on. Links between docs point to the generated pages, while other repository links open on GitHub. To add a page, put its Markdown in `docs/en-US` and `docs/pt-BR` and add one line to `docs.config.ts`.

### Landing page

The landing page is still a Paprika document (`design/landing.paprika.json`), rendered with `nodeStyle` from `@paprika/core` inside an Astro layout (`src/lib/landing.ts`). The design stays the source of truth, so the canvas, screenshots, and site paint it the same way.

### Search

Search uses [Pagefind](https://pagefind.app), which runs over `dist/` after `astro build`. It creates a static index per language from `<html lang>`, so search works on GitHub Pages without an external service or account.

### URLs

URLs do not change. Setting `build.format: "preserve"` keeps `/docs/canvas.html`, `/docs/pt-BR/…`, and the landing page at `/` and `/pt-BR/`. Because links are relative, the site also works under a sub-path.

### Why not Starlight

We chose not to use Starlight, Astro's docs theme. It includes search, a sidebar, and i18n out of the box, but it comes with its own look and requires frontmatter in every Markdown file. Using it would have meant fitting the drawn design into the theme.

## Consequences

- `pnpm --filter @paprika/site site:build` runs `astro build && pagefind --site dist`.
- `pnpm --filter @paprika/site dev` serves the site with hot reload.
- The project adds three pinned dependencies (`astro` 7.4.13, `pagefind` 1.6.0, and `shiki` 4.6.0) and removes `apps/site/scripts/build.mjs`.
- The site is still outside `pnpm build`; the Pages workflow builds it after changes reach `main`.
- The site stores the theme preference in `localStorage` (`paprika-theme`). When no preference is saved, the docs follow the system setting.
