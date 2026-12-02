[🇺🇸 English](../../en-US/adr/0012-server-render-without-chromium.md) | 🇧🇷 Português

# ADR 0012: Renderização no servidor sem Chromium

- **Status:** Aceito (escolha do mantenedor, 2026-11-30: opção C)
- **Data:** 2026-11-30
- **Código:** `crates/render`, `server/internal/server` (`screenshot.go`, `screenshot_canvas.go`, `webfonts.go`, `comparereference.go`, `fittoreference.go`, `mcp.go`), `server/internal/export`, `server/internal/core/layout.go`, `packages/core/src/displayList.ts`, `Dockerfile`
- **Backlog:** PAP-A-089 "Remover o Chromium da imagem" (P2; o mantenedor decidiu em 2026-11-27 que o Chromium sai da imagem)

## Contexto

A imagem `runtime` carrega o Chrome headless shell (159.0.8154.6) e o controla com chromedp. O Chrome é a maior parte da imagem, e por causa dele existem o `--no-sandbox`, o fechamento de `ldd` no `Dockerfile`, as fontes do sistema e a folga de memória em `memlimit.go`. A imagem `slim` não tem Chrome e, portanto, não tem `render_screenshot`. Medido na `main` 9cfe62e, o Chrome atende sete usos:

| Uso | Onde | Sem Chrome hoje |
|---|---|---|
| `render_screenshot` (DOM) | `mcp.go`, `Chrome.ScreenshotMode` | Ferramenta ausente |
| `render_screenshot {renderer: "wasm"}` | `screenshot_canvas.go`: o Chrome carrega a página do canvas e lê a camada WASM | Ferramenta ausente |
| `GET /api/screenshot` e o arquivo de PNGs | `http.go` | 404 |
| `compare_reference` | `comparereference.go` | Falha |
| `fit_to_reference`, o IoU "Chromium" que decide se grava | `fittoreference.go` | Falha |
| `export_image` raster (PNG, JPEG, WebP, AVIF) | `mcp.go` | Cai no compositor Go com aviso (PAP-A-100) |
| `import_html {computed: true}` | `Chrome.ComputedHTML` | Falha dizendo como instalar o Chromium |

Dois renderizadores já rodam sem Chrome, e nenhum dos dois chega a um screenshot:

- **Rust (`crates/render`, ADR 0002).** vello sobre WebGPU e `vello_cpu`, compilado para WASM, cerca de 1.100 linhas. Pinta só frames, rects, elipses e paths. `WASM_FALLBACK_RULES` em `displayList.ts` lista 20 motivos para um nó voltar ao DOM: texto, imagens, grupos, conectores e shapes; cantos desiguais; contornos ovais e de path; gradientes; cores fora do sRGB; outline; filtros e filtros de fundo; mais de uma sombra, sombra interna, sombra de path; traço tracejado; traço por fora ou centrado. A display list só existe em TypeScript.
- **Go (`server/internal/export`).** oksvg + rasterx com efeitos em camadas do PAP-A-100 (sombras, filtros, fundo). Lacunas conhecidas: sem preenchimento even-odd, sem `<image>`, e texto desenhado com `x/image` e as três espessuras da Inter embutidas, sem shaping nem fontes de reserva.

**O difícil é o texto.** O navegador posiciona o texto com as métricas reais da fonte. Os cores não fazem isso: `MeasureText` em `layout.go` (e `layout.ts`) usa um avanço médio de `0.552 × fontSize`. Um frame `hug` em volta de um rótulo é medido por essa estimativa em todo lugar, exceto no DOM. Um renderizador de servidor sem navegador precisa, então, fazer shaping com as fontes reais e quebrar as linhas como o Chromium. Sem isso, mudam os glifos e todas as caixas medidas por texto.

## Opções

| | A. Ampliar o compositor Go | B. Rust pinta, hospedado no Go via wazero | C. Rust pinta, como sidecar nativo (escolhida) |
|---|---|---|---|
| Quem pinta no servidor | `server/internal/export` (oksvg/rasterx) | `crates/render` compilado para WASM (`vello_cpu`), executado pelo wazero dentro do binário Go | `crates/render` nativo, um segundo processo ao lado do `paprika` (como roda o `paprika-sync`) |
| Texto | `go-text/typesetting` (porte do HarfBuzz) em Go | `parley` + `skrifa` em Rust, o mesmo código que a camada WASM do canvas usaria | Igual a B |
| Paridade com o canvas | Dois pintores, Go no servidor e Rust no navegador, igualados à mão. A paridade DOM×GPU já é reincidente | Um pintor só para o canvas GPU e o servidor. Cada lacuna fechada para o screenshot também fecha no canvas (o texto sai de `non-shape`) | Igual a B |
| Display list | Não precisa (parte do SVG) | Portada para Go, ou calculada no core TS e enviada junto. Proposta: porte em Go com testes golden contra `displayList.ts` | Igual a B |
| Imagem e processo | Um binário estático, como hoje | Um binário estático; o `.wasm` vai embutido | Dois binários; a imagem slim cresce com o binário Rust |
| Velocidade (a medir) | Rápido para paths, lento para blur | O wazero compila para código nativo em amd64 e arm64; espera-se 2–4× mais lento que o nativo. Ainda não medido | Nativa |
| Risco | oksvg não é mantido; even-odd e `<image>` pedem outro rasterizador | O wazero não autovetoriza com SIMD, então pranchas grandes podem ficar lentas | Supervisão de processo, um protocolo e um segundo alvo de build para distribuir |

