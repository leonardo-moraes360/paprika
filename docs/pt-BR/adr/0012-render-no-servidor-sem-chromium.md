[🇺🇸 English](../../en-US/adr/0012-server-render-without-chromium.md) | 🇧🇷 Português

# ADR 0012: Renderização no servidor sem Chromium

| Campo | Valor |
|---|---|
| Status | Aceito (escolha do mantenedor, 2026-11-30: opção C) |
| Data | 2026-11-30 |
| Código | `crates/render`, `server/internal/server` (`screenshot.go`, `screenshot_canvas.go`, `webfonts.go`, `comparereference.go`, `fittoreference.go`, `mcp.go`), `server/internal/export`, `server/internal/core/layout.go`, `packages/core/src/displayList.ts`, `Dockerfile` |
| Backlog | PAP-A-089 "Remover o Chromium da imagem" (P2; o mantenedor decidiu em 2026-11-27 que o Chromium sai da imagem) |

## Contexto

A imagem `runtime` embarca o Chrome headless shell (159.0.8154.6) e o controla com chromedp. O Chrome ocupa a maior parte da imagem e exige `--no-sandbox`, o fechamento de bibliotecas via `ldd` no `Dockerfile`, fontes do sistema e folga extra de memória em `memlimit.go`. A imagem `slim` não inclui Chrome e, por isso, fica sem `render_screenshot`.

Medido na `main` `9cfe62e`, o Chrome atende sete usos no servidor:

| Uso | Onde | Sem Chrome hoje |
|---|---|---|
| `render_screenshot` (DOM) | `mcp.go`, `Chrome.ScreenshotMode` | Ferramenta ausente |
| `render_screenshot {renderer: "wasm"}` | `screenshot_canvas.go`: o Chrome carrega a página do canvas e lê a camada WASM | Ferramenta ausente |
| `GET /api/screenshot` e o arquivo de PNGs | `http.go` | 404 |
| `compare_reference` | `comparereference.go` | Falha |
| `fit_to_reference`, o IoU "Chromium" que decide se grava | `fittoreference.go` | Falha |
| `export_image` raster (PNG, JPEG, WebP, AVIF) | `mcp.go` | Cai no compositor Go com aviso (PAP-A-100) |
| `import_html {computed: true}` | `Chrome.ComputedHTML` | Falha dizendo como instalar o Chromium |

### Renderizadores existentes sem Chrome

Dois renderizadores já rodam sem Chrome, mas nenhum entrega screenshots completos:

- Rust (`crates/render`, ADR 0002) usa vello sobre WebGPU e `vello_cpu`, compilado para WASM em cerca de 1.100 linhas. Ele pinta apenas frames, retângulos, elipses e paths. `WASM_FALLBACK_RULES` em `displayList.ts` lista 20 motivos para um nó voltar ao DOM: texto, imagens, grupos, conectores e shapes; cantos desiguais; contornos ovais e de path; gradientes; cores fora do sRGB; outline; filtros e filtros de fundo; mais de uma sombra, sombra interna e sombra de path; traço tracejado; traço por fora ou centrado. A display list existe só em TypeScript.
- Go (`server/internal/export`) usa oksvg e rasterx com efeitos em camadas do PAP-A-100 (sombras, filtros e fundo). Suas lacunas conhecidas são falta de preenchimento even-odd, falta de `<image>` e texto desenhado com `x/image` e as três espessuras embutidas da Inter, sem shaping nem fontes de reserva.

### Layout e medição de texto

Navegadores posicionam texto usando as métricas reais das fontes. Os cores do Paprika usam uma estimativa: `MeasureText` em `layout.go` e `layout.ts` calcula um avanço médio de `0.552 × fontSize`. Todo frame `hug` em volta de um rótulo é dimensionado por essa estimativa fora do DOM.

Um renderizador de servidor sem navegador precisa fazer shaping com as fontes reais e quebrar linhas como o Chromium. Sem isso, mudam tanto os glifos quanto todas as caixas dimensionadas por texto.

## Opções

| | A. Ampliar o compositor Go | B. Rust pinta, hospedado no Go via wazero | C. Rust pinta, como sidecar nativo (escolhida) |
|---|---|---|---|
| Quem pinta no servidor | `server/internal/export` (oksvg/rasterx) | `crates/render` compilado para WASM (`vello_cpu`), executado pelo wazero dentro do binário Go | `crates/render` nativo, um segundo processo ao lado do `paprika` (como roda o `paprika-sync`) |
| Texto | `go-text/typesetting` (porte do HarfBuzz) em Go | `parley` + `skrifa` em Rust, o mesmo código que a camada WASM do canvas usaria | Igual a B |
| Paridade com o canvas | Dois pintores, Go no servidor e Rust no navegador, igualados à mão. A paridade DOM×GPU já é reincidente | Um pintor só para o canvas GPU e o servidor. Cada lacuna fechada para o screenshot também fecha no canvas (o texto sai de `non-shape`) | Igual a B |
| Display list | Não precisa (parte do SVG) | Portada para Go, ou calculada no core TS e enviada junto. Proposta: porte em Go com testes golden contra `displayList.ts` | Igual a B |
| Imagem e processo | Um binário estático, como hoje | Um binário estático; o `.wasm` vai embutido | Dois binários; a imagem slim cresce com o binário Rust |
| Velocidade (a medir) | Rápido para paths, lento para blur | O wazero compila para código nativo em amd64 e arm64; espera-se 2 a 4× mais lento que o nativo. Ainda não medido | Nativa |
| Risco | oksvg não é mantido; even-odd e `<image>` pedem outro rasterizador | O wazero não autovetoriza com SIMD, então pranchas grandes podem ficar lentas | Supervisão de processo, um protocolo e um segundo alvo de build para distribuir |

