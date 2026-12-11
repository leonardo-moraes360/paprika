[🇺🇸 English](../../en-US/adr/0006-astro-site.md) | 🇧🇷 Português

# ADR 0006: Astro (estático) para o site

- Status: Aceito
- Data: 2026-11-25
- Código: [`apps/site/`](../../../apps/site) (`astro.config.mjs`, `src/docs.config.ts`, `src/lib/`, `src/layouts/`)
- Board: [`docs/en-US/assets/boards/site`](../../en-US/assets/boards/site) (desenhado no Paprika antes do código, por `apps/site/scripts/draw-docs.mjs` e `draw-landing.mjs`)

## Contexto

O site em paprika.js.org era gerado por um único script Node de 320 linhas (`apps/site/scripts/build.mjs`). Ele renderizava a landing page a partir de um documento do Paprika e convertia cada página da documentação de Markdown com o `marked`.

Esse script funcionou no início, mas toda necessidade nova caía no mesmo arquivo. O site ainda tinha várias limitações:

- Lista plana de 15 páginas (10 docs do repositório ficavam de fora)
- Sem busca e sem sumário
- Um único tema, com cores fixas
- Sem realce de sintaxe

O novo desenho traz uma sidebar agrupada, busca, temas claro e escuro e uma página inicial para as docs.

## Decisão

O site passa a ser um projeto [Astro](https://astro.build) com saída estática (`output: "static"`, SSG), sem servidor e sem framework no cliente.

### Páginas de documentação

As docs continuam no Markdown do repositório, sem frontmatter. O arquivo `src/docs.config.ts` lista os grupos e as páginas nos dois idiomas, nas mesmas posições.

O `src/lib/markdown.ts` renderiza cada arquivo com o `marked` e destaca o código com o Shiki, que já é dependência do Astro. Links entre docs apontam para as páginas geradas, enquanto outros links do repositório abrem no GitHub. Para adicionar uma página, coloque o Markdown em `docs/en-US` e `docs/pt-BR` e inclua uma linha em `docs.config.ts`.

### Landing page

A landing page continua sendo um documento do Paprika (`design/landing.paprika.json`), renderizado com o `nodeStyle` do `@paprika/core` dentro de um layout Astro (`src/lib/landing.ts`). O desenho segue como fonte da verdade, então canvas, screenshots e site pintam a página do mesmo jeito.

### Busca

A busca usa o [Pagefind](https://pagefind.app), executado sobre `dist/` depois do `astro build`. Ele gera um índice estático por idioma a partir de `<html lang>`, então a busca funciona no GitHub Pages sem serviço externo nem conta.

### URLs

As URLs não mudam. A opção `build.format: "preserve"` mantém `/docs/canvas.html`, `/docs/pt-BR/…` e a landing page em `/` e `/pt-BR/`. Como os links são relativos, o site também funciona em um sub-caminho.

### Por que não usar Starlight

Decidimos não adotar o Starlight, tema de documentação do Astro. Ele já traz busca, sidebar e i18n prontos, mas impõe visual próprio e exige frontmatter em cada arquivo Markdown. Usá-lo exigiria encaixar o nosso desenho no tema.

## Consequências

- `pnpm --filter @paprika/site site:build` roda `astro build && pagefind --site dist`.
- `pnpm --filter @paprika/site dev` serve o site com recarga automática.
- O projeto adiciona três dependências fixadas (`astro` 7.4.13, `pagefind` 1.6.0 e `shiki` 4.6.0) e remove `apps/site/scripts/build.mjs`.
- O site continua fora do `pnpm build`; o workflow do Pages gera o site depois que as mudanças chegam à `main`.
- O site salva a preferência de tema no `localStorage` (`paprika-theme`). Sem preferência salva, as docs seguem a configuração do sistema.