**A recomendação era B; o mantenedor escolheu C (2026-11-30).** B e C dividem o pintor, então fechar uma lacuna uma vez atende o servidor e o canvas GPU. C roda nativo, sem runtime WASM entre Go e Rust e sem spike de velocidade, ao custo de um segundo binário e de um processo para supervisionar. O sidecar segue o `paprika-sync` (ADR 0004): mesmo arranjo de crate, mesmo estilo de supervisor em Go, mesmo estágio de build no `Dockerfile`.

## Decisões comuns a todas as opções

1. **A medição de texto passa a ser real nos cores.** `MeasureText` usa os avanços com shaping dos mesmos arquivos de fonte (Inter embutida mais o cache de Google Fonts do PAP-A-088), com o avanço médio como reserva para fontes que não estiverem disponíveis. Isso muda os tamanhos `hug` e o `get_bounds` de texto. Os goldens são regenerados uma vez, em PR próprio, com uma tabela de antes e depois.
2. **Portão antes de o Chrome sair.** Em cada prancha de `packages/e2e/fixtures` e na prancha de estilos, o renderizador novo tem similaridade de pelo menos 0,99 contra a captura atual do Chrome (a medida `visualdiff` usada no PAP-A-100). Até todas passarem, o Chrome segue padrão quando estiver presente, e o renderizador novo atende a `slim`.
3. **`import_html {computed: true}`** só funciona quando `PAPRIKA_CHROMIUM` aponta para um navegador que o usuário instalou. Ele sai da imagem, e o erro explica como instalar. Uma cascata CSS própria fica fora do escopo.
4. **`render_screenshot {renderer}`** mantém os nomes `dom` e `wasm`. Sem Chrome, os dois são atendidos pelo renderizador do servidor, e o resultado diz quem pintou. `fit_to_reference` renomeia o campo de IoU `chromium` para `rendered` e mantém `chromium` como apelido por uma versão.
5. **Uma imagem só.** Quando o portão passar, `runtime` e `slim` viram uma imagem (Go, `paprika-sync`, `paprika-render`, assets web; sem Chrome, sem fontes do sistema). O build frio perde o download do Chrome e o estágio de `ldd`.

## Etapas (opção C)

0. **Esqueleto do sidecar:** um binário nativo `paprika-render` a partir de `crates/render` (alvo `bin` atrás da feature `server`; pinta com `vello_cpu`), iniciado sob demanda por um supervisor Go em `server/internal/render`. Protocolo (escolha do mantenedor, 2026-11-30): uma API gRPC interna, `tonic` no Rust e `grpc-go` no Go, sobre um socket Unix que o supervisor cria num diretório privado (nunca TCP, então nada escuta na rede). Um contrato `proto/render/v1/render.proto` com `RenderService.Render(RenderRequest{items, paths, width, height, tx, ty, zoom, background, format}) → RenderResponse{data, width, height, format, warnings}` e o serviço de health padrão; deadline por chamada, reinício em caso de queda, `PAPRIKA_RENDER` para apontar o binário. Compilado na CI e copiado para as duas imagens. Os números de três pranchas de fixture entram neste ADR. **Feito (2026-11-30):** veja "Resultados da etapa 0" abaixo.
1. **Texto em Rust:** `parley` + `skrifa` com as fontes embutidas. Nós de texto e o texto de shapes passam para o canvas WASM (a regra `non-shape` encolhe). O `MeasureText` dos cores usa os avanços reais (decisão 1). **1a feita (2026-11-30):** medição real nos cores, veja "Resultados da etapa 1a" abaixo. **1b feita (2026-11-30):** o canvas WASM desenha texto simples em Inter. O core faz o layout do texto (linhas, posições dos glifos, linhas de base pelas métricas `hhea` da Inter) e manda os glifos numa tabela `texts` ao lado de `paths`; o lado Rust converte code points em glifos com o `skrifa` e preenche os contornos com o vello (GPU) ou o `vello_cpu`, sem hinting. Como o layout fica no core, o `parley` não é necessário para texto latino; ele volta só se scripts complexos precisarem de shaping. Texto com runs de rich text, link, outras famílias ou cores não sólidas continua no DOM (regras `text-runs`, `text-link`, `text-font`, `text-color`).
2. **Display list em Go**, com testes golden contra `displayList.ts`. O servidor Go renderiza pelo `paprika-render`, e a `slim` ganha `render_screenshot`. **2a feita (2026-11-30):** `server/internal/core/displaylist.go` monta a mesma display list que o `displayList.ts` (itens, tabela de paths, glifos do texto, conjuntos pintados e as regras de fallback), conferida item a item contra a saída do TypeScript nos documentos golden e em todas as pranchas de `packages/e2e/fixtures`. **2b feita (2026-11-30):** veja "Resultados da etapa 2b" abaixo.
3. **Fechar as regras de reserva** na ordem em que aparecem nas pranchas de fixture: imagens, gradientes, cantos desiguais e contornos, traço tracejado e posição do traço, sombras (várias, internas), filtros e fundo, outline, cores fora do sRGB. Cada regra removida aparece também no canvas GPU. **3a feita (2026-11-30):** veja "Resultados da etapa 3a" abaixo. **3b feita (2026-11-30):** veja "Resultados da etapa 3b" abaixo. **3c feita (2026-11-30):** veja "Resultados da etapa 3c" abaixo. **3d feita (2026-11-30):** veja "Resultados da etapa 3d" abaixo. **3e feita (2026-11-30):** veja "Resultados da etapa 3e" abaixo. Filtros, decisão do mantenedor com os números (2026-11-30): o renderizador em Rust desenha os dois desfoques, o de camada (3f) e o de fundo (3g); as funções de matriz de cor (saturate, grayscale, brightness, sepia, invert, hue-rotate), sem uso em nenhum documento do repositório, ficam no DOM e saem sem o efeito, com aviso, quando o Chrome sair. **3f feita (2026-11-30):** veja "Resultados da etapa 3f" abaixo. **3g feita (2026-11-30):** veja "Resultados da etapa 3g" abaixo.
4. **Portão e troca:** rodar o relatório de paridade (decisão 2). O renderizador do servidor vira o padrão, depois o Chrome sai da imagem e as duas imagens se juntam (decisão 5). **Feito (2026-12-01):** veja "Resultados da etapa 4" abaixo.

