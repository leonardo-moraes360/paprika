[🇺🇸 English](../../en-US/research/pixel-art-2d.md) | 🇧🇷 Português

# Spike: pixel art 2D e animação de sprites no Paprika

Em 2026-11-28, o mantenedor pediu para trazer seu fluxo de arte 2D para jogos para o Paprika, em vez de depender de um editor de pixel art separado. Nada neste documento está implementado ainda. A base de comparação é a `main` (`e4a1f5b`), e as linhas de backlog ficam na [seção AB](../backlog.md#ab-pixel-art-e-animação-de-sprites-2026-11-28), fora do portão da v0.1.0.

Editores de sprite dedicados, a começar pelo [Aseprite](aseprite-reference.md) (referência de fluxo escolhida pelo mantenedor em 2026-12-02), orientam as capacidades descritas aqui. O Paprika mantém nomes, visual, mapa de teclas, formato de documento e nomes de ferramentas próprios. O único formato externo adotado é a importação de `.ase`/`.aseprite`, lida a partir da especificação pública para que artistas possam trazer trabalho existente, do mesmo jeito que o `import_svg` lê SVG.

## Resumo

- Hoje o Paprika não tem um formato editável de pixels. Todos os nós são vetoriais, exceto `image`, que guarda um arquivo codificado (`src`), amplia com suavização no canvas e não tem paleta, frames nem edição pixel a pixel.
- A proposta cria um nó `sprite` (grade de pixels, paleta, frames e tags), nós filhos `sprite_layer` com um cel por frame e uma op `paint` que carrega deltas de pixel e o inverso. Abrir um sprite ativa um modo de edição de pixels enquanto o restante do documento continua uma página normal do Paprika.
- A API MCP permite que agentes desenhem com linhas de texto e uma legenda de caracteres (`"..##.."` + `{"#": 3}`), leiam de volta essas mesmas linhas sem precisar de visão e exportem sprite sheets com JSON de frames e tags. Esse fluxo voltado a agentes dá ao Paprika um recurso ausente nos editores de desktop.
- O MVP cobre o nó sprite e a op `paint` nos dois cores, renderização no DOM, lápis, borracha, balde, conta-gotas, linha, retângulo, paleta, camadas, frames com onion skin e reprodução, tags, export de sprite sheet com JSON, import de `.ase` e as ferramentas MCP correspondentes. No ritmo atual, a estimativa aproximada é de 12 a 16 PRs em 3 a 4 semanas (estimativa, não medida).
- Antes do MVP, a renderização nítida (`pixelated`) para nós `image` (PAP-A-109) faz os sprites já importados pararem de borrar no zoom.

## 1. O que um fluxo de pixel art precisa

Editores de sprite dedicados compartilham um conjunto padrão de capacidades para arte 2D de jogos.

| Área | O que o artista faz | Por que importa para um jogo |
|---|---|---|
| Canvas | Grade pequena e fixa (16×16 a 512×512), zoom de 400% a 3200%, grade de pixels, grade de tiles opcional | Cada pixel é colocado de propósito, sem antialiasing |
| Ferramentas | Lápis (1 px, pincel quadrado), borracha, balde (contíguo ou global), conta-gotas, linha, retângulo, elipse, seleção retangular/laço com mover, espelhar, girar 90°, deslocar com wrap | Edição rápida e exata, sem suavização nem posição subpixel |
| Cor | Paleta indexada (em geral 8 a 64 cores), índice 0 ou alfa como transparente, troca/recolorir paleta, rampas de cor | Visual consistente entre sprites; recolorir gera variantes para inimigos ou times |
| Camadas | Camadas empilhadas com visibilidade, trava, opacidade; grupos; às vezes modos de mesclagem | Separar contorno, base, sombra, efeitos e referência |
| Animação | Frames com duração individual (ms), onion skin (frames anterior/seguinte tingidos e esmaecidos), reprodução em loop, cels vinculados (mesmos pixels reaproveitados entre frames) | Ciclos de andar, parado e ataque de 4 a 12 frames |
| Tags | Intervalos de frames com nome (`idle 0–3`, `run 4–9`), direção (frente, reverso, pingue-pongue) e repetição | A engine toca animações pelo nome da tag |
| Export | Sprite sheet PNG (linhas, colunas ou empacotada, com espaçamento e escala) + JSON com retângulos dos frames, durações e tags; GIF/WebP animado para prévias; PNG por frame | A engine carrega a sheet e o JSON |
| Import | O arquivo em camadas do próprio editor, uma sheet PNG fatiada por grade, PNGs avulsos | Trazer trabalho existente sem redesenhar |
| Depois | Tilesets e tilemaps, slices com pivô e hitbox, simetria, pincéis de dithering, tinta de sombreamento | Arte de fase e metadados de jogo |

## 2. O que o Paprika tem hoje

Conferido na `main` (`e4a1f5b`).

| Peça | Hoje | Serve para pixel art? |
|---|---|---|
| Modelo de nós (`packages/core/src/schema.ts`) | `frame`, `rect`, `ellipse`, `text`, `image`, `path`, `group`, `page`, `shape`, `connector`; campos desconhecidos recusados | Nenhum nó guarda um buffer de pixels. Uma grade de nós `rect` 1×1 serve para um ícone 8×8, mas 64×64×12 frames exigiriam 49 mil nós |
| Nó `image` | `src` (http, `data:image/`, `$asset`, até 5 MB), `fit`, `alt`; `import_image` preserva os bytes originais e GIF/WebP animados continuam animados | Bitmap só de leitura, sem paleta, frames, camadas ou edição por pixel; desenhado com suavização, então um sprite 32×32 borra no zoom |
| Ops (`packages/core/src/ops.ts`) | `create`, `update`, `delete`, `move`, … Toda mutação passa por `applyOps`; o histórico guarda ops e inverso; o porte Go em `server/internal/core` acompanha via goldens | Enviar o bitmap inteiro num `update` gravaria o blob completo duas vezes (novo e inverso) no histórico e na rede a cada traço, então a pintura precisa de uma op de delta |
| Armazenamento (`server/internal/server/store.go`) | SQLite, uma linha por nó (`data` JSON), tabela `assets` com data URIs, `history` com ops/inverso | Serve para cels numa linha de camada desde que fiquem compactos; o histórico precisa de deltas |
| Renderizadores | DOM é a referência; WASM/vello pinta só `frame`/`rect`/`ellipse`/`path` (`wasmPaintable`), o resto fica no DOM; screenshot/export passa pelo Chromium | O sprite pode ficar no DOM (como `image`) no MVP; a amostragem por vizinho mais próximo no vello ainda precisa ser confirmada no ADR |
| UI do canvas (`apps/web`) | Seleção, frame, formas, caneta, texto, conectores, conta-gotas, árvore de camadas, inspector, painel de histórico, pinos | Sem ferramentas raster, sem linha do tempo, sem painel de paleta |
| MCP (`server/contract/mcp.json`, 71 ferramentas) | API vetorial, `import_image`, `analyze_image`, `trace_image`, `export_image` (PNG/JPEG/WebP/AVIF/PDF/SVG), `render_screenshot` | Nada endereça um pixel; o agente só consegue posicionar ou vetorizar um bitmap |
| Export | Imagens pelo Chromium (teto de 4096 px) ou Go puro; export de código (React, HTML, …) | Sem sprite sheet, sem JSON de frames, sem saída animada |
| Sincronização de time | CRDT Loro sobre Iroh, ops assinadas por membro | Uma propriedade com o bitmap inteiro cairia em last-writer-wins em traços simultâneos |
| Tokens | Tokens de cor tipados e modos | Boa base para paletas: uma entrada pode apontar para um token de cor |

## 3. Arquitetura proposta

### 3.1 Opções consideradas

| Opção | Forma | Veredito |
|---|---|---|
| A. Grade de nós `rect` | Um nó por pixel | Recusada: o número de nós explode e toda ferramenta e renderizador paga o custo |
| B. Estender `image` com pixels editáveis | `image` ganha `pixels`, `palette`, `frames` | Recusada: mistura arquivo importado (`src`, `fit`, `alt`) com documento editável; frames e camadas não cabem num nó folha |
| C. Um nó `sprite` com tudo dentro | Camadas, frames e cels como blob aninhado num nó | Recusada: árvore de camadas, visibilidade, trava e seleção não reaproveitariam a estrutura existente de nós, e cada edição reescreve a linha inteira |
| D. Nó `sprite` + filhos `sprite_layer` + op `paint` | O sprite guarda grade, paleta, frames e tags; cada camada é um nó filho com seus cels | Recomendada: camadas reaproveitam a árvore, `hidden`, `locked`, `opacity`, renomear e reordenar; um traço toca uma linha de camada; a op de delta mantém histórico e tráfego de rede pequenos |
| E. Cels como nós próprios (um por camada × frame) | Nós `sprite_cel` | Reserva, caso as linhas de camada cresçam demais; cria mais nós, e inserir frame move muitos deles |

### 3.2 Modelo (opção D)

Os nomes de campo abaixo são provisórios e serão fechados no ADR.

```text
sprite                         (nó de cena, fica numa página ou dentro de um frame como uma imagem)
  x, y, width, height          caixa na página; width/height = gridWidth*escala, gridHeight*escala
  gridWidth, gridHeight        pixels, 1..1024
  colorMode                    "indexed" | "rgba"
  palette                      [{ color: "#rrggbbaa" | "$token.nome", name? }], até 256; índice 0 pode ser transparente
  transparentIndex             número | null (modo indexado)
  frames                       [{ duration: ms }], 1..512
  tags                         [{ name, from, to, direction: "forward"|"reverse"|"pingpong", repeat?: n }]
  background                   xadrez/sólido opcional, só durante a edição
  children                     ids de sprite_layer, de baixo para cima

sprite_layer                   (filho só de sprite)
  name, hidden, locked, opacity
  cels                         { "<frame>": { x, y, w, h, data } | { link: <frame> } }
```

#### Codificação, esparsidade e vínculo de cels

O campo `data` guarda os pixels do cel por linha, com um byte por pixel no modo `indexed` ou quatro bytes no modo `rgba`, comprimidos em run-length (RLE) e codificados em base64. Usar RLE em vez de PNG ou zlib permite que os dois cores (TS e Go) codifiquem e decodifiquem de forma determinística em poucas dezenas de linhas, sem codec externo, mantendo as goldens estáveis byte a byte. Pixel art comprime bem em RLE por ter longas sequências de transparência e cor chapada.

Os cels são esparsos: cada cel armazena apenas a caixa ocupada (`x`, `y`, `w`, `h`), então frames vazios não custam nada e camadas pequenas de efeito continuam compactas. Um cel também pode se vincular a outro frame (`{ link: 2 }`) para reaproveitar os mesmos pixels. Pintar num cel vinculado pergunta se deseja desvincular na UI ou recebe uma flag correspondente no MCP.

#### Paletas e tokens de cor

Uma entrada da paleta pode referenciar um token de cor (`$token.nome`). Assim, a paleta do jogo mora no design system e trocar de modo altera a paleta (como uma paleta noturna ou cor de time) sem mexer nos pixels.

#### Fronteira com o `nodeStyle`

Conteúdo de pixel fica separado de estilo de caixa. Uma função no core, `spriteRaster(doc, spriteId, frame)`, compõe as camadas visíveis num buffer RGBA e é a fonte única para canvas, screenshot, export de imagem e export de sprite sheet, com o mesmo papel que o `nodeStyle` tem para caixas. A caixa externa do sprite (posição, rotação, opacidade e recorte por um frame pai) continua passando pelo `nodeStyle`.

### 3.3 A op `paint`

```text
{ op: "paint", id: <id do sprite_layer>, frame: n,
  runs: [{ x, y, values: [i0, i1, …] }]          // sequências horizontais de índices da paleta (ou 0xRRGGBBAA em rgba)
  | rect: { x, y, w, h, data }                    // uma região inteira, RLE+base64, para preenchimentos grandes e imports
}
```

- `applyOps` grava os pixels no cel (expandindo sua caixa quando necessário) e devolve como inverso outra op `paint` com os valores anteriores exatamente daqueles pixels. O tamanho do histórico cresce com cada traço, em vez de acompanhar a imagem inteira.
- Edições estruturais continuam nas ops comuns quando possível: alterar durações de frames ou tags usa `update` no sprite, e camadas usam `create`, `delete` e `move` em nós `sprite_layer`. Inserir, apagar, mover ou duplicar frames recalcula as chaves dos cels, então uma op dedicada pequena (`sprite_frames`) trata essas operações para gerar um inverso exato.
- As duas ops são portadas para `server/internal/core` com fixtures golden, seguindo a regra 4 do AGENTS e a invariante de paridade do core.
- No modo time, um cel usa last-writer-wins na linha da camada durante o MVP, como qualquer outra propriedade de nó. Mesclagem por tile (por exemplo, tiles 16×16 como chaves do CRDT) fica para depois do MVP e exige nota no ADR de sync.

### 3.4 Renderização

| Alvo | Comportamento |
|---|---|
| DOM (referência) | Renderiza o sprite como um `<canvas>` no tamanho da grade, preenchido por `spriteRaster` e ampliado por CSS com `image-rendering: pixelated`. Só o frame exibido é composto, com cache por `(sprite, frame, versão)`. |
| WASM / GPU | `wasmPaintable` devolve `false` para sprites no MVP, então o DOM pinta e a regra de sobreposição da regra 3 do AGENTS preserva a paridade. Depois, um item `bitmap` no display list pode ser desenhado pelo vello com vizinho mais próximo e conferido pixel a pixel no `wasm.e2e`. |
| Screenshot e export de imagem | O Chromium renderiza o mesmo DOM. O fallback em Go puro chama o `spriteRaster` em Go e amplia por fatores inteiros com vizinho mais próximo. |
| Export HTML / React | Emite o frame atual como `<img>` com data URL PNG e `image-rendering: pixelated`. Para jogos, a sprite sheet com JSON segue como entrega principal. |

### 3.5 Modo de edição de pixels (UI)

Seguindo a regra 6 do AGENTS (design-first), a prancha do modo de edição de pixels é desenhada no Paprika via MCP com os componentes do guia da marca antes de escrever código de UI.

- Duplo clique num sprite (ou Enter) entra no modo pixel e esmaece o resto da página, como ao editar dentro de um componente. Esc sai.
- A barra de ferramentas troca para ferramentas de pixel: lápis, borracha, balde (contíguo ou global), conta-gotas, linha, retângulo, elipse e seleção retangular com mover, espelhar e girar 90°. Os atalhos seguem o mapa próprio do Paprika, definido na prancha.
- O painel de paleta lista amostras por índice, com ações para adicionar, remover, reordenar, editar pelo seletor de cor existente, vincular a um token ou trocar o índice `a` pelo `b` em todo o sprite.
- O painel de linha do tempo na parte inferior mostra a grade camadas × frames, durações dos frames, tags desenhadas como intervalos, controles de reproduzir/pausar com loop e pingue-pongue e controles de onion skin (quantidade de frames anteriores/seguintes, opacidade e tinta). Onion skin e reprodução ficam só no estado de visualização e nunca são gravados no documento.
- A grade de pixels aparece a partir de um limite de zoom, e o modo pixel usa passos inteiros de zoom.
- No caminho quente, o traço desenha localmente no canvas da tela e grava uma única op `paint` ao soltar o ponteiro (mesmo padrão do `commitPreview`), evitando atualizações de estado do React no `pointermove` (regra 8 do AGENTS).

### 3.6 API para agentes (MCP)

O agente deve conseguir desenhar, inspecionar e exportar um sprite sem visão, e depois conferir o resultado com um screenshot.

| Ferramenta | Faz | Notas |
|---|---|---|
| `create_sprite` | Cria um sprite com tamanho da grade, modo de cor, paleta (inline ou de tokens), frames, camadas e tags numa chamada | Devolve IDs do sprite e das camadas |
| `paint_pixels` | Grava pixels numa camada/frame. Entradas: `rows` (strings) + `legend` (caractere para índice da paleta, `.` = transparente), ou `points` `[[x,y,c]]`, ou primitivas (`line`, `rect`, `ellipse`, `fill` num ponto, `clear`) | `rows` é o formato principal porque LLMs leem e escrevem grades ASCII bem. Aceita até 62 símbolos na legenda; acima disso, usar `points` ou hex |
| `get_pixels` | Lê uma camada (ou o composto) de um frame, com região opcional, como `rows` + `legend` ou data URL PNG | Região limitada (ex.: 128×128) para manter a resposta dentro do orçamento de contexto |
| `set_palette` | Substitui, adiciona ou reordena entradas; `remap` troca índices em todos os cels | Gera variantes de cor numa chamada |
| `edit_frames` | Insere, duplica, apaga ou move frames; define durações e tags | Embrulha a op `sprite_frames` |
| `transform_pixels` | Espelha, gira 90°, desloca com wrap, gera contorno ou recolore por mapa numa camada, frame ou seleção | Cobre passos comuns de variantes e intermediários de animação |
| `export_sprite` | Exporta sprite sheet PNG (linhas, colunas ou empacotada, com espaçamento, escala e filtro por tag) + JSON (frames com retângulos e durações, tags, camadas), ou GIF/WebP animado, ou um PNG por frame | O JSON usa formato próprio e documentado do Paprika; uma opção grava o layout frames/meta amplamente lido por importadores de engines |
| `import_sprite` | Importa `.ase`/`.aseprite` (pela especificação pública), uma sheet PNG fatiada por tamanho de célula ou PNGs avulsos como frames | Lista recursos não suportados em `warnings` |
| `render_screenshot` (existente) | Ganha `frame` e `onion` para sprites, além de `scale` inteiro | Conferência visual depois de desenhar |

As instruções do servidor e o `get_design_guide` também vão receber uma receita curta de pixel art (definir a paleta primeiro, criar uma camada de contorno, ler de volta com `get_pixels` a cada passo e conferir com screenshot em escala inteira), no mesmo padrão do PAP-A-099.

## 4. Recorte do MVP

### No escopo do MVP

1. ADR do modelo de sprite, das ops `paint` e `sprite_frames` e da codificação dos cels.
2. Nós `sprite` e `sprite_layer`, ops `paint` e `sprite_frames` e `spriteRaster` nos dois cores com goldens.
3. Renderização no DOM com ampliação `pixelated`, `wasmPaintable` retornando `false` e suporte a screenshot e export de imagem.
4. Ferramentas MCP: `create_sprite`, `paint_pixels`, `get_pixels`, `set_palette`, `edit_frames`, `export_sprite`, `import_sprite` (`.ase` e sheet PNG fatiada) e `render_screenshot` com `frame`.
5. Modo pixel: lápis, borracha, balde, conta-gotas, linha e retângulo; painel de paleta; linha do tempo com camadas × frames, durações, tags, reprodução e onion skin.
6. Exports: sprite sheet PNG + JSON, GIF e WebP animados e PNG por frame.
7. Cenário de desempenho e orçamento (regra 7 do AGENTS) para um sprite 256×256 com 8 camadas × 24 frames: abrir o documento, percorrer frames e gravar um traço de 200 pixels.

### Depois do MVP

- Seleção com mover livre e laço
- Operações de `transform_pixels` além de espelhar e girar
- Simetria, pincéis de dithering e pincéis de sombreamento
- Modos de mesclagem por camada (entra junto com a seção C do backlog)
- Grupos de camadas
- Tilesets e tilemaps
- Slices com pivô e hitbox
- Pintura de sprites no WASM/GPU
- Mesclagem por tile no CRDT
- Export `.ase` para ida e volta
- Rampas de paleta geradas a partir de tokens

## 5. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Paridade TS/Go de `paint`, RLE e `spriteRaster` | Goldens divergindo, exports quebrados | Manter a codificação simples (RLE), só matemática inteira e só mesclagem normal no MVP; goldens para cada caso de op |
| Tamanho do documento e primeiro carregamento | Muitos sprites deixam a primeira mensagem do WebSocket lenta | Snapshots por página (ADR 0008, PAP-A-071) já carregam uma página por vez; teto de 1024² na grade e aviso com total alto de cels |
| Crescimento do histórico | Muitos traços numa sessão longa | Ops de delta mantêm cada entrada proporcional ao traço; medir no cenário de desempenho |
| Conflitos no modo time | Dois membros pintando a mesma camada ao mesmo tempo perdem um traço | LWW documentado no MVP; chaves por tile depois |
| Escopo da linha do tempo | Um painel inferior novo cria uma região grande no `apps/web` | Prancha design-first, um contêiner de região com sua fatia de store e entrega das ferramentas antes de polir a linha do tempo |
| Desempenho do caminho quente | Traço com atraso inviabiliza pixel art | Prévia local no canvas, uma op por traço e orçamento de desempenho valendo desde o primeiro PR |
| Tamanho da resposta para o agente | `get_pixels` numa região grande enche o contexto | Teto de região, `rows` só no modo indexado e PNG para leituras grandes |
| Cobertura do `.ase` | Arquivos reais usam tilemaps, grupos e modos de mesclagem | Importar o que o MVP modela, listar o restante em `warnings` e achatar camadas na ordem dos grupos |
| Originalidade | Virar clone de um editor existente | Mapa de teclas próprio, visual do guia da marca e formato JSON próprio; interoperabilidade apenas pela especificação pública |

## 6. Esforço (estimativa)

Estes números seguem o ritmo das levas recentes (um PR implementado por agente por item, revisado e mergeado em ordem). Eles não foram medidos nesta feature e devem ser refinados no ADR.

| Fase | PRs | Tempo aproximado |
|---|---|---|
| PAP-A-109 renderização `pixelated` de imagem (ganho rápido) | 1 | 0,5 dia |
| ADR (modelo de sprite, ops, codificação) | 1 | 1 dia |
| Modelo + ops + `spriteRaster` em TS e Go, goldens | 2 a 3 | 3 a 4 dias |
| Renderização no DOM, screenshot, export de imagem, cenário de desempenho | 1 a 2 | 2 dias |
| Ferramentas MCP + cenários de API + tabelas da doc | 2 a 3 | 3 dias |
| Modo pixel: prancha, ferramentas, paleta, linha do tempo, onion skin | 3 a 4 | 6 a 8 dias |
| Export sheet/JSON/GIF/WebP, import de `.ase` e de sheet | 2 | 3 dias |
| **Total** | **12 a 16** | **~3 a 4 semanas** |

## 7. Próximos passos

1. Entregar o PAP-A-109 a qualquer momento; é pequeno e não muda o modelo.
2. Depois que o mantenedor escolher o escopo do MVP, escrever e revisar o ADR.
3. Desenhar a prancha do modo pixel no Paprika antes de iniciar qualquer trabalho de UI.
