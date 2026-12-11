[🇺🇸 English](../../en-US/adr/0011-grid-layout.md) | 🇧🇷 Português

# ADR 0011: Layout em grid nos frames

- Status: Aceito (escolha do mantenedor, 2026-11-30: opção A)
- Data: 2026-11-30
- Código: `packages/core` (`schema.ts`, `layout.ts`, `style.ts`, `exportTailwind.ts`, `svgExport.ts`, `ops.ts`), o porte Go em `server/internal/core`, `server/contract/mcp.json`, `apps/web` (seção de layout do inspector, alças de espaçamento)
- Backlog: A "Layout CSS Grid" (P2, levantado em 2026-11-28 para o estilo bento da seção Z)

## Contexto

Frames organizam seus filhos com `layout {mode: none | row | column, gap, padding, align, justify, wrap}`. O `nodeStyle` transforma isso em CSS flexbox para o canvas DOM e para os exports HTML, React, Tailwind e de frameworks. O `layout.ts` e o `layout.go` calculam as mesmas caixas para o `get_bounds`, para os exports SVG, PNG e PDF e para a display list do WASM/GPU.

Só com flexbox, um grid bento exige linhas e colunas aninhadas. Uma célula que ocupa duas linhas ou duas colunas só sai simulada com tamanhos fixos, motivo pelo qual a tabela de estilos da seção Z marca o bento como "sem células que se estendem".

### Escopo na `main` cafc4e6

- O `layout.ts` tem 618 linhas e o `layout.go` tem 1.145. Ambos rodam um único motor de flex (eixo principal, eixo cruzado, quebra de linha, `layoutGrow`, `fill`, `hug`).
- O `layout.mode` é lido pelo `nodeStyle`, pelos dois motores de layout, pelo export Tailwind, pelas regras de lint de layout, pela seção de layout do inspector e pelas alças de espaçamento do canvas.
- Todo renderizador fora do navegador usa as caixas calculadas pelo motor de layout, então os dois cores precisam calcular o grid exatamente como o navegador posiciona o CSS. Os testes e2e de export já comparam o HTML no Chromium com o `get_bounds`.

## Opções

| | A. `mode: "grid"` com trilhas e posicionamento (recomendada) | B. Só grid uniforme | C. Um tipo de nó grid separado |
|---|---|---|---|
| Modelo | `layout.mode: "grid"` com `columns` e `rows` como listas de trilhas, além de `columnGap` e `rowGap` (que caem no `gap`). O filho pode definir `gridColumn` e `gridRow` = `{start?, span?}`; filhos sem isso ocupam as células livres linha a linha | `layout.mode: "grid"` com `columns: <quantidade>` e trilhas iguais. O filho pode definir `span` em cada eixo | Um novo tipo de contêiner `grid`, com células próprias |
| Bento (células que se estendem) | Sim | Sim, mas todas as colunas têm a mesma largura | Sim |
| Tamanho das trilhas | px, `fr`, `hug` (o `auto` do CSS); por exemplo `[240, "1fr", "2fr"]` | Só `1fr` iguais | Próprio |
| CSS | `display: grid`, `grid-template-columns/rows`, `grid-column: <início> / span <n>` | `repeat(n, 1fr)` | Mapeamento novo |
| O que mexe | Um modo novo e dois campos no filho. O motor de flex continua igual, e os dois cores ganham um segundo motor para grid | Menos que a A, mas cresceria até virar a A depois e mudaria o formato dos campos | Tipo de nó novo: todas as chamadas de `isContainer`, os renderizadores, o sync e os schemas MCP (como na opção B do ADR 0010) |

## Decisão (opção A)

### Campos do frame

Estes campos valem apenas quando `layout.mode` é `"grid"`:

- `columns` e `rows`: listas de 1 a 24 trilhas. Cada trilha é um número em px, um token de comprimento `"$token"`, `"<n>fr"` ou `"hug"`. Quando `rows` fica de fora, repete `"hug"` para quantas linhas os filhos precisarem (o grid implícito do CSS com `grid-auto-rows: auto`).
- `columnGap` e `rowGap`: aceitam um comprimento ou um token, como o `gap`. Quando um deles fica de fora, vale o `gap`.
- `padding` e `align` mantêm o sentido atual; `align` posiciona o filho dentro da célula quando o filho não é `fill`.
- `justify` posiciona o grid inteiro quando as trilhas não preenchem o frame.
- `wrap` não se aplica.

### Campos do filho

Um filho pode definir `gridColumn` e `gridRow` como `{start?: linha começando em 1, span?: n ≥ 1}`. Sem `start`, o filho entra automaticamente linha a linha, pulando células ocupadas (`grid-auto-flow: row` do CSS, sem `dense`).

- `width` e `height` usam `"fill"` por padrão e esticam o filho na célula. Um número mantém esse tamanho dentro da célula.
- `layoutGrow` não se aplica.
- `layoutPositioning: "absolute"` deixa o filho fora do grid, como no flex.

### Motor de layout

O motor de grid segue o dimensionamento de trilhas do CSS Grid, limitado ao que esses campos permitem:

1. Resolver primeiro as trilhas fixas.
2. Medir as trilhas `hug` pelo conteúdo; um item que se estende por várias trilhas soma só o que falta, dividido por igual.
3. Distribuir o espaço restante entre as trilhas `fr`.

Escrevemos o algoritmo uma vez no `layout.ts`, portamos para o `layout.go` e conferimos contra o Chromium. A conferência usa layouts golden novos e um teste e2e que compara o `get_bounds` com as caixas do navegador numa prancha bento.

### Exports

- HTML e React geram `display: grid` e as propriedades de template.
- Tailwind gera `grid grid-cols-[…]` e `col-span-…` / `col-start-…`, com valores arbitrários para trilhas desiguais.
- SVG, PNG e PDF usam as caixas calculadas diretamente.
- A display list do WASM/GPU não precisa mudar porque recebe caixas prontas.

### Agentes e lint

`create_nodes` e `update_nodes` aceitam os campos novos de grid. O guia MCP ganha uma receita de bento, e o guia de estilos da seção Z passa o bento de "aproximação" para receita de verdade. Uma regra de lint avisa quando `start` + `span` de um filho passa das trilhas declaradas.

### Interface

A seção de layout do inspector ganha o modo "Grid" com trilhas e espaçamentos, e selecionar um filho num grid mostra coluna, linha e span. As alças de espaçamento no canvas mostram os espaçamentos de coluna e de linha. Seguindo a regra 6 do AGENTS, desenhamos essa interface antes com os componentes do guia da marca.

## Etapas se aceito

1. Core TS e Go: schema, motor, CSS, Tailwind, layouts golden e e2e de paridade contra o Chromium.
2. Guia MCP e guia de estilos (receita de bento) e a regra de lint.
3. Interface: desenhar a prancha e depois implementar o inspector e as alças de espaçamento.

## Consequências

- Não há migração: frames sem `mode: "grid"` continuam se organizando do mesmo jeito.
- O sync de time e o contrato do documento recebem campos novos nos frames existentes, evitando um novo tipo de contêiner.
- Construir um segundo motor de layout dá trabalho de verdade nos dois cores. Testes protegem a paridade com o Chromium desde a primeira etapa, do mesmo jeito que já fazem no motor de flex.
- Ficam de fora de propósito: áreas nomeadas (`grid-template-areas`), `minmax()`, o fluxo `dense` e subgrid. Cada recurso pode entrar depois sem mudar os campos acima.