## Resultados da etapa 0 (2026-11-30)

- O `paprika-render` tem 3,1 MB (release, glibc, sem strip adicional). A display list em `items` é o mesmo `Float32Array` plano (25 floats por item) e a mesma tabela de paths que a camada WASM do canvas recebe, então o sidecar pinta exatamente o que o canvas GPU pinta hoje: só formas, ainda sem texto.
- O cliente Go em `server/internal/render` inicia o sidecar no primeiro uso, espera o health check gRPC (cerca de 20 ms) e o reaproveita. Uma chamada tem deadline de 60 s se quem chama não der um; um sidecar que morreu é reiniciado uma vez e a chamada é repetida. Fechar o cliente fecha o stdin do sidecar, que sai e apaga o próprio socket.
- Tempo de uma chamada `Render` para PNG, pelo socket, com a display list do `packages/core` nas pranchas de fixture (container de 4 vCPU, sem GPU, mediana de 7):

| Prancha | Itens | Tamanho na escala 1 | Escala 1 | Escala 2 |
|---|---|---|---|---|
| `brand.paprika.json` | 326 | 1120×2240 | 13 ms | 76 ms |
| `demo.paprika.json` | 17 | 780×760 | 3 ms | 11 ms |
| `styles.paprika.json` | 84 | 1056×1000 | 4 ms | 17 ms |

## Resultados da etapa 1a (2026-11-30)

- O `MeasureText` dos dois cores (`packages/core/src/textMetrics.ts`, `server/internal/core/textmetrics.go`) usa os avanços por caractere dos três arquivos da Inter embutidos e o kerning deles para texto latino (U+0020–U+007E, U+00A0–U+017F), com os pesos casados como as faixas do `@font-face` servido (100–499 Regular, 500–649 SemiBold, 650–900 Bold). Famílias monoespaçadas usam 0,6 em; as outras famílias mantêm o avanço médio até seus arquivos serem medidos.
- As linhas quebram como `white-space: pre-wrap; overflow-wrap: anywhere` no Chromium: depois dos espaços, os espaços finais ficam pendurados, uma palavra maior que a caixa quebra por caractere, e o espaçamento entre letras vem depois de cada caractere.
- As tabelas são geradas por `scripts/fonts/gen-metrics.py` (fontTools e HarfBuzz, fixados em `scripts/fonts/requirements.txt`) em `packages/core/src/fontMetrics.ts` e `server/internal/core/fontmetrics_data.go`, cerca de 83 KB cada.
- O `text-bounds.e2e.test.ts` compara o `get_bounds` com o DOM para texto `hug` em cinco pares de tamanho e peso e para texto que quebra: todos os casos ficam dentro de 0,5 px. Os goldens foram regenerados no mesmo PR. Largura de um rótulo `hug`, antes e depois:

| Texto | Tamanho/peso | Antes (px) | Depois (px) |
|---|---|---|---|
| Button | 14/600 | 46.4 | 44.5 |
| Get started | 16/600 | 97.2 | 86.4 |
| Throw in a little spice | 24/700 | 304.7 | 247.7 |
| Settings | 13/400 | 57.4 | 50.1 |
| The quick brown fox jumps over the lazy dog | 16/400 | 379.8 | 339.8 |
| WAVY AVATAR | 20/700 | 121.4 | 146.4 |
| iiiiiiii | 16/400 | 70.7 | 31.0 |
| MMMMMMMM | 16/400 | 70.7 | 115.6 |

## Resultados da etapa 2b (2026-11-30)

- O pedido de render leva a tabela `texts`, e o `paprika-render` embute as três faces da Inter, então o sidecar desenha texto como o canvas GPU.
- Sem o Chrome e com o `paprika-render` encontrado (ao lado do `paprika` ou por `PAPRIKA_RENDER`), o servidor Go monta a display list com o core Go e desenha pelo sidecar o `render_screenshot` (os dois renderizadores), o `/api/screenshot`, o `compare_reference` e o `fit_to_reference`. O resultado diz `painter: "paprika-render"` e lista em `warnings` os nós que o sidecar ainda não desenha, agrupados pela regra de fallback. Com o Chrome presente, o Chrome continua desenhando (decisão 2). A imagem `slim` agora tem `render_screenshot`, e o smoke test dela confere.
- Similaridade do `paprika-render` contra a captura atual do Chrome (a medida do `visualdiff`, limiar 0,2), canvas inteiro em escala 1:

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
| `styles.paprika.json` | 0,9792 | gradientes, filtros, desfoque de fundo, sombras empilhadas, e os nós desenhados por cima deles |
| `wasm-layers.paprika.json` | 0,8605 | traços tracejados e um rótulo em Georgia (regras `non-solid-stroke-style`, `text-font`), e os nós desenhados por cima deles |

## Resultados da etapa 3a (2026-11-30)

- O item da display list passa de 25 para 32 números: os outros três raios de canto, a posição do traço (dentro, centro, fora), os comprimentos do traço e do vão e uma marca de pontilhado. O `displayList.ts` e o `displaylist.go` escrevem; o `crates/render` lê para o canvas WASM (CPU e GPU) e para o `paprika-render`.
- Frames, retângulos e elipses com quatro raios diferentes, traço `dashed` ou `dotted`, ou traço `center` ou `outside` passam a ser desenhados pelo Rust em vez do DOM. Os raios encolhem como no CSS quando somam mais que um lado, o traço no centro ou por fora segue a forma aumentada de metade ou de toda a largura, o tracejado tem 3w de traço e 2,5w de vão com ponta reta, e o pontilhado tem pontos redondos, um a cada 2w. Um frame que recorta com cantos desiguais recorta os filhos nessa forma, então eles também ficam no canvas WASM.
- Regras removidas: `uneven-corners`, `under-uneven-frame`, `non-solid-stroke-style`. O que sobra delas: `uneven-corner-shadow` (sombra sob cantos desiguais, até a etapa 3 chegar às sombras) e `stroke-position` só para path com traço fora do centro.
- Nova fixture `wasm-strokes.paprika.json` (cantos desiguais, tracejado, pontilhado, traço por fora e no centro, elipse com traço por fora, frame que recorta com cantos desiguais): o `paprika-render` marca 0,9973 contra o Chrome, e o `TestSidecarMatchesChromium` mantém em 0,99 ou mais. As outras pranchas mantêm as notas da etapa 2b; na `wasm-layers.paprika.json` os nós tracejados ganharam desfoque de fundo para a prancha continuar testando o que ela testa, a ordem das camadas entre DOM e WASM.

## Resultados da etapa 3b (2026-11-30)

- Dois tipos de item entram na display list: `6`, uma sombra externa sozinha, e `7`, uma sombra interna. Os dois levam a geometria da caixa e uma sombra nos campos de sempre; o item de sombra interna também leva a largura do traço interno, porque o CSS desenha a sombra interna por dentro da borda.
- A primeira sombra externa do nó continua no item dele. As outras sombras externas vêm antes, da última para a primeira, como o CSS empilha o `box-shadow`. Com sombra interna o nó se divide: o preenchimento (e a primeira sombra externa), depois as sombras internas, da última para a primeira, depois o traço. Um frame que recorta empilha o recorte junto com o item do traço, então os filhos ficam acima das sombras internas.
- O `crates/render` desenha a sombra interna com o retângulo arredondado desfocado do vello no modo invertido (`draw_blurred_rounded_rect_in` na GPU, `fill_blurred_rounded_rect_in` no `vello_cpu`), recortado na caixa de padding.
- Regras: `several-shadows` sai. `inner-shadow` passa a cobrir só os nós que não são frame nem retângulo (os cantos elípticos de uma elipse não são um retângulo arredondado). `non-solid-shadow-color` confere todas as sombras em vez da primeira.
- Nova fixture `wasm-shadows.paprika.json` (três sombras empilhadas, sombra interna num retângulo, um frame neumórfico com traço interno, uma elipse com duas sombras, um card com sombra externa e interna, um frame que recorta com sombra interna e um filho): o `paprika-render` marca 1,0000 contra o Chrome, e o `TestSidecarMatchesChromium` confere. A `styles.paprika.json` vai de 0,9792 para 0,9811; o que falta nela é gradiente, filtro e desfoque de fundo.