### Escolha

A recomendação inicial era a opção B; o mantenedor escolheu a opção C em 2026-11-30.

As opções B e C compartilham um único pintor, então fechar uma lacuna resolve o servidor e o canvas GPU de uma vez. A opção C roda de forma nativa, sem runtime WASM entre Go e Rust e sem precisar validar um spike de velocidade, ao custo de um segundo binário e da supervisão de processo. O sidecar segue o modelo do `paprika-sync` (ADR 0004): mesma organização de crate, mesmo padrão de supervisor em Go e mesmo estágio de build no `Dockerfile`.

## Decisões comuns a todas as opções

1. A medição real de texto entra nos dois cores. `MeasureText` passa a usar os avanços com shaping dos arquivos reais de fonte (Inter embutida e o cache do Google Fonts do PAP-A-088), mantendo o avanço médio como fallback para famílias indisponíveis. Como isso altera os tamanhos `hug` e o `get_bounds` de texto, os goldens são regenerados uma única vez em um PR dedicado com tabela de antes e depois.
2. Um critério de paridade bloqueia a remoção do Chrome. Em todas as pranchas de `packages/e2e/fixtures` e na prancha de estilos, o novo renderizador precisa atingir similaridade mínima de 0,99 contra a captura do Chrome (métrica `visualdiff` do PAP-A-100). Até todas passarem, o Chrome continua padrão quando estiver instalado, e o novo renderizador roda na `slim`.
3. `import_html {computed: true}` funciona apenas quando `PAPRIKA_CHROMIUM` aponta para um navegador instalado pelo usuário. O Chrome sai da imagem e a mensagem de erro explica como instalá-lo. Implementar uma cascata CSS própria fica fora do escopo.
4. `render_screenshot {renderer}` mantém os valores `dom` e `wasm`. Sem Chrome, os dois usam o renderizador do servidor, e o resultado informa qual pintor gerou a imagem. `fit_to_reference` renomeia o campo de IoU `chromium` para `rendered` e mantém `chromium` como apelido por uma versão.
5. Quando o critério de paridade passar, `runtime` e `slim` se fundem em uma imagem única com Go, `paprika-sync`, `paprika-render` e os assets web, sem Chrome nem fontes do sistema. O build frio perde o download do Chrome e o estágio de `ldd`.

## Etapas (opção C)

### Etapa 0: Esqueleto do sidecar (concluída em 2026-11-30)

Compilar o binário nativo `paprika-render` a partir de `crates/render` (alvo `bin` atrás da feature `server`, pintando com `vello_cpu`), iniciado sob demanda por um supervisor Go em `server/internal/render`.

Por decisão do mantenedor (2026-11-30), o protocolo é uma API gRPC interna (`tonic` em Rust, `grpc-go` em Go) sobre um socket Unix criado pelo supervisor em um diretório privado. Ele nunca abre TCP, então nada escuta na rede. O contrato `proto/render/v1/render.proto` define:

- `RenderService.Render(RenderRequest{items, paths, width, height, tx, ty, zoom, background, format}) → RenderResponse{data, width, height, format, warnings}`
- O serviço de health padrão do gRPC

O supervisor aplica deadline por chamada, reinicia o processo em caso de queda e lê `PAPRIKA_RENDER` para localizar o binário. A CI compila o binário e o copia para as duas imagens. Os números de três pranchas de fixture estão em "Resultados da etapa 0" abaixo.

### Etapa 1: Texto em Rust (1a e 1b concluídas em 2026-11-30)

O plano inicial previa `parley` e `skrifa` com as fontes embutidas, levando nós de texto e texto de shapes para o canvas WASM (encolhendo `non-shape`) e atualizando o `MeasureText` dos cores para usar avanços reais (decisão 1).

- Etapa 1a (concluída em 2026-11-30): medição real de texto nos dois cores (veja "Resultados da etapa 1a").
- Etapa 1b (concluída em 2026-11-30): o canvas WASM desenha texto simples em Inter. O core calcula o layout (linhas, posições dos glifos e linhas de base pelas métricas `hhea` da Inter) e envia os runs de glifos em uma tabela `texts` ao lado de `paths`. O lado Rust converte code points em glifos com `skrifa` e preenche os contornos com vello (GPU) ou `vello_cpu`, sem hinting. Como o layout fica no core, o `parley` é desnecessário para texto latino e só volta se scripts complexos exigirem shaping. Texto com runs de rich text, links, outras famílias ou cores não sólidas continua no DOM (`text-runs`, `text-link`, `text-font`, `text-color`).

