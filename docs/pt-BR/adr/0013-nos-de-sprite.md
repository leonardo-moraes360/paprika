[🇺🇸 English](../../en-US/adr/0013-sprite-nodes.md) | 🇧🇷 Português

# ADR 0013: Nós de sprite para pixel art

- **Status:** Aceito (escolha do mantenedor, 2026-12-02: opção D)
- **Data:** 2026-12-02
- **Código:** `packages/core` (`schema.ts`, `ops.ts`, um `sprite.ts` novo, `displayList.ts`, `style.ts`, `render.ts`), o porte em Go em `server/internal/core`, `server/internal/server` (screenshot e export pelo `paprika-render`), `server/contract/mcp.json`, `apps/web` (canvas, camadas, depois o modo de edição de pixels)
- **Backlog:** AB, PAP-A-110 (este ADR), depois PAP-A-111..116. Pesquisa: [spike de pixel art](../research/pixel-art-2d.md) e a [referência do Aseprite](../research/aseprite-reference.md) (PR #361)

## Contexto

O mantenedor desenha arte 2D de jogos num editor dedicado de pixel art e quer fazer isso no Paprika, com agentes desenhando pelo MCP. Nada no documento guarda pixels editáveis hoje: uma `image` é um arquivo importado, e uma grade de nós `rect` custaria um nó por pixel. O PAP-A-109 (#360) fez a `image` ampliar com bordas de pixel nítidas (`rendering: "pixelated"`) em todos os renderizadores, que é a metade de desenho deste ADR.

O que mudou desde o spike (2026-11-28):

- **O Chrome saiu do servidor** (ADR 0012, etapa 4). Screenshots e exports raster são desenhados pelo `paprika-render` a partir da display list do core, não pelo Chromium renderizando o DOM. O plano do spike (só `<canvas>` no DOM, `wasmPaintable` false, Chromium para screenshots) não funciona mais no servidor: o sprite precisa chegar à display list.
- **A display list já desenha imagens** (tipo 8, ADR 0012 etapa 3e) e agora amostra por vizinho mais próximo com `pixelated` (#360). Um frame de sprite composto é um buffer RGBA, então pode usar o mesmo item.
- **O Aseprite é a referência** (escolha do mantenedor, 2026-12-02, PR #361): o vocabulário e o formato de arquivo público dele guiam a interoperabilidade, não o código, a aparência ou o mapa de teclas.

## Opções

| | D. Nó `sprite` + filhos `sprite_layer` + op `paint` (recomendada) | E. Cels como nós | B. `image` editável |
|---|---|---|---|
| Forma | O sprite guarda grade, paleta, frames e tags; cada camada é um nó filho que guarda seus cels | Um nó `sprite_cel` por camada × frame | `image` ganha `pixels`, `palette`, `frames` |
| Camadas | Reusa a árvore: `visible`, `locked`, `opacity`, renomear, reordenar, o painel de camadas | Igual, mais um nó por cel | Um blob numa folha; sem a maquinaria de camadas |
| Um traço grava | Uma linha da camada (o cel dela) | Uma linha do cel | A linha inteira da imagem |
| Inserir um frame | Uma op `sprite_frames` troca as chaves dos cels de cada camada | Move ou renomeia muitos nós | Reescreve o blob |
| Veredito | Gravações pequenas, reusa a maquinaria de nós, uma op nova | Alternativa se as linhas de camada crescerem demais | Rejeitada: mistura um arquivo importado com um documento editável |

## Decisão (opção D)

### Modelo

```text
sprite                        nó de cena, numa página ou dentro de um frame, como uma imagem
  x, y, width, height         caixa na página; um sprite novo tem gridWidth*escala × gridHeight*escala
  gridWidth, gridHeight       1..1024 pixels cada
  colorMode                   "indexed" | "rgba"
  palette                     até 256 [{color: "#rrggbbaa" | "$token", name?}]
  transparentIndex            number | null (indexed; 0 por padrão, como no Aseprite)
  frames                      1..512 [{duration: ms}]
  tags                        [{name, from, to, direction: forward | reverse | pingpong | pingpong_reverse, repeat?}]
  children                    ids de sprite_layer, de baixo para cima

sprite_layer                  filho de um sprite apenas
  name, visible, locked, opacity
  reference?                  true: aparece na edição, fica fora do spriteRaster, dos exports e das folhas
  cels                        {"<frame>": {x, y, w, h, data} | {link: <frame>}}
```

- **Tons de cinza.** Arquivos em grayscale entram como `rgba` com valores de cinza. Não há um terceiro modo de cor.
- **Codificação do cel.** `data` são os pixels do cel, linha a linha, 1 byte por pixel (indexed) ou 4 (rgba), com run-length encoding, depois base64. O RLE mantém os dois cores idênticos byte a byte com poucas dezenas de linhas e sem codec, então os goldens ficam estáveis. Um cel guarda só a caixa delimitadora, e `{link: n}` reusa os pixels do frame `n`.
- **Paleta e tokens.** Uma entrada pode ser `"$token"`, para que um modo de tema troque a paleta (noite, cores de time) sem mexer nos pixels. Pixels indexados são resolvidos pela paleta quando um frame é composto.
- **Limites.** Grade de 1024 × 1024, 512 frames, 64 camadas, 256 entradas de paleta e um teto no tamanho codificado de uma linha de camada (recusa com o tamanho e o teto). Os snapshots por página (ADR 0008) deixam um conjunto grande de sprites fora da primeira carga das outras páginas.

### Ops

- **`paint`** `{op: "paint", id: <camada>, frame, runs: [{x, y, values}] | rect: {x, y, w, h, data}}` grava pixels no cel, aumenta a caixa quando precisa e devolve o inverso como outro `paint` com os valores anteriores exatamente desses pixels. O histórico fica proporcional ao traço. Pintar um cel vinculado exige `unlink: true`, para que nada mude outro frame de surpresa.
- **`sprite_frames`** `{op: "sprite_frames", id: <sprite>, action: insert | delete | move | duplicate, at, count?, to?}` troca as chaves dos cels de cada camada e os intervalos das tags, com inverso exato.
- O resto são ops comuns: grade, paleta, duração dos frames e tags são um `update` do sprite (com chaves do PAP-A-117 onde couber); camadas são `create`, `delete` e `move` de nós `sprite_layer`.
- Nos dois cores, com goldens para cada caso, como toda op (regra 4 do AGENTS).

### Renderização

- **Uma fonte raster.** `spriteRaster(doc, spriteId, frame)` compõe as camadas visíveis e não de referência, de baixo para cima (blend normal, opacidade da camada, matemática inteira), num buffer RGBA do tamanho da grade. Fica nos dois cores e tem goldens.
- **Display list.** Um sprite emite o item de imagem (tipo 8) com `pixelated` ligado e uma imagem tirada do `spriteRaster` em vez de um arquivo decodificado. O canvas WASM e o `paprika-render` já o desenham, com amostragem por vizinho mais próximo e recorte por cantos e pais, então não há tipo de item novo nem regra de fallback nova. O host passa o buffer composto do jeito que passa imagens decodificadas hoje.
- **Canvas DOM.** Um `<canvas>` do tamanho da grade, preenchido pelo `spriteRaster` e ampliado com `image-rendering: pixelated`, em cache por (sprite, frame, versão).
- **Exports.** HTML e React gravam o frame atual como data URL PNG com `image-rendering: pixelated`; o SVG grava a mesma `<image>`. As entregas para jogo (folha PNG + JSON, GIF, WebP, PNG por frame) saem do `spriteRaster` em Go (PAP-A-112).
- **Qual frame.** O canvas mostra o frame em edição ou em reprodução; screenshots e exports recebem `frame` (padrão 0).

### Modo time e agentes

- Uma linha de camada é last-writer-wins na sync de time, como qualquer outro campo. Merge por tile (por exemplo tiles de 16 × 16 como chaves) fica para depois do MVP e precisa de uma nota própria no ADR de sync.
- Superfície MCP (PAP-A-113): `create_sprite`, `paint_pixels` (`rows` + `legend` para arte indexada, `points`, primitivas), `get_pixels` (linhas ou PNG, com teto de região; diff de frames e lint de sprite como opções), `set_palette` (com `remap`), `edit_frames`, `export_sprite`, `import_sprite` e `render_screenshot` com `frame` e `onion`.

## Consequências

- Sete campos de nó e duas ops nos dois cores. Um `sprite` só aceita filhos `sprite_layer`, e uma camada não sai do seu sprite. Na implementação (PAP-A-111), o `isContainer` ficou como estava: renderizadores e layout tratam o sprite como folha, e os percursos estruturais (excluir, duplicar, aninhamento, sincronização de time) passam pelo `treeChildren`. Enquanto os overrides de componente não souberem lidar com cels, um sprite não pode ficar dentro de um componente ou de uma instância.
- Nenhuma mudança no `paprika-render` nem no protocolo dele: um sprite é só mais uma imagem.
- A importação de `.ase` (PAP-A-115) mapeia camadas, cels vinculados, paleta, frames e tags um para um, inclusive `pingpong_reverse`; tilemaps, modos de blend, grupos e user data vão para `warnings`.
- Um cenário de desempenho entra com o primeiro PR do core (regra 7): um sprite de 256 × 256, 8 camadas × 24 frames: abrir, percorrer os frames, um traço de 200 pixels.
- Se as linhas de camada passarem do teto no uso real, a opção E (cels como nós) é a alternativa, atrás das mesmas ops.
- Na implementação (PAP-A-123, decidido em 2026-12-02): o delta do WS não reenvia uma camada grande a cada traço. Uma linha de nó acima de 16 KB que manteve o tipo e mudou só algumas chaves sai como `nodes.patch: {id: {set: {caminho: valor}, del: [caminho]}}`, em que o caminho é um campo (`"opacity"`) ou uma chave de um campo objeto (`"cels.3"`). O modelo acima não muda. O SQLite ainda regrava a linha inteira da camada (PAP-A-124).

## Não decidido aqui

- A aparência e o mapa de teclas do modo de edição de pixels (PAP-A-114, prancha design-first).
- O layout do JSON de export: o do Paprika por padrão, mais o layout de folha do Aseprite como opção (PAP-A-112/113, como o PR #361 propõe).
- Modos de blend, grupos de camadas, tilemaps, slices, simetria e os outros itens pós-MVP do PAP-A-116.