## Resultados da etapa 3c (2026-11-30)

- A display list ganha uma quarta tabela, `gradients`, ao lado de `paths` e `texts`: uma linha por preenchimento em gradiente, `<tipo> <ângulo> <cx> <cy> <raio>`, depois um grupo `<offset> <r> <g> <b> <a>` por parada, em ordem de offset. O item passa para 33 números; o campo 32 é a linha do gradiente mais um (0 quando não há). O pedido de render (`gradients = 11` no `render.proto`) e o `setScene` do WASM levam a tabela.
- O `crates/render` monta o gradiente do peniko a partir da caixa do nó como o CSS: o linear passa pelo centro na direção do ângulo do CSS ao longo de `|w sen a| + |h cos a|`; o radial é uma elipse de `raio × w` por `raio × h` em `(cx, cy)`, desenhada como um círculo unitário sob uma transformação do pincel; o cônico começa no ângulo do CSS (0 em cima, sentido horário), também por transformação do pincel. As cores interpolam em sRGB pré-multiplicado, o padrão do CSS, e o gradiente substitui o preenchimento como o `background` faz no DOM.
- A regra `gradient` passa a cobrir só gradiente em outros nós (path, texto) e gradiente com parada fora das cores sólidas clássicas.
- Nova fixture `wasm-gradients.paprika.json` (linear em 0, 90 e 135 graus, radial fora do centro, cônico a partir de 30 graus, um degradê até o transparente, um card que recorta com traço e sombra, uma elipse radial, um nó meio transparente): o `paprika-render` marca 1,0000 contra o Chrome, e o `TestSidecarMatchesChromium` confere. A `styles.paprika.json` vai de 0,9811 para 0,9936; o que falta nela é filtro e desfoque de fundo. Uma primeira versão começava a varredura do cônico num ângulo negativo, e o `vello_cpu` preenchia parte da volta com uma cor só; a medida do `visualdiff` ainda dava 1,0000, então a prancha também foi comparada a olho e um teste em Rust agora confere a volta.

## Resultados da etapa 3d (2026-11-30)

- O outline não precisa de tipo de item novo. Quando o traço do nó é interno (ou não existe), o outline é um traço `outside` na caixa aumentada pelo `offset`, com os raios dos cantos aumentados do mesmo jeito, desenhado depois do nó (depois dos filhos de um frame, como o Chrome pinta outlines). Quando o traço do nó é no centro ou por fora, o DOM já usa o outline do CSS para o traço e escreve o outline como um `box-shadow` em anel (spread = largura), então a display list o acrescenta como mais uma sombra externa, abaixo das outras.
- Cores: a display list passa a resolver toda cor que o core entende (`oklch()`, `color(display-p3 …)`, `color(srgb …)`, `color-mix()`, as cores nomeadas que ele conhece) para sRGB de 8 bits com a mesma conversão das verificações de contraste, cortando os canais fora da gama. Cor que o core não entende (`hsl()`, outras cores nomeadas) continua no DOM.
- Regras: `outline` passa a cobrir só paths; nova `non-solid-outline-color`. As regras `non-solid-*` e `text-color` mantêm os ids, mas agora significam "uma cor que o core não resolve".
- Nova fixture `wasm-outlines.paprika.json` (sólido, tracejado com offset, uma elipse, outline pontilhado num frame que recorta com cantos desiguais, offset negativo, texto, Display P3, `color(srgb …)`, `color-mix()` num preenchimento e numa sombra, um `oklch()` fora da gama, e um outline ao lado de um traço por fora): o `paprika-render` marca 1,0000 contra o Chrome, e os pixels amostrados batem exatamente com o Chrome, inclusive o verde fora da gama. O `TestSidecarMatchesChromium` confere.
- Achado no caminho, deixado para a etapa 4: o Chrome arredonda a largura de borda e outline para pixels do dispositivo (abaixo de 1 vira 1, acima arredonda para baixo: 1,7 desenha 1, 2,7 desenha 2). O renderizador em Rust desenha a largura exata, e por isso a `wasm-fractional-path.paprika.json` fica em 0,9937 com o outline de 0,3 px agora desenhado.

## Resultados da etapa 3e (2026-11-30)