### Etapa 2: Display list em Go (2a e 2b concluídas em 2026-11-30)

Portar o construtor da display list para Go com testes golden contra `displayList.ts`, integrar o servidor Go ao `paprika-render` e habilitar `render_screenshot` na imagem `slim`.

- Etapa 2a (concluída em 2026-11-30): `server/internal/core/displaylist.go` monta a mesma display list que `displayList.ts` (itens, tabela de paths, runs de glifos de texto, conjuntos pintados e regras de fallback), conferida item a item contra a saída TypeScript nos documentos golden e em todas as pranchas de `packages/e2e/fixtures`.
- Etapa 2b (concluída em 2026-11-30): integração no servidor e linha de base inicial de paridade (veja "Resultados da etapa 2b").

### Etapa 3: Fechar as regras de fallback (3a a 3g concluídas em 2026-11-30)

Fechar as regras de fallback na ordem em que aparecem nas pranchas de fixture: imagens, gradientes, cantos desiguais e contornos, traço tracejado e posição do traço, sombras múltiplas e internas, filtros e desfoque de fundo, outline e cores fora do sRGB. Cada regra removida também beneficia o canvas GPU.

| Subetapa | Escopo | Concluída em |
|---|---|---|
| 3a | Cantos desiguais, traços tracejados/pontilhados e posição do traço | 2026-11-30 |
| 3b | Múltiplas sombras externas e sombras internas | 2026-11-30 |
| 3c | Gradientes linear, radial e cônico | 2026-11-30 |
| 3d | Outlines e conversão ampliada de cores CSS | 2026-11-30 |
| 3e | Imagens raster | 2026-11-30 |
| 3f | Desfoque de camada | 2026-11-30 |
| 3g | Desfoque de fundo | 2026-11-30 |

Para filtros, o mantenedor analisou os números de uso no repositório em 2026-11-30 e decidiu que o Rust desenha o desfoque de camada (3f) e o desfoque de fundo (3g). As funções de matriz de cor (`saturate`, `grayscale`, `brightness`, `sepia`, `invert`, `hue-rotate`), sem uso em nenhum documento do repositório, ficam no DOM e passam a ser desenhadas sem o efeito de cor, com aviso, quando o Chrome sair.

### Etapa 4: Critério de paridade e troca (concluída em 2026-12-01)

Rodar o relatório de paridade (decisão 2), tornar o `paprika-render` o padrão do servidor, remover o Chrome da imagem e juntar `runtime` e `slim` (decisão 5). Os detalhes estão em "Resultados da etapa 4" abaixo.

## Resultados da etapa 0 (2026-11-30)

O binário release do `paprika-render` tem 3,1 MB (glibc, sem strip adicional). A display list em `items` usa o mesmo `Float32Array` plano (25 floats por item) e a mesma tabela de paths enviados à camada WASM do canvas, então o sidecar pinta as mesmas formas que o canvas GPU, ainda sem texto.

O cliente Go em `server/internal/render` inicia o sidecar no primeiro uso, aguarda o health check gRPC (cerca de 20 ms) e reaproveita o processo. Cada chamada tem deadline padrão de 60 s se quem chama não definir outro. Se o sidecar cair, o cliente o reinicia uma vez e repete a chamada. Fechar o cliente fecha o stdin do sidecar, o que faz o processo encerrar e apagar o próprio socket.

Tempo mediano de 7 chamadas `Render` para PNG pelo socket Unix (display list do `packages/core`, container de 4 vCPU, sem GPU):

| Prancha | Itens | Tamanho na escala 1 | Escala 1 | Escala 2 |
|---|---|---|---|---|
| `brand.paprika.json` | 326 | 1120×2240 | 13 ms | 76 ms |
| `demo.paprika.json` | 17 | 780×760 | 3 ms | 11 ms |
| `styles.paprika.json` | 84 | 1056×1000 | 4 ms | 17 ms |

## Resultados da etapa 1a (2026-11-30)

O `MeasureText` dos dois cores (`packages/core/src/textMetrics.ts` e `server/internal/core/textmetrics.go`) usa os avanços por caractere e o kerning dos três arquivos embutidos da Inter para texto latino (`U+0020` a `U+007E` e `U+00A0` a `U+017F`). Os pesos seguem as faixas do `@font-face` servido: 100 a 499 Regular, 500 a 649 SemiBold e 650 a 900 Bold. Famílias monoespaçadas usam 0,6 em; as demais mantêm o avanço médio até terem seus arquivos medidos.

A quebra de linhas replica `white-space: pre-wrap; overflow-wrap: anywhere` no Chromium: quebra depois de espaços, espaços finais ficam pendurados, palavras maiores que a caixa quebram por caractere e o espaçamento entre letras segue cada caractere.

O script `scripts/fonts/gen-metrics.py` (com fontTools e HarfBuzz, versões fixadas em `scripts/fonts/requirements.txt`) gera `packages/core/src/fontMetrics.ts` e `server/internal/core/fontmetrics_data.go`, com cerca de 83 KB cada.

O teste `text-bounds.e2e.test.ts` compara `get_bounds` contra o DOM para texto `hug` em cinco pares de tamanho e peso e para texto com quebra de linha. Todos os casos ficam dentro de 0,5 px. Os goldens foram regenerados no mesmo PR.

