[🇺🇸 English](../../en-US/adr/0003-tailwind-css.md) | 🇧🇷 Português

# ADR 0003: Tailwind CSS na interface do app do canvas

> Nota (2026-11): o `web-legacy`, app descrito aqui, foi substituído pelo `apps/web` e removido da árvore. Os caminhos para ele abaixo são históricos e não existem mais.

| Campo | Detalhes |
| --- | --- |
| Status | Aceito, emendado pelo ADR 0005 e pelo [ADR 0009](0009-app-web-tanstack-ui-sdk.md) (2026-11-29: o `apps/web` liga o Preflight; o mundo do canvas e os testes de paridade mantêm o documento independente do CSS do app) |
| Data | 2026-11-21 (emendado em 2026-11-22) |
| Emendado por | [ADR 0005: componentes shadcn sobre o tema fechado do Paprika](0005-shadcn-ui.md). As restrições abaixo continuam valendo; aquele ADR define como uma biblioteca de componentes funciona dentro delas. |
| Código | `web-legacy/src/styles.css` (tema), `web-legacy/src/ui.ts` (listas de classes compartilhadas), `web-legacy/vite.config.ts` |

## Contexto

Duas folhas de estilo escritas à mão (`styles.css`, com 920 linhas, e `AgentCursors.css`) estilizavam a interface do `web-legacy` com nomes de classe globais. Elas cobriam a página de workspaces, a barra do topo, a toolbar, os painéis de camadas e páginas, o inspector, os painéis redimensionáveis, os overlays de seleção e os cursores de agentes. O mantenedor pediu para trocar as duas folhas pela versão mais recente do Tailwind CSS, mantendo o visual atual.

O canvas pinta o documento do usuário com os estilos inline do `nodeStyle`. Pela decisão 4 da arquitetura, essa renderização precisa bater com o export HTML e com o `render_screenshot`, que rodam sobre os padrões do navegador. Por isso, o CSS do app não pode vazar para os nós dentro de `.world`.

## Decisão

### Tailwind CSS v4 via `@tailwindcss/vite`

O app usa Tailwind CSS v4 (4.3.5) por meio de `@tailwindcss/vite`. Isso dispensa PostCSS e `tailwind.config.js`: o tema fica definido no próprio CSS com `@theme`, ao lado dos tokens da marca.

### Sem Preflight

O `styles.css` importa apenas `tailwindcss/theme.css` e `tailwindcss/utilities.css`, junto com as poucas regras de base que o app já tinha: fonte e cores da raiz, `box-sizing: border-box` e controles de formulário herdando a fonte.

Ativar o Preflight alteraria os padrões do navegador também dentro do canvas:

- `line-height: 1.5` no `html`
- `max-width: 100%` em imagens
- `display: block` em SVG
- margens zeradas em títulos e listas

Com essas mudanças, um documento renderizaria de forma diferente no canvas em comparação ao export HTML e ao `render_screenshot`. Sem o Preflight, os utilitários partem dos mesmos padrões que a folha antiga esperava.

### Tema fechado

`--color-*`, `--text-*`, `--radius-*` e `--breakpoint-*` são zerados e redefinidos a partir da marca "Estúdio noturno" (`docs/en-US/brand`), com tokens como `bg-panel`, `text-muted`, `border-line`, `bg-accent-soft` e `text-select`. A paleta padrão do Tailwind fica desativada, então um `bg-blue-500` perdido não compila.

- A fonte da raiz continua em 13px, por isso `--spacing` é `4px` em vez de `0.25rem` (mantendo a escala habitual: `p-3` = 12px).
- O breakpoint `wide` (901px) substitui a antiga media query `max-width: 900px` (`max-wide:hidden`).
- O tema é `static`, para que os overlays SVG e as cores dos agentes leiam `var(--color-select)` e outras variáveis do tema diretamente.

### Utilitários nos componentes e listas compartilhadas em `ui.ts`

Os componentes aplicam utilitários do Tailwind diretamente. Padrões repetidos (seção de painel, `h2`/`h3`, campo, botões secundários e barra do topo) ficam em `ui.ts` como strings de classe exportadas, compostas com `cx()`.

Valores por item, como largura dos painéis, matiz do bloco de um workspace e cor de um agente, continuam como variáveis CSS ou estilos inline, lidos por valores arbitrários como `bg-(--agent)`.

### Classes simples para ganchos de teste

A suíte E2E seleciona ganchos como `.workspace-card.is-active`, `.layer.is-selected`, `.page.is-active`, `.agent-pill`, `.world` e `aside.left`. Esses nomes continuam ao lado dos utilitários e não carregam estilos.

## Verificação

Uma sessão roteirizada capturou 18 screenshots contra o servidor Go antes e depois da migração. Todos os 18 bateram pixel a pixel, e a suíte E2E do canvas (`packages/e2e`) passa contra o servidor Go.

| Área | Estados cobertos |
| --- | --- |
| Workspaces | Visão geral no desktop, visão geral no celular, hover no card, formulário de novo workspace |
| Canvas | Canvas no desktop, canvas no celular, exemplo bezier, páginas |
| Seleção e camadas | Seleção, seleção múltipla, hover na camada |
| Painéis e edição | Hover no redimensionador, arraste do redimensionador, ferramenta ativa, renomear no lugar, edição de texto de forma |
| Agentes e revisão | Agente desenhando um diagrama (cursor e lista de agentes), problemas da revisão |

## Consequências

- Os estilos ficam junto da marcação, sem uma folha global para manter em sincronia com os nomes de classe.
- O CSS do bundle subiu de 14,7 kB para 24,4 kB (5,6 kB com gzip), quase tudo vindo de variáveis do tema e regras `@property`.
- O Tailwind envolve os estilos de hover em `@media (hover: hover)`, então eles não ficam presos depois de um toque em telas sensíveis ao toque. Essa é a única mudança de comportamento intencional; no desktop, a renderização continua idêntica.
- Quem contribui usa os nomes do tema em vez da paleta padrão do Tailwind ou das antigas variáveis `--bg`/`--panel`.