- Imagem é um tipo novo de item (8). Primeiro vêm o preenchimento do nó, a primeira sombra externa e as sombras internas, depois a figura na caixa de conteúdo (dentro de um traço interno, com os raios dos cantos reduzidos pela largura do traço), depois o traço e o outline, que é a ordem em que o Chrome pinta um `<img>`. O item leva o `fit` (`cover`, `contain`, `fill`) e o índice da figura numa nova tabela `images` de origens; o renderizador centraliza a figura como o `object-fit` faz e a recorta na caixa de conteúdo arredondada.
- A display list só nomeia a figura; quem decodifica é o hospedeiro. O servidor Go decodifica a data URL (PNG, JPEG com a orientação do EXIF, WebP, AVIF) e manda RGBA sem pré-multiplicar num novo `repeated Image images = 12` do proto, dentro de um limite de 192 MiB por chamada. O navegador decodifica com `createImageBitmap` e entrega os pixels ao renderizador WASM uma vez (`addImage`, `removeImage` e os ids no `setScene`); até a figura ser decodificada, o nó fica no DOM, e uma figura que não decodifica fica lá de vez.
- A amostragem é bilinear (`ImageQuality::Medium`), mais perto do Chrome que a bicúbica nesta prancha: 0,19% dos pixels diferem em mais de 16 níveis, contra 0,32% com a bicúbica.
- Nova regra `image-source`: URL remota (o servidor teria de baixá-la, e o navegador não consegue ler de volta uma figura de outra origem), GIF (pode ser animado) e SVG ficam no DOM. Sem o Chromium, uma figura que não decodifica aparece como `image-decode` em `warnings`.
- Nova fixture `wasm-images.paprika.json` (os três fits, um recorte redondo, traço com sombra, traço no centro com cantos desiguais vindo de um asset, sombra interna com outline sobre uma faixa vazia do `contain`, um PNG meio transparente com opacidade 0,7, um AVIF girado, um JPEG reduzido e um WebP ampliado): o `paprika-render` marca 1,0000 contra o Chrome e as pranchas batem a olho; a maior diferença fica nas figuras ampliadas, onde o filtro do Chrome guarda um pouco mais dos pixels da origem. O `TestSidecarMatchesChromium` confere. A cena `images` da conferência na GPU agora usa um PNG, então o `pnpm test:gpu` cobre o caminho da GPU.
- Achado no caminho: um nó pintado pela camada WASM mantinha o `outline` do CSS no DOM, então traço no centro, traço por fora e outline eram desenhados duas vezes; agora o DOM o descarta junto com o resto da pintura.
- A opção `hidden` da display list passa a valer para qualquer nó, não só texto: o canvas a usa para manter no DOM uma imagem cuja figura ainda está sendo decodificada.

## Resultados da etapa 3f (2026-11-30)

- Os números por trás da decisão: nos 20 documentos do repositório havia 3 desfoques de camada e 3 desfoques de fundo (um com `saturate`), todos em fixtures de teste, e nenhuma função de matriz de cor. Um protótipo com a camada de filtro gaussiano do `vello_cpu` contra o `filter: blur()` do Chrome em 4, 8 e 16 px diferiu em no máximo 5 níveis de 255.
- Um nó com `filter.blur` abre uma camada de filtro (novo tipo de item 9, o desvio padrão no campo 19) antes da sua pintura e a fecha (tipo 3, como um recorte) depois dos filhos e do outline, então o desfoque cobre a subárvore como no CSS. Quem desenha é o `vello_cpu`, então o `paprika-render` e o canvas na CPU desfocam. O vello em WebGPU não tem filtros: ali o canvas monta a display list com `blur: false`, e os nós desfocados ficam no DOM.
- A regra `filter` passa a cobrir só as funções de matriz de cor. Um nó pintado mantém o `filter` do CSS no DOM, onde a pintura dele é transparente, então os filhos que o DOM ainda pinta são desfocados por ele.
- Nova fixture `wasm-filters.paprika.json` (um retângulo arredondado, uma elipse, um card que recorta com traço, sombra e filhos, uma imagem, texto, e um nó meio transparente desfocado sobre um nítido): o `paprika-render` marca 1,0000 contra o Chrome, 0,23% dos pixels diferem em mais de 16 níveis na escala 2, e as pranchas batem a olho. O `TestSidecarMatchesChromium` confere.
- Na prancha de estilos, o card Aurora, que ficava acima de três brilhos desfocados no DOM e por isso também ficava no DOM, agora é pintado no WASM. O texto dele traz junto a diferença conhecida de subpixel no texto (o Chrome encaixa texto e bordas de caixa nos pixels do dispositivo, a tratar antes da etapa 4), então a conferência DOM contra WASM dessa prancha passa de menos de 0,5% para menos de 0,6% dos pixels.

## Resultados da etapa 3g (2026-11-30)