Largura de um rótulo `hug` antes e depois da medição real:

| Texto | Tamanho/peso | Antes (px) | Depois (px) |
|---|---|---|---|
| Button | 14/600 | 46,4 | 44,5 |
| Get started | 16/600 | 97,2 | 86,4 |
| Throw in a little spice | 24/700 | 304,7 | 247,7 |
| Settings | 13/400 | 57,4 | 50,1 |
| The quick brown fox jumps over the lazy dog | 16/400 | 379,8 | 339,8 |
| WAVY AVATAR | 20/700 | 121,4 | 146,4 |
| iiiiiiii | 16/400 | 70,7 | 31,0 |
| MMMMMMMM | 16/400 | 70,7 | 115,6 |

## Resultados da etapa 2b (2026-11-30)

O pedido de renderização leva a tabela `texts`, e o `paprika-render` embute as três faces da Inter para desenhar texto igual ao canvas GPU.

Sem o Chrome e com o `paprika-render` disponível (ao lado do `paprika` ou via `PAPRIKA_RENDER`), o servidor Go monta a display list no core Go e renderiza pelo sidecar `render_screenshot` (os dois renderizadores), `/api/screenshot`, `compare_reference` e `fit_to_reference`. As respostas informam `painter: "paprika-render"` e listam em `warnings` os nós ainda não desenhados, agrupados por regra de fallback. Quando o Chrome está presente, ele continua desenhando (decisão 2). A imagem `slim` passa a ter `render_screenshot`, verificado pelo smoke test.

Similaridade do `paprika-render` contra a captura do Chrome (`visualdiff`, limiar 0,2, canvas inteiro em escala 1):

| Prancha | Similaridade | O que difere |
|---|---|---|
| `bezier.paprika.json` | 1,0000 | |
| `wasm-path-stroke.paprika.json` | 1,0000 | |
| `wasm-gpu-blank.paprika.json` | 1,0000 | |
| `brand.paprika.json` | 0,9999 | |
| `wasm-nested-borders.paprika.json` | 0,9999 | |
| `wasm-text.paprika.json` | 0,9998 | |
| `demo.paprika.json` | 0,9996 | |
| `wasm-fractional-path.paprika.json` | 0,9937 | um contorno externo (regra `outline`) |
| `styles.paprika.json` | 0,9792 | gradientes, filtros, desfoque de fundo, sombras empilhadas e os nós desenhados por cima deles |
| `wasm-layers.paprika.json` | 0,8605 | traços tracejados e um rótulo em Georgia (regras `non-solid-stroke-style`, `text-font`) e os nós desenhados por cima deles |

## Resultados da etapa 3a (2026-11-30)

O item da display list cresce de 25 para 32 números para incluir os outros três raios de canto, a posição do traço (dentro, centro, fora), os comprimentos do traço e do vão e a marca de pontilhado. `displayList.ts` e `displaylist.go` gravam esses campos, e `crates/render` os lê para o canvas WASM (CPU e GPU) e para o `paprika-render`.

O Rust passa a desenhar frames, retângulos e elipses com quatro raios diferentes, traços `dashed` ou `dotted`, e traços `center` ou `outside`:

- Os raios encolhem como no CSS quando somam mais que um lado.
- Traços no centro ou por fora acompanham a forma expandida em metade ou em toda a largura do traço.
- O tracejado tem 3w de traço e 2,5w de vão com ponta reta; o pontilhado usa pontos redondos, um a cada 2w.
- Frames que recortam com cantos desiguais recortam seus filhos nessa forma, mantendo os filhos no canvas WASM.

Regras removidas: `uneven-corners`, `under-uneven-frame` e `non-solid-stroke-style`. Restaram deste grupo `uneven-corner-shadow` (até as sombras entrarem na etapa 3) e `stroke-position` (apenas para paths com traço fora do centro).

A nova fixture `wasm-strokes.paprika.json` testa cantos desiguais, tracejado, pontilhado, traços por fora e no centro, elipse com traço por fora e frame que recorta com cantos desiguais. O `paprika-render` marca 0,9973 contra o Chrome, e `TestSidecarMatchesChromium` garante 0,99 ou mais. As demais pranchas mantêm as notas da etapa 2b. Em `wasm-layers.paprika.json`, os nós tracejados receberam desfoque de fundo para a prancha continuar testando a ordem das camadas entre DOM e WASM.

## Resultados da etapa 3b (2026-11-30)

Dois tipos de item entram na display list: `6` (sombra externa avulsa) e `7` (sombra interna). Os dois carregam a geometria da caixa e uma sombra nos campos habituais. O item de sombra interna leva também a largura do traço interno, porque o CSS desenha sombras internas por dentro da borda.

A ordem das sombras replica o `box-shadow` do CSS:

- A primeira sombra externa continua no item do próprio nó; as sombras externas extras vêm antes, da última para a primeira.
- Nós com sombra interna são divididos em preenchimento (com a primeira sombra externa), sombras internas (da última para a primeira) e traço.
- Frames que recortam aplicam o recorte junto com o item do traço, para que os filhos fiquem acima das sombras internas.

