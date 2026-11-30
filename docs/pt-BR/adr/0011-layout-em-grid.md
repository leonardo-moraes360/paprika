[🇺🇸 English](../../en-US/adr/0011-grid-layout.md) | 🇧🇷 Português

# ADR 0011: Layout em grid nos frames

- **Status:** Proposto (2026-11-30), aguardando a escolha do mantenedor
- **Data:** 2026-11-30
- **Código:** `packages/core` (`schema.ts`, `layout.ts`, `style.ts`, `exportTailwind.ts`, `svgExport.ts`, `ops.ts`), o porte Go em `server/internal/core`, `server/contract/mcp.json`, `apps/web` (seção de layout do inspector, alças de espaçamento)
- **Backlog:** A "Layout CSS Grid" (P2, levantado em 2026-11-28 para o estilo bento da seção Z)

## Contexto

O frame organiza os filhos com `layout {mode: none | row | column, gap, padding, align, justify, wrap}`. O `nodeStyle` transforma isso em flexbox para o canvas DOM e para os exports HTML, React, Tailwind e de frameworks. O `layout.ts` (e o `layout.go`) calcula as mesmas caixas para o `get_bounds`, para os exports SVG, PNG e PDF e para a display list do WASM/GPU. Hoje um grid bento precisa ser montado com linhas e colunas aninhadas, e uma célula que ocupa duas linhas ou duas colunas só sai com tamanhos fixos. A tabela de estilos da seção Z marca o bento como "sem células que se estendem".

Escopo medido na `main` cafc4e6:

- O `layout.ts` tem 618 linhas e o `layout.go` tem 1.145. Os dois têm um único motor de flex (eixo principal, eixo cruzado, quebra de linha, `layoutGrow`, `fill`, `hug`).
- O `layout.mode` é lido no `nodeStyle`, nos dois motores de layout, no export Tailwind, nas regras de lint de layout, na seção de layout do inspector e nas alças de espaçamento do canvas.
- Todos os renderizadores que não são o navegador usam as caixas do motor de layout. Por isso, o grid novo tem de ser calculado nos dois cores exatamente como o navegador posiciona o CSS. Os testes e2e de export já comparam o HTML no Chromium com o `get_bounds`.

## Opções

| | A. `mode: "grid"` com trilhas e posicionamento (recomendada) | B. Só grid uniforme | C. Um tipo de nó grid separado |
|---|---|---|---|
| Modelo | `layout.mode: "grid"` com `columns` e `rows` como listas de trilhas, e `columnGap` / `rowGap` (que caem no `gap`). O filho pode ter `gridColumn` / `gridRow` = `{start?, span?}`; os filhos sem isso ocupam as células livres linha a linha | `layout.mode: "grid"` com `columns: <quantidade>` e trilhas iguais. O filho pode ter `span` em cada eixo | Um tipo de contêiner `grid` novo, com células próprias |
| Bento (células que se estendem) | Sim | Sim, mas todas as colunas têm a mesma largura | Sim |
| Tamanho das trilhas | px, `fr`, `hug` (o `auto` do CSS); por exemplo `[240, "1fr", "2fr"]` | Só `1fr` iguais | Próprio |
| CSS | `display: grid`, `grid-template-columns/rows`, `grid-column: <início> / span <n>` | `repeat(n, 1fr)` | Mapeamento novo |
| O que mexe | Um modo novo e dois campos no filho. O motor de flex continua igual, e o grid ganha um segundo motor nos dois cores | Menos que a A, mas cresceria até virar a A depois, mudando o formato dos campos | Tipo de nó novo: todas as chamadas de `isContainer`, os renderizadores, o sync e os schemas MCP (como a opção B do ADR 0010) |

## Proposta (opção A)

- **Campos do frame** (só com `mode: "grid"`):
  - `columns` e `rows`: listas de 1 a 24 trilhas. Cada trilha é um número em px ou um token de comprimento `"$token"`, `"<n>fr"` ou `"hug"`. Quando `rows` fica de fora, repete `"hug"` para quantas linhas os filhos precisarem (o grid implícito do CSS com `grid-auto-rows: auto`).
  - `columnGap` e `rowGap` aceitam um comprimento ou um token, como o `gap`. Quando um deles fica de fora, vale o `gap`.
  - `padding` e `align` mantêm o sentido. O `align` posiciona o filho dentro da célula quando o filho não é `fill`. O `justify` posiciona o grid inteiro quando as trilhas não enchem o frame. O `wrap` não se aplica.
- **Campos do filho:** `gridColumn` e `gridRow` = `{start?: linha começando em 1, span?: n ≥ 1}`. O filho sem `start` é posicionado automaticamente, linha a linha, pulando as células ocupadas (`grid-auto-flow: row` do CSS, sem `dense`). `width`/`height` como `"fill"` esticam o filho na célula, e esse é o padrão. Um número mantém esse tamanho dentro da célula. O `layoutGrow` não se aplica. `layoutPositioning: "absolute"` deixa o filho fora do grid, como no flex.
- **Motor:** o dimensionamento de trilhas do CSS Grid, limitado ao que os campos permitem. Primeiro as trilhas fixas, depois as trilhas `hug` medidas pelo conteúdo (um item que se estende soma só o que falta, dividido por igual), e por fim as trilhas `fr` dividem o que sobra. O algoritmo é escrito uma vez no `layout.ts`, portado para o `layout.go` e conferido contra o Chromium. A conferência usa layouts golden novos e um teste e2e que compara o `get_bounds` com as caixas do navegador numa prancha bento.
- **Exports:**
  - HTML e React: `display: grid` e as propriedades de template.
  - Tailwind: `grid grid-cols-[…]` e `col-span-…` / `col-start-…`, com valores arbitrários para trilhas desiguais.
  - SVG, PNG e PDF usam as caixas calculadas.
  - A display list do WASM/GPU não muda, porque recebe caixas.
- **Agentes:** `create_nodes` e `update_nodes` aceitam os campos novos. O guia MCP ganha uma receita de bento, e o guia de estilos da seção Z passa o bento de "aproximação" para receita de verdade. Uma regra de lint avisa quando o `start` + `span` de um filho passa das trilhas declaradas.
- **Interface:** a seção de layout do inspector ganha o modo "Grid" com as trilhas e os espaçamentos, e um filho selecionado num grid mostra a coluna/linha e o span. As alças de espaçamento no canvas mostram os espaçamentos de coluna e de linha. Isso é desenhado antes (regra 6 do AGENTS), com os componentes do guia da marca.

## Etapas se aceito

1. Core TS e Go: schema, motor, CSS, Tailwind, layouts golden e e2e de paridade contra o Chromium.
2. Guia MCP e guia de estilos (receita de bento), regra de lint.
3. Interface: desenhar a prancha e depois implementar o inspector e as alças.

## Consequências

- Não há migração: um frame sem `mode: "grid"` se organiza como hoje.
- O sync de time e o contrato do documento veem campos novos, não um novo tipo de contêiner.
- O segundo motor é trabalho de verdade nos dois cores. A paridade com o Chromium é protegida por testes desde a primeira etapa, do mesmo jeito que o motor de flex.
- Ficam de fora de propósito: áreas nomeadas (`grid-template-areas`), `minmax()`, o fluxo `dense` e o subgrid. Cada um pode entrar depois sem mudar os campos acima.