- Um frame, retângulo ou imagem com `backdropFilter.blur` ganha um item de fundo (novo tipo 10: a caixa e os cantos do nó, o desvio padrão no campo 19) antes da própria pintura. O `vello_cpu` não tem backdrop filter, então o renderizador da CPU pinta, num pixmap à parte do tamanho da caixa do nó no dispositivo, todos os itens que vêm antes dele, e desenha esse pixmap de volta recortado na forma do nó, dentro de uma camada de filtro de desfoque, com o pixmap espelhado além das bordas. O Chrome amostra o fundo do mesmo jeito (borda espelhada dentro da caixa do elemento), e é essa borda que faz o desfoque bater.
- Elipses e paths com backdrop filter, e backdrop filters com funções de cor (`saturate` e afins), ficam no DOM. Na WebGPU, que não tem filtros, os nós com vidro fosco também ficam no DOM. Um nó pintado perde o `backdrop-filter` do CSS no DOM, para o canvas não ser desfocado duas vezes. Um nó do DOM com backdrop filter agora conta como cobrindo o que está embaixo dele, então nada que vem depois é pintado abaixo dele.
- As fixtures que usavam `backdropFilter: { blur: 2 }` só para mandar um nó para o DOM (`wasm-layers.paprika.json` e os testes de ordem de pintura) agora usam `saturate`.
- Nova fixture `wasm-backdrop.paprika.json` (um card fosco que recorta, com traço e texto, sobre faixas e um disco, um painel sobre texto, um painel meio transparente e um painel cortado pelo clip do pai): o `paprika-render` marca 1,0000 contra o Chrome, 0,24% dos pixels diferem em mais de 16 níveis na escala 2, e as pranchas batem a olho. O `TestSidecarMatchesChromium` confere.
- Custo: a prancha renderiza em 25 ms na escala 2 (1320×720), contra 15 ms da prancha de desfoque de camada, porque cada um dos quatro fundos pinta de novo o que está atrás dele, mas só dentro da própria caixa.

## Texto na grade de pixels (2026-11-30)

- Medido em 132 nós de texto em Inter (96 com uma linha, 36 com duas ou três; tamanhos de 11 a 32, alturas de linha de 1,2 a 1,6, topos em quartos e décimos de pixel; os de uma linha nas escalas 1 e 2), o Chromium põe a linha de base em: o topo da linha, mais a meia entrelinha arredondada para baixo, mais a ascendente, com ascendente e descendente arredondadas cada uma para pixels inteiros e a altura de linha truncada em 1/64 px (uma LayoutUnit), tudo na grade do dispositivo (na escala 2 as métricas arredondam no dobro do tamanho); os glifos então saem numa linha inteira do dispositivo.
- O `textGlyphRun` (nos dois cores) agora calcula as linhas de base assim, com uma opção `deviceScale` (`DeviceScale` em Go): o canvas passa o `devicePixelRatio`, o servidor passa a escala do screenshot. O renderizador Rust arredonda a linha de base de cada glifo no dispositivo para uma linha inteira quando o texto não está girado nem inclinado, na CPU e na GPU.
- Resultado: toda linha de base medida cai na linha do Chromium (antes, cerca de um terço ficava uma linha abaixo). Pixels com mais de 16 níveis de diferença contra o Chromium: `wasm-text` de 1,39% para 0,94% na escala 1 e de 0,92% para 0,58% na escala 2, `brand` de 1,75% para 1,42% e de 1,69% para 1,57%, `styles` de 4,68% para 4,50% e de 4,57% para 4,20%. No canvas, a conferência DOM contra WASM da prancha de estilos vai de 0,52% para 0,49%. O que sobra é principalmente borda de caixa, que o Chromium também encaixa nos pixels do dispositivo: o próximo passo.

## Caixas na grade de pixels (2026-11-30)

- O Chromium encaixa a caixa nos pixels do dispositivo antes de pintá-la (cada borda arredondada, então a largura é a diferença das bordas arredondadas) e arredonda para baixo as larguras de borda e de outline para pixels inteiros do dispositivo, no mínimo um. Ele faz isso nas coordenadas do próprio elemento, antes de qualquer transform do CSS: no canvas o mundo é um elemento transformado, então encaixar depois da transformação da vista (uma primeira tentativa, no renderizador Rust) piorou o canvas, 1,9% dos pixels diferentes do DOM na prancha do botão em vez de menos de 0,5%.
- Os dois cores agora fazem isso ao montar a display list, na grade de `deviceScale` (antes `textScale`; `DeviceScale` em Go): frames, retângulos, elipses, imagens, a pintura da caixa do texto, sombras, fundos desfocados e outlines recebem a caixa encaixada, e traços internos, traços externos e centrais (desenhados pelo CSS como outline) e outlines recebem a largura encaixada. Paths, cujos traços em SVG o Chromium não encaixa, e os glifos de texto mantêm as posições exatas.
- Pixels com mais de 16 níveis de diferença contra o Chromium (escala 1 / escala 2): `brand` de 1,42% para 1,05% / de 1,57% para 0,98%, `demo` de 0,72% para 0,50% / de 0,39% para 0,28%, `styles` de 4,50% para 4,38% / de 4,20% para 4,15%; as pranchas em pixels inteiros não mudam. No canvas, a conferência DOM contra WASM da prancha de estilos vai de 0,49% para 0,46%. O que sobra em `styles` é principalmente o card de vidro, cujo backdrop filter tem `saturate` e por isso não é desenhado sem o Chrome, e a fase dos traços tracejados e pontilhados, que o Chromium distribui ao longo de cada lado.