`crates/render` desenha sombras internas usando o retângulo arredondado desfocado do vello em modo invertido (`draw_blurred_rounded_rect_in` na GPU, `fill_blurred_rounded_rect_in` no `vello_cpu`), recortado na caixa de padding.

Mudanças nas regras: `several-shadows` sai, `inner-shadow` passa a cobrir apenas nós que não sejam frame nem retângulo (cantos elípticos de uma elipse não formam um retângulo arredondado) e `non-solid-shadow-color` verifica todas as sombras (antes conferia só a primeira).

A nova fixture `wasm-shadows.paprika.json` cobre três sombras empilhadas, sombra interna em retângulo, frame neumórfico com traço interno, elipse com duas sombras, card com sombra externa e interna e frame que recorta com sombra interna e filho. O `paprika-render` marca 1,0000 contra o Chrome, verificado por `TestSidecarMatchesChromium`. A `styles.paprika.json` sobe de 0,9792 para 0,9811, restando gradientes, filtros e desfoque de fundo.

## Resultados da etapa 3c (2026-11-30)

A display list ganha uma quarta tabela, `gradients`, ao lado de `paths` e `texts`. Cada preenchimento em gradiente ocupa uma linha (`<tipo> <ângulo> <cx> <cy> <raio>`) seguida de grupos `<offset> <r> <g> <b> <a>` por parada, em ordem de offset. Os itens passam para 33 números, com o campo 32 guardando o índice base 1 da linha do gradiente (0 quando não há). O pedido de renderização (`gradients = 11` no `render.proto`) e o `setScene` do WASM transportam a tabela.

`crates/render` constrói gradientes peniko a partir da caixa do nó seguindo o CSS:

- Gradientes lineares passam pelo centro na direção do ângulo CSS ao longo de `|w sen a| + |h cos a|`.
- Gradientes radiais formam uma elipse de `raio × w` por `raio × h` em `(cx, cy)`, desenhada como círculo unitário com transformação do pincel.
- Gradientes cônicos começam no ângulo CSS (0 no topo, sentido horário) via transformação do pincel.
- As cores interpolam em sRGB pré-multiplicado (padrão do CSS), e o gradiente substitui o preenchimento como o `background` faz no DOM.

A regra de fallback `gradient` passa a cobrir apenas gradientes em outros nós (path e texto) e gradientes com parada fora das cores sólidas clássicas.

A nova fixture `wasm-gradients.paprika.json` testa gradientes lineares em 0, 90 e 135 graus, radial fora do centro, cônico a partir de 30 graus, degradê até transparente, card que recorta com traço e sombra, elipse radial e nó meio transparente. O `paprika-render` marca 1,0000 contra o Chrome, verificado por `TestSidecarMatchesChromium`. A `styles.paprika.json` sobe de 0,9811 para 0,9936, restando filtros e desfoque de fundo.

Uma primeira versão começava a varredura cônica em ângulo negativo, fazendo o `vello_cpu` preencher parte da volta com uma cor única. A métrica `visualdiff` ainda deu 1,0000, então a inspeção visual detectou o problema e um teste em Rust passou a validar a volta completa.

## Resultados da etapa 3d (2026-11-30)

Outlines não precisam de novo tipo de item. Quando o traço do nó é interno ou ausente, o outline sai como um traço `outside` na caixa expandida por `offset` (com raios dos cantos expandidos na mesma medida), desenhado depois do nó e dos filhos de um frame, como faz o Chrome. Quando o traço é central ou externo, o DOM já usa o `outline` do CSS para o traço e desenha o outline como um `box-shadow` em anel (spread igual à largura), então a display list o adiciona como outra sombra externa abaixo das demais.

A display list passa a converter todas as cores entendidas pelo core (`oklch()`, `color(display-p3 …)`, `color(srgb …)`, `color-mix()` e cores nomeadas conhecidas) para sRGB de 8 bits usando a mesma conversão das verificações de contraste, cortando canais fora da gama. Cores que o core não entende (`hsl()` e outras cores nomeadas) continuam no DOM.

Mudanças nas regras: `outline` passa a valer só para paths e surge `non-solid-outline-color`. As regras `non-solid-*` e `text-color` mantêm seus IDs, passando a significar cores que o core não consegue resolver.

A nova fixture `wasm-outlines.paprika.json` testa outline sólido, tracejado com offset, elipse, outline pontilhado em frame que recorta com cantos desiguais, offset negativo, texto, Display P3, `color(srgb …)`, `color-mix()` em preenchimento e sombra, `oklch()` fora da gama e outline ao lado de um traço por fora. O `paprika-render` marca 1,0000 contra o Chrome e os pixels amostrados batem exatamente, inclusive o verde fora da gama. `TestSidecarMatchesChromium` valida o resultado.

Achado deixado para a etapa 4: o Chrome arredonda larguras de borda e outline para pixels do dispositivo (abaixo de 1 vira 1; acima arredonda para baixo, então 1,7 desenha 1 e 2,7 desenha 2). O renderizador em Rust desenha a largura exata, por isso `wasm-fractional-path.paprika.json` fica em 0,9937 com seu outline de 0,3 px agora desenhado.

