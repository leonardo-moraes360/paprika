[🇺🇸 English](../../en-US/research/pixel-art-2d.md) | 🇧🇷 Português

# Spike: pixel art 2D e animação de sprites no Paprika

Pedido do mantenedor em 2026-11-28: o mantenedor desenha arte 2D para um jogo num editor de pixel art
dedicado e quer fazer esse trabalho no Paprika. É uma spike: mapeia o fluxo, compara com o que o Paprika tem
na `main` (e4a1f5b) e propõe arquitetura, MVP, riscos e esforço. Nada aqui está implementado. As linhas de
backlog estão na [seção AB](../backlog.md#ab-pixel-art-e-animação-de-sprites-2026-11-28), fora do portão da
v0.1.0.

**Originalidade.** Editores de sprite dedicados, o [Aseprite](aseprite-reference.md) em primeiro lugar
(referência escolhida pelo mantenedor em 2026-12-02), são referência de *fluxo*, não de algo a copiar. O Paprika
mantém nomes, visual, mapa de teclas, formato de documento e nomes de ferramentas próprios. A única coisa
emprestada é interoperabilidade: ler o formato de arquivo `.ase`/`.aseprite` pela especificação pública,
para trazer trabalho existente, do mesmo jeito que o `import_svg` lê SVG.

## Resumo

- **Hoje o Paprika não tem como guardar pixels editáveis.** O nó `image` guarda um arquivo codificado
  (`src`), é ampliado com suavização no canvas e não tem paleta, frames nem edição por pixel. Todos os outros
  nós são vetoriais.
- **Proposta:** um nó novo `sprite` (grade de pixels, paleta, frames, tags) cujos filhos são nós
  `sprite_layer` com um cel por frame, mais uma op nova, `paint`, que leva deltas de pixel e o inverso. Um
  modo de edição de pixels abre ao entrar no sprite; o resto do documento continua uma página normal.
- **A API para agentes importa tanto quanto a UI.** O agente desenha com linhas de texto e uma legenda
  (`"..##.."` + `{"#": 3}`), lê de volta as mesmas linhas sem precisar de visão e exporta a sprite sheet com
  JSON de frames e tags. É aí que o Paprika pode ser melhor que um editor de desktop, não só igual.
- **MVP:** nó sprite + op `paint` nos dois cores, renderização no DOM, lápis/borracha/balde/conta-gotas/
  linha/retângulo, paleta, camadas, frames com onion skin e reprodução, tags, export de sprite sheet + JSON,
  import de `.ase` e as ferramentas MCP de tudo isso. Cerca de **12–16 PRs, 3–4 semanas** no ritmo atual
  (estimativa, não medida).
- **Ganho rápido antes do MVP:** renderização nítida (`pixelated`) de nós `image`, para sprites importados
  hoje pararem de borrar no zoom (PAP-A-109).

## 1. O que um fluxo de pixel art precisa

As capacidades abaixo são comuns aos editores de sprite dedicados; descrevem o trabalho, não um produto.

| Área | O que o artista faz | Por que importa para um jogo |
|---|---|---|
| Canvas | Grade pequena e fixa (16×16 a 512×512), zoom de 400–3200 %, grade de pixels, grade de tiles opcional | Cada pixel é posto de propósito; nada tem antialiasing |
| Ferramentas | Lápis (1 px, pincel quadrado), borracha, balde (contíguo ou global), conta-gotas, linha, retângulo, elipse, seleção retangular/laço com mover, espelhar, girar 90°, deslocar com wrap | Edição rápida e exata; sem suavização nem posição subpixel |
| Cor | Paleta indexada (8–64 cores típico), índice 0 ou alfa como transparente, troca/recolorir paleta, rampas de cor | Visual consistente entre sprites; recolorir gera variantes (inimigos, times) |
| Camadas | Camadas empilhadas com visibilidade, trava, opacidade; grupos; às vezes modos de mesclagem | Separar contorno, base, sombra, efeitos, referência |
| Animação | Frames com duração cada (ms), onion skin (frames anterior/seguinte tingidos e esmaecidos), reprodução em loop, cels vinculados (mesmos pixels em vários frames) | Ciclos de andar/parado/ataque de 4–12 frames |
| Tags | Intervalos de frames com nome (`idle 0–3`, `run 4–9`), direção (frente, reverso, pingue-pongue) e repetição | A engine toca animações pelo nome da tag |
| Export | Sprite sheet PNG (linhas, colunas ou empacotada, espaçamento, escala) + JSON com retângulos dos frames, durações e tags; também GIF/WebP animado para prévias e PNG por frame | A engine carrega a sheet e o JSON |
| Import | O arquivo em camadas do próprio editor, uma sheet PNG fatiada por grade, PNGs avulsos | Trazer trabalho existente sem redesenhar |
| Depois | Tilesets e tilemaps, slices com pivô e hitbox, simetria, pincéis de dithering, tinta de sombreamento | Arte de fase e metadados de jogo |

## 2. O que o Paprika tem hoje

Conferido na `main` e4a1f5b.

| Peça | Hoje | Serve para pixel art? |
|---|---|---|
| Modelo de nós (`packages/core/src/schema.ts`) | `frame`, `rect`, `ellipse`, `text`, `image`, `path`, `group`, `page`, `shape`, `connector`; campos desconhecidos recusados | Nenhum nó guarda um buffer de pixels. Uma grade de nós `rect` 1×1 serviria para um ícone 8×8, não para 64×64×12 frames (49 mil nós) |
| Nó `image` | `src` (http, `data:image/`, `$asset`, até 5 MB), `fit`, `alt`; `import_image` guarda os bytes originais, GIF/WebP animados continuam animados | Bitmap só de leitura: sem paleta, frames, camadas ou edição; desenhado com suavização, então um sprite 32×32 borra no zoom |
| Ops (`packages/core/src/ops.ts`) | `create`, `update`, `delete`, `move`, … Toda mutação passa por `applyOps`; o histórico guarda ops e inverso; porte Go em `server/internal/core` preso por goldens | Um `update` com o bitmap inteiro a cada traço poria o blob duas vezes (novo + inverso) no histórico e no fio por traço. Precisa de op de delta |
| Armazenamento (`server/internal/server/store.go`) | SQLite, uma linha por nó (`data` JSON), tabela `assets` com data URIs, `history` com ops/inverso | Serve para cels numa linha de camada se forem compactos; o histórico precisa de deltas |
| Renderizadores | DOM é a referência; WASM/vello pinta só `frame`/`rect`/`ellipse`/`path` (`wasmPaintable`), o resto fica no DOM; screenshot/export pelo Chromium | O sprite pode ficar no DOM (como `image`) no MVP; amostragem vizinho-mais-próximo no vello a confirmar no ADR |
| UI do canvas (`apps/web`) | Seleção, frame, formas, caneta, texto, conectores, conta-gotas, árvore de camadas, inspector, painel de histórico, pinos | Sem ferramentas raster, sem linha do tempo, sem painel de paleta |
| MCP (`server/contract/mcp.json`, 71 ferramentas) | API vetorial rica, `import_image`, `analyze_image`, `trace_image`, `export_image` (PNG/JPEG/WebP/AVIF/PDF/SVG), `render_screenshot` | Nada endereça um pixel; o agente só consegue colocar ou vetorizar um bitmap |
| Export | Imagens pelo Chromium (teto de 4096 px) ou Go puro; export de código (React, HTML, …) | Sem sprite sheet, sem JSON de frames, sem saída animada |
| Sincronização de time | CRDT Loro sobre Iroh, ops assinadas por membro | Uma prop com bitmap inteiro seria last-writer-wins em traços simultâneos |
| Tokens | Tokens de cor tipados e modos | Boa base para paletas: uma entrada pode apontar para um token de cor |

## 3. Arquitetura proposta

### 3.1 Opções consideradas

| Opção | Forma | Veredito |
|---|---|---|
| A. Grade de nós `rect` | Um nó por pixel | Recusada: o número de nós explode e toda ferramenta e renderizador paga |
| B. Estender `image` com pixels editáveis | `image` ganha `pixels`, `palette`, `frames` | Recusada: mistura arquivo importado (`src`, `fit`, `alt`) com documento editável; frames e camadas não cabem numa folha |
| C. Um nó `sprite` com tudo dentro | Camadas, frames e cels como blob aninhado num nó | Recusada: árvore de camadas, visibilidade, trava e seleção não reaproveitariam a máquina de nós; cada edição reescreve a linha inteira |
| **D. Nó `sprite` + filhos `sprite_layer` + op `paint`** | O sprite guarda grade, paleta, frames, tags; cada camada é um filho com seus cels | **Recomendada:** camadas reaproveitam a árvore, `hidden`, `locked`, `opacity`, renomear, reordenar; um traço toca uma linha de camada; a op de delta deixa histórico e fio pequenos |
| E. Cels como nós próprios (um por camada × frame) | Nós `sprite_cel` | Reserva, se as linhas de camada crescerem demais; mais nós, e inserir frame move muitos deles |

### 3.2 Modelo (opção D)

Nomes de campo são proposta para o ADR, não finais.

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

- **Codificação do cel.** `data` são os pixels do cel, por linha, um byte por pixel (indexado) ou quatro
  (rgba), em run-length e depois base64. RLE, não PNG nem zlib, para os dois cores (TS e Go) codificarem e
  decodificarem de forma determinística com poucas dezenas de linhas e sem codec, o que deixa as goldens
  estáveis byte a byte. Pixel art comprime bem em RLE (longas sequências de transparente e cor chapada).
- **Cels esparsos.** O cel guarda só a caixa que ocupa (`x`, `y`, `w`, `h`), então frame vazio não custa nada
  e camada pequena de efeito continua pequena.
- **Cels vinculados.** `{ link: 2 }` reaproveita os pixels do frame 2; pintar num cel vinculado pergunta (UI)
  ou recebe um flag (MCP) para desvincular antes.
- **Paleta e tokens.** Uma entrada pode referenciar um token de cor, então a paleta do jogo mora no design
  system e um modo pode trocá-la (paleta noturna, cor do time) sem mexer nos pixels.
- **Invariante do `nodeStyle`.** Conteúdo de pixel não é estilo. Uma função do core, `spriteRaster(doc,
  spriteId, frame)`, compõe as camadas num buffer RGBA e é a fonte única para canvas, screenshot, export de
  imagem e de sprite sheet, o mesmo papel do `nodeStyle` para caixas. A caixa do sprite (posição, rotação,
  opacidade, recorte por um frame pai) continua passando pelo `nodeStyle`.

### 3.3 A op `paint`

```text
{ op: "paint", id: <id do sprite_layer>, frame: n,
  runs: [{ x, y, values: [i0, i1, …] }]          // sequências horizontais de índices da paleta (ou 0xRRGGBBAA em rgba)
  | rect: { x, y, w, h, data }                    // uma região inteira, RLE+base64, para preenchimentos grandes e imports
}
```

- `applyOps` grava os pixels no cel (aumentando a caixa quando preciso) e devolve como inverso outra op
  `paint` com os valores anteriores exatamente daqueles pixels. O histórico fica proporcional ao traço, não à
  imagem.
- Outras edições estruturais seguem como ops comuns: frames e tags são `update` do sprite; camadas são
  `create`/`delete`/`move` de nós `sprite_layer`. Inserir frame recalcula as chaves dos cels e usa uma op
  pequena dedicada (`sprite_frames`: inserir/apagar/mover/duplicar) para o inverso ser exato.
- Porte para `server/internal/core` com goldens, como toda op (regra 4 do AGENTS e invariante do core).
- Modo time: no MVP um cel é last-writer-wins na linha da camada, como qualquer prop. Mesclagem por tile
  (por exemplo tiles 16×16 como chaves do CRDT) fica para depois do MVP e precisa de nota no ADR de sync.

### 3.4 Renderização

- **DOM (referência).** O sprite vira um `<canvas>` no tamanho da grade, preenchido por `spriteRaster`,
  ampliado por CSS com `image-rendering: pixelated`. Só o frame exibido é composto; frames compostos ficam
  em cache por (sprite, frame, versão).
- **WASM/GPU.** `wasmPaintable` devolve false para sprites no MVP, então o DOM pinta e a regra de sobreposição
  da regra 3 do AGENTS mantém a paridade. Depois: um item `bitmap` no display list desenhado pelo vello com
  vizinho mais próximo, conferido pixel a pixel pelo `wasm.e2e`.
- **Screenshot e export de imagem.** O Chromium renderiza o mesmo DOM. O fallback em Go puro chama o
  `spriteRaster` do Go e amplia por fatores inteiros com vizinho mais próximo.
- **Export HTML/React.** O frame atual como `<img>` com data URL PNG e `image-rendering: pixelated`; a sheet +
  JSON é a entrega de verdade para jogos.

### 3.5 Modo de edição de pixels (UI)

Design-first (regra 6 do AGENTS): a prancha é desenhada no Paprika via MCP com os componentes do guia da
marca antes de qualquer implementação. O formato:

- Duplo clique (ou Enter) num sprite entra no modo pixel; Esc sai. O resto da página esmaece, como ao editar
  dentro de um componente.
- A barra de ferramentas troca para ferramentas de pixel: lápis, borracha, balde (contíguo / global),
  conta-gotas, linha, retângulo, elipse, seleção retangular com mover, espelhar e girar 90°. As teclas são do
  mapa próprio do Paprika, decididas na prancha.
- Painel de paleta: amostras por índice, adicionar/remover/reordenar, editar pelo seletor de cor existente,
  vincular a token, trocar (substituir índice a por b em tudo).
- Painel de linha do tempo embaixo: grade camadas × frames, duração dos frames, tags como intervalos,
  reproduzir/pausar com loop e pingue-pongue, onion skin (quantos frames antes/depois, opacidade, tinta).
  Onion skin e reprodução são estado de visualização, nunca gravados no documento.
- Grade de pixels a partir de um limite de zoom; passos de zoom inteiros no modo pixel.
- Caminho quente: o traço desenha localmente no canvas da tela e grava uma op `paint` ao soltar o ponteiro
  (o mesmo padrão do `commitPreview` de hoje), então o pointermove não atualiza estado do React (regra 8).

### 3.6 API para agentes (MCP)

O agente deve conseguir desenhar, inspecionar e entregar um sprite sem visão, e conferir com um screenshot.

| Ferramenta | Faz | Notas |
|---|---|---|
| `create_sprite` | Cria sprite com tamanho da grade, modo de cor, paleta (inline ou de tokens), frames, camadas e tags numa chamada | Devolve ids do sprite e das camadas |
| `paint_pixels` | Grava pixels numa camada/frame. Entradas: `rows` (strings) + `legend` (caractere → índice da paleta, `.` = transparente), ou `points` `[[x,y,c]]`, ou primitivas (`line`, `rect`, `ellipse`, `fill` num ponto, `clear`) | `rows` é o formato principal: LLM escreve e lê grades ASCII bem. Até 62 símbolos na legenda; acima disso, `points` ou hex |
| `get_pixels` | Lê uma camada (ou o composto) de um frame, região opcional, como `rows` + `legend` ou data URL PNG | Região limitada (ex.: 128×128) para a resposta caber no contexto |
| `set_palette` | Substitui, adiciona, reordena entradas; `remap` troca índices em todos os cels | Variantes de cor numa chamada |
| `edit_frames` | Insere, duplica, apaga, move frames; define durações; define tags | Embrulha a op `sprite_frames` |
| `transform_pixels` | Espelhar, girar 90°, deslocar com wrap, contorno, recolorir por mapa, numa camada/frame/seleção | Passos comuns para variantes e intermediários de animação |
| `export_sprite` | Sprite sheet PNG (linhas/colunas/empacotada, espaçamento, escala, por tag) + JSON (frames com retângulos e durações, tags, camadas), ou GIF/WebP animado, ou um PNG por frame | O JSON tem formato próprio do Paprika, documentado; uma opção grava o layout frames/meta amplamente usado que importadores de engines leem |
| `import_sprite` | `.ase`/`.aseprite` (pela especificação pública), ou sheet PNG fatiada por tamanho de célula, ou PNGs avulsos como frames | O que não for suportado vai em `warnings` |
| `render_screenshot` (existente) | Ganha `frame` e `onion` para sprites, `scale` inteiro | Conferência visual depois de desenhar |

Também: as instruções do servidor e o `get_design_guide` ganham uma receita curta de pixel (paleta primeiro,
camada de contorno, ler de volta com `get_pixels` a cada passo, screenshot em escala inteira), no mesmo
espírito do PAP-A-099.

## 4. Recorte do MVP

**Dentro:**

1. ADR do modelo de sprite, das ops `paint` e `sprite_frames` e da codificação dos cels.
2. Nós `sprite` + `sprite_layer`, ops `paint` + `sprite_frames`, `spriteRaster`, nos dois cores com goldens.
3. Renderização no DOM com ampliação `pixelated`; `wasmPaintable` false; screenshot e export de imagem.
4. MCP: `create_sprite`, `paint_pixels`, `get_pixels`, `set_palette`, `edit_frames`, `export_sprite`,
   `import_sprite` (`.ase` e sheet PNG fatiada), `render_screenshot` com `frame`.
5. Modo pixel: lápis, borracha, balde, conta-gotas, linha, retângulo; painel de paleta; linha do tempo com
   camadas × frames, durações, tags, reprodução, onion skin.
6. Export: sheet PNG + JSON, GIF e WebP animados, PNG por frame.
7. Cenário de desempenho + orçamento (regra 7): sprite 256×256, 8 camadas × 24 frames: abrir, percorrer
   frames, um traço de 200 pixels gravado.

**Fora (depois do MVP):** seleção com mover livre e laço, `transform_pixels` além de espelhar/girar,
simetria, pincéis de dithering e sombreamento, modos de mesclagem por camada (junta com a seção C do
backlog), grupos de camadas, tilesets e tilemaps, slices com pivô e hitbox, pintura de sprites no WASM/GPU,
mesclagem por tile no CRDT, export `.ase` para ida e volta, rampas de paleta geradas de tokens.

## 5. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Paridade TS/Go de `paint`, RLE e `spriteRaster` | Goldens divergindo, exports quebrados | Codificação trivial (RLE), só matemática inteira, só mesclagem normal no MVP; goldens para cada caso de op |
| Tamanho do documento e primeiro load | Muitos sprites deixam a primeira mensagem do WebSocket lenta | Snapshots por página (ADR 0008, PAP-A-071) já carregam uma página por vez; teto de 1024² na grade, aviso com total grande de cels |
| Crescimento do histórico | Muitos traços numa sessão longa | Ops de delta deixam cada entrada proporcional ao traço; medir no cenário de desempenho |
| Conflitos no modo time | Dois membros pintando a mesma camada ao mesmo tempo perdem um traço | LWW documentado no MVP; chaves por tile depois |
| Escopo da linha do tempo | Um painel inferior novo é uma região grande no `apps/web` | Prancha design-first, um contêiner de região com sua fatia de store, entregar ferramentas antes de polir a linha do tempo |
| Desempenho do caminho quente | Traço com atraso inviabiliza pixel art | Prévia local no canvas, uma op por traço, orçamento de desempenho valendo desde o primeiro PR |
| Tamanho da resposta para o agente | `get_pixels` numa região grande enche o contexto | Teto de região, `rows` só no modo indexado, PNG para leituras grandes |
| Cobertura do `.ase` | Arquivos reais usam tilemaps, grupos, modos de mesclagem | Importar o que o MVP modela, listar o resto em `warnings`, achatar grupos na ordem |
| Originalidade | Virar clone de um editor existente | Mapa de teclas próprio, visual do guia da marca, formato JSON próprio; interoperabilidade só pela especificação pública |

## 6. Esforço (estimativa)

Ritmo das levas recentes (um PR implementado por agente por item, revisado e mergeado em ordem). Não medido
nesta feature; refinar no ADR.

| Fase | PRs | Tempo aproximado |
|---|---|---|
| PAP-A-109 renderização `pixelated` de imagem (ganho rápido) | 1 | 0,5 dia |
| ADR (modelo de sprite, ops, codificação) | 1 | 1 dia |
| Modelo + ops + `spriteRaster` em TS e Go, goldens | 2–3 | 3–4 dias |
| Renderização no DOM, screenshot, export de imagem, cenário de desempenho | 1–2 | 2 dias |
| Ferramentas MCP + cenários de API + tabelas da doc | 2–3 | 3 dias |
| Modo pixel: prancha, ferramentas, paleta, linha do tempo, onion skin | 3–4 | 6–8 dias |
| Export sheet/JSON/GIF/WebP, import de `.ase` e de sheet | 2 | 3 dias |
| **Total** | **12–16** | **~3–4 semanas** |

## 7. Próximos passos

1. O PAP-A-109 pode entrar a qualquer momento (pequeno, sem mudar o modelo).
2. O mantenedor escolhe o escopo do MVP acima; depois o ADR é escrito e revisado.
3. Prancha do modo pixel desenhada no Paprika antes de qualquer trabalho de UI.
