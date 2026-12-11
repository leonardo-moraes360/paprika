[🇺🇸 English](../../en-US/adr/0010-frame-outline.md) | 🇧🇷 Português

# ADR 0010: Qualquer forma pode ter filhos por meio do contorno do frame

- Status: Aceito (escolha do mantenedor, 2026-11-29); etapas 1, 2 e 3 implementadas
- Data: 2026-11-29
- Código: `packages/core` (`schema.ts`, `style.ts`, `displayList.ts`, `shapeFrame.ts`, exports), o port em Go em `server/internal/core`, `server/contract/mcp.json`, `apps/web` (inspetor do frame)
- Backlog: PAP-A-069 (este ADR), PAP-A-067 (conversão de forma em frame, #254), PAP-A-107 item 1 (contorno do frame)

## Contexto

Só `frame`, `group` e `page` guardam `children`. Essa regra está no `isContainer` em `packages/core/src/schema.ts`, e o `server/internal/core` faz o mesmo. Quem desenha um `rect` ou uma `ellipse` e põe texto por cima precisa transformar a forma em frame.

O PAP-A-067 (#254) trouxe essa conversão, mas só para `rect` e `ellipse` circular. Três casos ficaram de fora:

1. A elipse que não é círculo. Como o `radius` do frame é em pixels, um oval viraria uma pílula.
2. A forma girada, a forma dentro de um pai com auto layout ou a forma dentro de uma instância.
3. O `path`.

### Escopo no código

Medido na `main` em `3502274`:

- O `isContainer` é chamado em 47 pontos de `packages/core/src` e em 45 de `server/internal/core`.
- Outras partes também supõem que só frames, grupos e páginas têm filhos: o canvas DOM (`apps/web`), o `displayList` e o `wasmPaintable` (WASM/GPU), os exports HTML/React/SVG, os schemas de nó do MCP, as fixtures e o golden do documento, e o sync do time (Loro).
- Não há um limite comum de profundidade de aninhamento. A busca de token em `style.ts` para em 8 níveis, e a importação de markup para em 200.

## Opções

| | A. Frame com contorno (escolhida) | B. Filhos em toda forma | C. Só ampliar a conversão |
|---|---|---|---|
| Modelo | Só frames, grupos e páginas mantêm `children`. O frame ganha `contour`: `rect` (padrão), `ellipse` ou `path` com `d`. Preenchimento, borda e recorte seguem esse contorno. | `rect`, `ellipse` e `path` também ganham `children`. | Sem mudança. |
| Elipse que não é círculo | `contour: "ellipse"` | Funciona direto | Continua recusada |
| Path com filhos | `contour: "path"` | Funciona direto | Continua recusado |
| Girada, em auto layout, em instância | Converte, mantendo a rotação e o lugar no fluxo; em instância, edite o componente | Funciona direto | Converte |
| O que muda | Um campo novo no frame em `nodeStyle`, `displayList`, `wasmPaintable`, exports, schema, docs do MCP e golden. Os ~92 usos de `isContainer` continuam iguais. | Os ~92 usos de `isContainer`, os dois renderizadores, exports, schemas do MCP, sync e fixtures | Só a conversão |
| PAP-A-107 (1), contorno do frame | Resolvido pelo mesmo campo | Ainda exige trabalho próprio | Sem solução |

## Decisão

Opção A.

### O campo `contour`

O frame recebe o campo opcional `frame.contour?: "rect" | "ellipse" | "path"`, com `rect` como padrão. O nome é `contour` porque `shape` já identifica o tipo de nó dos diagramas e `outline` já é o contorno no estilo do CSS disponível em qualquer nó. (Emenda de 2026-11-29, quando a primeira implementação encontrou esse conflito; o rascunho dizia `outline`.)

Com `"path"`, o frame também leva `contourPath {d, viewBox, fillRule}` (junto com `strokeCap` e `strokeJoin`, incluídos na etapa 2). O `viewBox` é esticado sobre a caixa do frame para que o contorno acompanhe a escala como num nó `path` (escolha do mantenedor em 2026-11-29, etapa 1c), enquanto o traço mantém a largura em px.

### Pintura, recorte e layout

Cada contorno pinta e recorta de um jeito:

- `rect` continua usando `radius`.
- `ellipse` usa `border-radius: 50%` no `nodeStyle` e uma elipse no `displayList`.
- `path` pinta o preenchimento e o traço como um `background-image` SVG esticado a 100% da caixa e recorta com um `mask-image` feito do mesmo path. (Emenda da etapa 1c: o `clip-path: path()` do CSS usa px e não escala.)

No export SVG, o contorno `path` desenha em um `<svg>` aninhado e recorta com um `<clipPath>` escalado para a caixa. Nesse tipo de contorno, os filhos pintam por cima do traço, sombra e gradiente conic são recusados e os valores de token ficam fixos na imagem. O `wasmPaintable` devolve `false` para ele até o renderizador WASM ficar igual ao DOM pixel a pixel, então até lá quem pinta é o DOM (regra 3 do AGENTS).

Auto layout e padding funcionam como num frame retangular. O contorno recorta o conteúdo sem mudar como ele flui.

### Conversão de forma em frame (PAP-A-067)

- `rect`, `ellipse` de qualquer proporção e `path` viram um frame com o `contour` correspondente.
- A conversão mantém a rotação e o lugar no fluxo do auto layout.
- Uma cópia dentro de instância continua recusada, com uma mensagem que diz para editar o componente.
- O `adopt` (trazer irmãos para dentro) continua recusado numa forma girada e num pai com auto layout, porque esses irmãos mudariam de lugar. Converter essas formas sem `adopt` funciona.
- O desfazer é exato: o `convert_to_shape` inverso leva `props` com o `viewBox` e o traço originais do path.

Na conversão de um `path`, o visual original é mantido (emenda da etapa 2):

- O `contourPath` recebe `d`, `fillRule`, `strokeCap` e `strokeJoin` do path (`contourPath` ganhou os dois últimos, round por padrão como no path), junto com o `viewBox` dele (ou a caixa quando não tem).
- Quando a proporção da caixa difere do `viewBox`, o `viewBox` é alargado para que o contorno esticado desenhe o path centralizado no mesmo lugar.
- O traço vira `center` (`outside` num path preenchido) e a largura é escalada para px. Uma largura em token que o `viewBox` escalaria é recusada.

### Limite de aninhamento

Todo contêiner segue um limite único de profundidade máxima: 64 níveis. O `applyOps` aplica esse limite nos dois cores, com um erro que diz o que fazer, e o guia do MCP documenta a regra.

### Agentes

O `create_nodes` aceita `rect`, `ellipse` ou `path` com `children` e cria direto um frame com o contorno correspondente. O resultado informa a troca, então o agente não precisa de um passo separado de conversão.

## Consequências

- A invariante do modelo continua valendo: só frames, grupos e páginas guardam filhos. O contrato do documento e o sync do time passam a lidar com um campo novo no frame, e os tipos de contêiner continuam iguais.
- Os exports HTML e React põem `border-radius` ou `clip-path` no elemento do frame. O export SVG usa um `<clipPath>`.
- Documentos antigos não precisam de migração, porque um frame sem `contour` continua sendo um retângulo.
- A opção B foi descartada porque mudaria cerca de 92 pontos nos dois cores e todos os renderizadores para chegar ao mesmo resultado.
- A opção C foi descartada porque deixa o oval, o path e o PAP-A-107 sem solução.

## Plano

Cada etapa entra em um PR próprio, com a etapa 1 dividida em três PRs.

### Etapa 1: core

- 1a: `contour: "ellipse"` no TS, no port em Go e no golden, com `nodeStyle`, export SVG, `displayList` e `wasmPaintable` (o frame oval e o conteúdo que ele recorta ficam no DOM), testes e a paridade DOM×WASM no E2E.
- 1b: o limite de profundidade de 64 níveis.
- 1c: `contour: "path"` com `contourPath {d, viewBox}` esticado sobre a caixa (escolha de 2026-11-29).

### Etapa 2: conversão e agentes

- A conversão de forma em frame e o atalho do `create_nodes`.
- Contrato do MCP, cenários em `packages/e2e/test/api.test.ts`, tabelas do MCP e documentação em EN e pt-BR.

### Etapa 3: interface

Desenhada antes no Paprika: um seletor de contorno no inspetor do frame, com desempenho medido antes e depois.

Emenda da etapa 3 (desenho aprovado em 2026-11-29, workspace "App · nova interface", página "PAP-A-069 · Contorno do frame"):

- Retângulo, Elipse e Path ficam em "Preenchimento e traço".
- Elipse esconde o controle de raio.
- Path mostra o contorno, tem a opção "trocar por path selecionado" no canvas e recusa o tipo cônico.
- O menu das camadas inclui "Converter em frame".
- Para trocar de contorno sem perder nada, o `contourPath` pode ficar guardado enquanto o `contour` é `rect` ou `ellipse` (só o `contour: "path"` o lê). O erro antigo "contourPath but its contour is not path" saiu dos dois cores.