## Resultados da etapa 3e (2026-11-30)

Imagens ganham o tipo de item `8`. A ordem de pintura replica o `<img>` do Chrome: preenchimento do nó, primeira sombra externa, sombras internas, imagem na caixa de conteúdo (dentro de um traço interno, com os raios dos cantos reduzidos pela largura do traço), depois traço e outline. O item carrega o `fit` (`cover`, `contain`, `fill`) e o índice da figura em uma nova tabela `images` de origens. O renderizador centraliza a figura como no `object-fit` e a recorta na caixa de conteúdo arredondada.

A display list apenas referencia a imagem, enquanto o hospedeiro cuida da decodificação:

- O servidor Go decodifica data URLs (PNG, JPEG com orientação EXIF, WebP, AVIF) e envia RGBA sem pré-multiplicar em `repeated Image images = 12` do proto, respeitando um limite de 192 MiB por chamada.
- O navegador decodifica com `createImageBitmap` e envia os pixels ao renderizador WASM uma vez (`addImage`, `removeImage` e os IDs no `setScene`). O nó fica no DOM até concluir a decodificação; se falhar, permanece no DOM definitivamente.

A amostragem bilinear (`ImageQuality::Medium`) fica mais próxima do Chrome do que a bicúbica nessa prancha: 0,19% dos pixels diferem em mais de 16 níveis, contra 0,32% com bicúbica.

A nova regra `image-source` mantém no DOM URLs remotas (que o servidor teria de baixar e o navegador não pode ler de volta entre origens), GIFs (que podem ser animados) e SVGs. Sem o Chromium, imagens que falham na decodificação aparecem como `image-decode` em `warnings`.

A nova fixture `wasm-images.paprika.json` testa os três fits, recorte redondo, traço com sombra, traço no centro com cantos desiguais vindo de um asset, sombra interna com outline sobre faixa vazia do `contain`, PNG meio transparente com opacidade 0,7, AVIF girado, JPEG reduzido e WebP ampliado. O `paprika-render` marca 1,0000 contra o Chrome e as pranchas batem a olho; a maior diferença ocorre nas imagens ampliadas, onde o filtro do Chrome preserva um pouco mais dos pixels originais. `TestSidecarMatchesChromium` verifica o resultado, e a cena `images` da conferência na GPU passa a usar um PNG para que `pnpm test:gpu` cubra o caminho de GPU.

Dois ajustes paralelos entraram junto com imagens:

- Nós pintados pela camada WASM antes mantinham o `outline` CSS no DOM, desenhando traço central, traço externo e outline em dobro; agora o DOM descarta o `outline` junto com o resto da pintura.
- A opção `hidden` da display list passa a valer para qualquer nó (antes só para texto), permitindo ao canvas manter no DOM imagens ainda em decodificação.

## Resultados da etapa 3f (2026-11-30)

Um levantamento nos 20 documentos do repositório encontrou 3 desfoques de camada e 3 desfoques de fundo (um com `saturate`), todos em fixtures de teste, e nenhuma função de matriz de cor. Um protótipo comparando a camada de filtro gaussiano do `vello_cpu` com `filter: blur()` do Chrome em 4, 8 e 16 px diferiu em no máximo 5 níveis de 255.

Um nó com `filter.blur` abre uma camada de filtro (tipo de item `9`, desvio padrão no campo 19) antes de pintar e a fecha (tipo `3`, como um recorte) após os filhos e o outline, aplicando o desfoque a toda a subárvore como no CSS. O `vello_cpu` executa o efeito no `paprika-render` e no canvas de CPU. Como o vello sobre WebGPU não tem filtros, o canvas WebGPU monta a display list com `blur: false` e mantém nós desfocados no DOM.

A regra `filter` passa a cobrir apenas as funções de matriz de cor. Um nó pintado mantém o `filter` CSS no DOM (onde sua própria pintura é transparente) para que filhos ainda desenhados pelo DOM continuem desfocados.

A nova fixture `wasm-filters.paprika.json` cobre retângulo arredondado, elipse, card que recorta com traço, sombra e filhos, imagem, texto e nó meio transparente desfocado sobre outro nítido. O `paprika-render` marca 1,0000 contra o Chrome, 0,23% dos pixels diferem em mais de 16 níveis na escala 2 e as pranchas batem a olho. `TestSidecarMatchesChromium` valida o resultado.

Na prancha de estilos, o card Aurora ficava acima de três brilhos desfocados no DOM e por isso permanecia no DOM; com o desfoque de camada no Rust, ele passa a pintar no WASM. Seu texto traz junto a diferença conhecida de subpixel (o Chrome encaixa texto e bordas de caixa nos pixels do dispositivo, ponto tratado antes da etapa 4), elevando a diferença DOM contra WASM da prancha de menos de 0,5% para menos de 0,6% dos pixels.

## Resultados da etapa 3g (2026-11-30)

Frames, retângulos e imagens com `backdropFilter.blur` emitem um item de fundo (tipo `10`, com geometria da caixa, cantos e desvio padrão no campo 19) antes da própria pintura. Como o `vello_cpu` não possui backdrop filter nativo, o renderizador de CPU pinta todos os itens anteriores em um pixmap separado do tamanho da caixa do nó no dispositivo e desenha esse pixmap de volta recortado na forma do nó, dentro de uma camada de desfoque com bordas espelhadas. O Chrome amostra fundos da mesma maneira (modo espelhado dentro da caixa do elemento), o que faz as bordas do desfoque coincidirem.