## Filtros de cor sem o Chrome (2026-12-01)

- Como decidido para os filtros, o sidecar agora desenha um nó cujo `filter` ou `backdropFilter` tem funções de matriz de cor (saturate, grayscale, brightness, sepia, invert, hue-rotate): o desfoque fica e as funções de cor saem. `warnings` cita esses nós numa linha própria ("color filters … are drawn without their effect on …"), separada dos nós que ele não desenha.
- O core Go ganhou a opção `Standalone` da display list para isso, usada só pelo sidecar. Um screenshot sem o Chrome não tem DOM, então um nó que não dá para desenhar é pulado sem mandar os nós por cima dele para um DOM que não existe: eles são desenhados na ordem deles. O canvas WASM mantém as regras como estão, com os filtros de cor no DOM.
- Backdrop filter em elipse ou path continua sem ser desenhado.
- Pixels com mais de 16 níveis de diferença contra o Chromium em `styles`: de 4,38% para 3,77% na escala 1, de 4,15% para 3,52% na escala 2 (o card de vidro agora é desenhado, sem o `saturate`). As pranchas de fixture continuam em 0,997 ou mais.

## Gradiente de página sem o Chrome (2026-12-01)

- Uma página com fundo em gradiente era desenhada em branco pelo sidecar, com um aviso. O core Go agora recebe a página na opção `Backdrop` da display list e a emite primeiro, como um retângulo sobre a área do screenshot, preenchido com o gradiente da página. O Chrome estende o gradiente do fundo do `body` sobre a mesma área, então os dois batem: 1,000 em gradientes de página linear, radial e cônico nas escalas 1 e 2.
- Um gradiente de página com uma cor de parada que o core não converte para sRGB continua desenhado em branco, com o aviso.

## Resultados da etapa 4 (2026-12-01)

- O portão (decisão 2) passa: toda prancha de `packages/e2e/fixtures` (17, com a prancha de estilos) marca 0,997 ou mais contra a captura do Chrome nas escalas 1 e 2. As mais baixas são `wasm-strokes` (0,9973 / 0,9982, fase do tracejado), `brand` (0,9996) e `wasm-text` (0,9995 na escala 2).
- O mantenedor escolheu (2026-12-01) trocar tudo de uma vez, em vez de manter o Chrome na imagem até o sidecar desenhar outras fontes. Então o `paprika-render` desenha sempre que está presente: `render_screenshot` (os dois renderizadores), `/api/screenshot`, os formatos raster do `export_image`, `compare_reference` e `fit_to_reference`.
- Com um Chromium também presente (rodando do código), um screenshot cuja cena tem algo que o sidecar não desenha (qualquer aviso) vai para o Chromium, e o `renderer: "wasm"` continua capturando o canvas real lá. `PAPRIKA_PAINTER=chromium` manda todo screenshot para o Chromium.
- Uma imagem só (decisão 5): distroless `static`, com `paprika`, `paprika-render`, `paprika-sync`, o app web e o cliente do health check. O download do Chrome, o estágio `rootfs` do Ubuntu, as fontes dele e o `tini` saíram. `--target slim` monta a mesma imagem; `runtime` continua sendo o nome padrão. O smoke test confere que o `render_screenshot` é desenhado pelo `paprika-render` sem aviso, e que o `export_image` responde.
- O `fit_to_reference` informa `iou.rendered`; `iou.chromium` é o mesmo par, mantido por uma versão (decisão 4).
- Perda conhecida, aceita: texto fora da Inter (outra família, ou escritas que a Inter não cobre) fica fora dos screenshots na imagem, com aviso, e o Google Fonts não é consultado lá. Continuação: PAP-A-122. O `import_html {computed: true}` precisa de um Chromium instalado pelo usuário (decisão 3).

## Consequências

- O Paprika deixa de precisar de navegador no servidor. A imagem perde o Chrome, o `--no-sandbox`, as fontes do sistema e a memória reservada para o Chrome.
- O canvas GPU ganha texto e o resto dos recursos que hoje são só CSS, aos poucos, e a reserva no DOM encolhe.
- As caixas de texto mudam de tamanho uma vez, quando a medição real entrar. É uma mudança visível em documentos existentes, avisada no CHANGELOG.
- O compositor de export em Go (PAP-A-100) continua para o export SVG em camadas e para o PDF até o renderizador Rust cobrir os efeitos; depois sai, ou fica só para o PDF.
- Mais código Rust (texto, efeitos), um segundo binário na imagem, um processo para o servidor Go supervisionar, e gRPC (`grpc-go`, `tonic`, `prost`) com um contrato `.proto` e código gerado nas duas linguagens. Sem o binário (um `go build` simples), o servidor mantém as reservas de hoje.
