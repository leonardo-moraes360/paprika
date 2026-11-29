[🇺🇸 English](../../en-US/adr/0010-frame-outline.md) | 🇧🇷 Português

# ADR 0010: Qualquer forma pode ter filhos por meio do contorno do frame

- **Status:** Aceito (escolha do mantenedor, 2026-11-29); etapas 1, 2 e 3 implementadas
- **Data:** 2026-11-29
- **Código:** `packages/core` (`schema.ts`, `style.ts`, `displayList.ts`, `shapeFrame.ts`, exports), o port em Go em `server/internal/core`, `server/contract/mcp.json`, `apps/web` (inspetor do frame)
- **Backlog:** PAP-A-069 (este ADR), PAP-A-067 (conversão de forma em frame, #254), PAP-A-107 item 1 (contorno do frame)

## Contexto

Só `frame`, `group` e `page` guardam `children`: é o que diz o `isContainer` em `packages/core/src/schema.ts`, e o `server/internal/core` segue a mesma regra. Quem desenha um `rect` ou uma `ellipse` e põe texto por cima precisa transformar a forma em frame. O PAP-A-067 (#254) trouxe essa conversão, mas só para `rect` e para `ellipse` circular. Ficam de fora:

1. A elipse que não é círculo. O `radius` do frame é em pixels, então um oval viraria uma pílula.
2. A forma girada, a forma dentro de um pai com auto layout e a forma dentro de uma instância.
3. O `path`.

Escopo medido na `main` 3502274:

- O `isContainer` é chamado em 47 lugares de `packages/core/src` e em 45 de `server/internal/core`.
- Outras partes também supõem que só frames, grupos e páginas têm filhos: o canvas DOM (`apps/web`), o `displayList` e o `wasmPaintable` (WASM/GPU), os exports HTML/React/SVG, os schemas de nó do MCP, as fixtures e o golden do documento e o sync do time (Loro).
- Não existe um limite comum de profundidade de aninhamento. A busca de token em `style.ts` para em 8 níveis, e a importação de markup para em 200.

## Opções

| | A. Frame com contorno (escolhida) | B. Filhos em toda forma | C. Só ampliar a conversão |
|---|---|---|---|
| Modelo | Só frames, grupos e páginas mantêm `children`. O frame ganha `contour`: `rect` (o padrão), `ellipse` ou `path` com `d`. Preenchimento, borda e recorte seguem esse contorno. | `rect`, `ellipse` e `path` também ganham `children`. | Sem mudança. |
| Elipse que não é círculo | `contour: "ellipse"` | Funciona direto | Continua recusada |
| Path com filhos | `contour: "path"` | Funciona direto | Continua recusado |
| Girada, em auto layout, em instância | Converte, mantendo a rotação e o lugar no fluxo; em instância, edite o componente | Funciona direto | Converte |
| O que muda | Um campo novo no frame: `nodeStyle`, `displayList` e `wasmPaintable`, exports, schema, docs do MCP, golden. Os ~92 usos de `isContainer` continuam como estão | Os ~92 usos de `isContainer`, os dois renderizadores, exports, schemas do MCP, sync e fixtures | Só a conversão |
| PAP-A-107 (1), o contorno do frame | Resolvido pelo mesmo campo | Ainda pede trabalho próprio | Não resolve |

## Decisão

Opção A.

- **O campo:** `frame.contour?: "rect" | "ellipse" | "path"`, com `rect` como padrão. O nome é `contour` porque `shape` já é o tipo de nó dos diagramas e `outline` já é o contorno no estilo do CSS que todo nó pode ter (emenda de 2026-11-29, quando a primeira implementação achou esse conflito; o rascunho dizia `outline`). Com `"path"`, o frame também leva `contourPath {d, viewBox, fillRule}`. O `viewBox` é esticado sobre a caixa do frame, então o contorno acompanha a escala do frame como num nó `path` (escolha do mantenedor em 2026-11-29, etapa 1c), e o traço mantém a largura em px.
- **Como cada contorno é pintado e recortado:**
  - `rect` continua usando o `radius`.
  - `ellipse` usa `border-radius: 50%` no `nodeStyle` e uma elipse no `displayList`.
  - `path` pinta o preenchimento e o traço como um `background-image` SVG esticado a 100% da caixa e recorta com um `mask-image` feito do mesmo path (emenda da etapa 1c: o `clip-path: path()` do CSS usa px e não escala). O export SVG desenha o path num `<svg>` aninhado e recorta com um `<clipPath>` que escala o path para a caixa. Os filhos pintam por cima do traço, sombra e gradiente conic são recusados no contorno path, e os valores de token ficam fixos na imagem. O `wasmPaintable` devolve false para ele até o renderizador WASM ficar igual ao DOM pixel a pixel, então até lá quem pinta é o DOM (regra 3 do AGENTS).
- **Layout:** auto layout e padding funcionam como num frame retangular. O contorno recorta o conteúdo, mas não muda como ele flui.
- **Conversão (PAP-A-067):**
  - `rect`, `ellipse` de qualquer proporção e `path` viram um frame com o `contour` correspondente.
  - A rotação e o lugar no fluxo do auto layout são mantidos.
  - Uma cópia dentro de instância continua recusada, com uma mensagem que diz para editar o componente.
  - Um path mantém o visual (emenda da etapa 2): o `contourPath` do frame recebe `d`, `fillRule`, `strokeCap` e `strokeJoin` do path (então o `contourPath` ganhou os dois últimos, round por padrão como no path) e o `viewBox` dele, ou a caixa quando não tem. Quando a proporção da caixa é outra, o `viewBox` é alargado para o contorno esticado desenhar o path centralizado onde estava. O traço vira `center` (`outside` num path preenchido) e a largura é escalada para px; uma largura em token que o `viewBox` escalaria é recusada.
  - O desfazer é exato: o `convert_to_shape` inverso leva `props` com o `viewBox` e o traço originais do path.
  - O `adopt` (trazer irmãos para dentro) continua recusado numa forma girada e num pai com auto layout, porque esses irmãos mudariam de lugar. Converter essa forma sem `adopt` funciona.
- **Limite de aninhamento:** uma profundidade máxima única para todo contêiner, 64 níveis. O `applyOps` aplica o limite nos dois cores, com um erro que diz o que fazer, e o guia do MCP documenta.
- **Agentes:** o `create_nodes` aceita `rect`, `ellipse` ou `path` com `children` e cria um frame com o contorno correspondente. O resultado informa a troca, então o agente não precisa de um passo de conversão à parte.

## Consequências

- **O modelo:** a invariante continua valendo: só frames, grupos e páginas guardam filhos. O contrato do documento e o sync do time veem um campo novo, não um novo tipo de contêiner.
- **Exports:** HTML e React põem `border-radius` ou `clip-path` no elemento do frame. O SVG usa um `<clipPath>`.
- **Documentos antigos:** não precisam de migração, porque um frame sem `contour` é retangular, como hoje.
- **Por que não a B:** ela mudaria cerca de 92 pontos nos dois cores e todos os renderizadores para chegar ao mesmo resultado.
- **Por que não a C:** ela deixa o oval, o path e o PAP-A-107 sem solução.

## Plano

Um PR por etapa:

1. **Core**, dividido em três PRs: (a) `contour: "ellipse"` no TS, no port em Go e no golden, com `nodeStyle`, export SVG, `displayList` e `wasmPaintable` (o frame oval e o conteúdo que ele recorta ficam no DOM), testes e a paridade DOM×WASM no E2E; (b) o limite de profundidade; (c) `contour: "path"` com `contourPath {d, viewBox}` esticado sobre a caixa (resposta escolhida em 2026-11-29).
2. **Conversão e agentes:** a conversão e o atalho do `create_nodes`, o contrato do MCP, os cenários em `packages/e2e/test/api.test.ts`, as tabelas do MCP e a documentação em EN e pt-BR.
3. **Interface:** desenhada antes no Paprika. Um seletor de contorno no inspetor do frame, com desempenho medido antes e depois. Emenda da etapa 3 (desenho aprovado em 2026-11-29, workspace "App · nova interface", página "PAP-A-069 · Contorno do frame"): Retângulo, Elipse e Path em "Preenchimento e traço"; Elipse esconde o raio; Path mostra o contorno, uma escolha "trocar por path selecionado" no canvas e recusa o tipo cônico; "Converter em frame" no menu das camadas. Para trocar de contorno sem perder nada, o `contourPath` pode ficar guardado enquanto o `contour` é `rect` ou `ellipse` (só o `contour: "path"` o lê); o erro antigo "contourPath but its contour is not path" saiu dos dois cores.