Limites e interações com o DOM:

- Elipses e paths com backdrop filter, além de backdrop filters com funções de cor (`saturate` e afins), continuam no DOM.
- Na WebGPU, que não tem filtros, nós com vidro fosco também ficam no DOM.
- Um nó pintado remove o `backdrop-filter` CSS no DOM para evitar desfoque duplo no canvas.
- Um nó do DOM com backdrop filter passa a contar como cobertura sobre o que está abaixo dele, impedindo que itens posteriores sejam pintados embaixo.
- Fixtures que usavam `backdropFilter: { blur: 2 }` só para forçar fallback ao DOM (`wasm-layers.paprika.json` e testes de ordem de pintura) passaram a usar `saturate`.

A nova fixture `wasm-backdrop.paprika.json` testa um card fosco que recorta com traço e texto sobre faixas e um disco, um painel sobre texto, um painel meio transparente e um painel cortado pelo clip do pai. O `paprika-render` marca 1,0000 contra o Chrome, 0,24% dos pixels diferem em mais de 16 níveis na escala 2 e as pranchas batem a olho. `TestSidecarMatchesChromium` valida o resultado.

Na escala 2 (1320×720), a prancha de fundo desfocado renderiza em 25 ms, contra 15 ms da prancha de desfoque de camada, porque cada um dos quatro fundos repinta o que está atrás dele dentro da própria caixa.

## Texto na grade de pixels (2026-11-30)

Medições em 132 nós de texto em Inter (96 com uma linha e 36 com duas ou três; tamanhos de 11 a 32; alturas de linha de 1,2 a 1,6; topos em quartos e décimos de pixel; nós de uma linha nas escalas 1 e 2) mostraram como o Chromium posiciona linhas de base: topo da linha mais meia entrelinha arredondada para baixo mais ascendente, com ascendente e descendente arredondadas para pixels inteiros e altura de linha truncada em 1/64 px (uma LayoutUnit), tudo na grade do dispositivo (na escala 2, as métricas arredondam no dobro do tamanho). Os glifos saem então em uma linha inteira do dispositivo.

`textGlyphRun` nos dois cores passou a calcular linhas de base dessa forma com a opção `deviceScale` (`DeviceScale` em Go): o canvas envia `devicePixelRatio` e o servidor envia a escala do screenshot. O renderizador Rust arredonda a linha de base de cada glifo para uma linha inteira do dispositivo na CPU e na GPU quando o texto não está girado nem inclinado.

Todas as linhas de base medidas agora coincidem com a linha do Chromium (antes, cerca de um terço caía uma linha abaixo). Pixels com mais de 16 níveis de diferença contra o Chromium:

| Prancha | Escala 1 (antes → depois) | Escala 2 (antes → depois) |
|---|---|---|
| `wasm-text` | 1,39% → 0,94% | 0,92% → 0,58% |
| `brand` | 1,75% → 1,42% | 1,69% → 1,57% |
| `styles` | 4,68% → 4,50% | 4,57% → 4,20% |

No canvas, a diferença DOM contra WASM na prancha de estilos cai de 0,52% para 0,49%. O restante vem principalmente de bordas de caixa, que o Chromium também encaixa nos pixels do dispositivo.

## Caixas na grade de pixels (2026-11-30)

O Chromium encaixa caixas nos pixels do dispositivo antes de pintar (arredondando cada borda, de modo que a largura é a diferença entre as bordas arredondadas) e arredonda para baixo larguras de borda e outline para pixels inteiros do dispositivo, com mínimo de 1. Ele faz esse encaixe nas coordenadas do próprio elemento, antes de qualquer transform do CSS. Como o mundo do canvas é um elemento transformado, uma primeira tentativa de encaixar após a transformação de vista no Rust piorou o canvas: 1,9% dos pixels diferiram do DOM na prancha do botão, ante menos de 0,5%.

Os dois cores agora encaixam caixas ao montar a display list, na grade de `deviceScale` (antes chamada `textScale`; `DeviceScale` em Go). Frames, retângulos, elipses, imagens, pintura da caixa de texto, sombras, fundos desfocados e outlines recebem caixas encaixadas; traços internos, traços externos e centrais (desenhados pelo CSS como outline) e outlines recebem larguras encaixadas. Paths (cujos traços SVG o Chromium não encaixa) e glifos de texto mantêm posições exatas.

Pixels com mais de 16 níveis de diferença contra o Chromium (pranchas em pixels inteiros não mudam):

| Prancha | Escala 1 (antes → depois) | Escala 2 (antes → depois) |
|---|---|---|
| `brand` | 1,42% → 1,05% | 1,57% → 0,98% |
| `demo` | 0,72% → 0,50% | 0,39% → 0,28% |
| `styles` | 4,50% → 4,38% | 4,20% → 4,15% |

No canvas, a diferença DOM contra WASM na prancha de estilos cai de 0,49% para 0,46%. O que resta em `styles` é sobretudo o card de vidro (cujo backdrop filter usa `saturate` e ainda não saía sem o Chrome) e a fase dos traços tracejados e pontilhados, que o Chromium distribui ao longo de cada lado.

## Filtros de cor sem o Chrome (2026-12-01)

Seguindo a decisão para filtros, o sidecar passa a desenhar nós cujo `filter` ou `backdropFilter` inclui funções de matriz de cor (`saturate`, `grayscale`, `brightness`, `sepia`, `invert`, `hue-rotate`): o desfoque fica e as funções de cor são omitidas. `warnings` lista esses nós em linha própria ("color filters … are drawn without their effect on …"), separada dos nós não desenhados.

O core Go ganha a opção `Standalone` na display list, usada apenas pelo sidecar. Como um screenshot sem Chrome não tem DOM, um nó impossível de desenhar é pulado sem empurrar os nós acima dele para um DOM inexistente; os nós sobrepostos continuam pintando na ordem correta. O canvas WASM mantém as regras atuais, com filtros de cor no DOM.

Backdrop filters em elipses e paths continuam sem ser desenhados.

Em `styles`, os pixels com mais de 16 níveis de diferença contra o Chromium caem de 4,38% para 3,77% na escala 1 e de 4,15% para 3,52% na escala 2, porque o card de vidro passa a ser desenhado sem `saturate`. Todas as pranchas de fixture permanecem em 0,997 ou mais.

## Gradiente de página sem o Chrome (2026-12-01)

Antes, o sidecar desenhava páginas com fundo em gradiente em branco e emitia um aviso. O core Go agora recebe a página pela opção `Backdrop` da display list e a emite primeiro como um retângulo cobrindo a área do screenshot com o gradiente da página. O Chrome estende o gradiente do fundo do `body` sobre a mesma área, então ambos batem em 1,000 para gradientes de página linear, radial e cônico nas escalas 1 e 2.

Gradientes de página com uma cor de parada que o core não consegue converter para sRGB continuam saindo em branco com o aviso.

## Resultados da etapa 4 (2026-12-01)

O critério de paridade (decisão 2) passa: todas as 17 pranchas de `packages/e2e/fixtures` (incluindo `styles`) atingem 0,997 ou mais contra a captura do Chrome nas escalas 1 e 2. As menores notas são `wasm-strokes` (0,9973 na escala 1, 0,9982 na escala 2, pela fase do tracejado), `brand` (0,9996) e `wasm-text` (0,9995 na escala 2).

### Escolha do pintor

Em 2026-12-01, o mantenedor decidiu migrar todos os endpoints de uma vez e remover o Chrome imediatamente, sem mantê-lo na imagem enquanto o sidecar não desenha outras fontes. Sempre que o `paprika-render` estiver presente, ele atende `render_screenshot` (os dois renderizadores), `/api/screenshot`, os formatos raster de `export_image`, `compare_reference` e `fit_to_reference`.

Quando um Chromium também está disponível (por exemplo, rodando direto do código-fonte), qualquer screenshot cuja cena gere algum aviso no sidecar cai no Chromium, e `renderer: "wasm"` continua capturando o canvas real. Definir `PAPRIKA_PAINTER=chromium` envia todos os screenshots para o Chromium.

### Mudanças de imagem e API

- Uma imagem só (decisão 5): distroless `static` com `paprika`, `paprika-render`, `paprika-sync`, o app web e o cliente de health check. O download do Chrome, o estágio `rootfs` do Ubuntu, suas fontes e o `tini` saíram. `--target slim` monta a mesma imagem; `runtime` continua como nome padrão. O smoke test confirma que `render_screenshot` roda no `paprika-render` sem avisos e que `export_image` responde.
- `fit_to_reference` retorna `iou.rendered`, mantendo `iou.chromium` como apelido idêntico por uma versão (decisão 4).
- Perda conhecida e aceita: texto fora da Inter (outra família ou escritas que a Inter não cobre) fica fora dos screenshots na imagem de container, com aviso, e o Google Fonts não é consultado lá (continuação em PAP-A-122). `import_html {computed: true}` exige um Chromium instalado pelo usuário (decisão 3).

## Consequências

- O Paprika deixa de precisar de navegador no servidor. A imagem perde o Chrome, o `--no-sandbox`, as fontes do sistema e a memória reservada para o Chrome.
- O canvas GPU ganha texto e os recursos que antes eram exclusivos do CSS aos poucos, reduzindo os fallbacks ao DOM.
- As caixas de texto mudam de tamanho uma única vez com a medição real, uma alteração visível em documentos existentes registrada no CHANGELOG.
- O compositor de export em Go (PAP-A-100) permanece para exportação SVG em camadas e PDF até o renderizador Rust cobrir efeitos; depois pode sair ou ficar apenas para PDF.
- A pilha ganha mais código Rust (texto e efeitos), um segundo binário na imagem, um processo sidecar supervisionado pelo Go e gRPC (`grpc-go`, `tonic`, `prost`) com contrato `.proto` e código gerado nas duas linguagens. Sem o binário sidecar (um `go build` simples), o servidor mantém os fallbacks anteriores.
