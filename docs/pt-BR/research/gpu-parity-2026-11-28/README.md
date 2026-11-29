[🇺🇸 English](../../../en-US/research/gpu-parity-2026-11-28/README.md) | 🇧🇷 Português

# Paridade DOM × WASM/GPU numa GPU real (2026-11-28)

A verificação do portão da v0.1.0 para PAP-A-012 e PAP-A-096. O CI só compara DOM e WASM no vello_cpu, porque o Chromium headless não tem adaptador WebGPU de hardware. Esta rodada usou a máquina do mantenedor, uma GPU real e um Chrome com janela. Comparou cada cena de paridade nos três renderizadores, achou uma divergência só da GPU e a corrigiu.

## Veredito

- **Uma divergência real da GPU, corrigida.** Antes da correção, 67 das 88 variantes tinham pixels em que a captura da GPU era mais clara que todos os pixels em volta na captura do vello_cpu: de 0,1 % a 6,4 % do viewport, pior em `fixture:demo`. A causa está em `crates/render`: a saída do vello na GPU tem alfa direto, mas a superfície do canvas é premultiplicada, e a cópia não convertia. Toda borda suavizada sobre o canvas vazio saía mais clara que a própria forma, como uma costura nas bordas de quadros e formas. Depois da correção, 0 de 88 variantes diferem do vello_cpu (pior caso 0,001 %).
- **Nenhuma forma some na GPU** (PAP-A-012). A fixture do PAP-A-012 (`wasm-gpu-blank`, o quadro da baleia), os 4 workspaces reais (até 18.451 nós) e todas as cenas foram pintados por inteiro em WebGPU, sem perda de dispositivo nem erro do wgpu. O quadro em branco de 2026-11-24 não se reproduziu nesta máquina. Ele já não se reproduzia nesta RTX 5090 antes, então continua aberto para a outra máquina e não é fechado por esta rodada.
- **O que sobra é DOM × vello, não a GPU.** Depois da correção, DOM × GPU é igual a DOM × CPU a menos de 0,03 ponto percentual em todas as variantes. As diferenças restantes (até 2,15 % dos pixels acima da tolerância a 180–195 % de zoom, em traços de 1–2 px e bordas fracionárias) são as mesmas no vello_cpu, que o CI só verifica perto de 100 % com o `wasm.e2e`. Ficam registradas como item novo do backlog (PAP-A-105), sem correção aqui.

## Ambiente

| Campo | Valor |
|---|---|
| GPU | NVIDIA GeForce RTX 5090 (GB202, Blackwell), 32 GB, driver 595.99.02 (a GPU ativa em `chrome://gpu`); AMD Radeon (iGPU Granite Ridge) também presente, sem uso |
| SO | Linux 7.0.0-44-generic, GNOME em Wayland |
| Navegador | Google Chrome 158.0.8127.88 com janela, aberto pelo Playwright 1.65.1 com `--enable-unsafe-webgpu --ignore-gpu-blocklist` |
| `chrome://gpu` | WebGPU: Hardware accelerated; WebGL, Canvas, Compositing, Rasterization: Hardware accelerated; GL_RENDERER ANGLE (NVIDIA GeForce RTX 5090, OpenGL ES 3.2 NVIDIA 595.99.02); Dawn no backend Vulkan da RTX 5090 |
| Adaptador WebGPU visto pela página | `vendor: nvidia`, `architecture: blackwell`, `isFallbackAdapter: false` (não é SwiftShader). A camada informou `data-backend="webgpu"` nas 88 capturas de GPU |
| Headless | `--headless` com todas as combinações de flags testadas (Vulkan, ANGLE Vulkan, ozone headless) fica **sem adaptador**; com ANGLE gl-egl recebe SwiftShader (`isFallbackAdapter: true`), que o renderizador recusa. Por isso a suíte abre o navegador com janela |
| Paprika | worktree da `origin/main` `dc1c5b2` + esta branch, servidor Go compilado do worktree, um servidor novo por cena (a instância Docker na 4777 não foi tocada) |
| Viewport | 1280 × 800, fator de escala 1, viewport do canvas 710 × 753 px (painéis abertos) |

## Método

`pnpm test:gpu` (`packages/e2e/test/gpu/gpu-parity.test.ts`, novo). Para cada cena, sobe um servidor com o documento. Para cada variante (tema claro e escuro; zoom de encaixe e três passos de zoom, 1,25³ ≈ 1,95×), abre um contexto novo do navegador e captura o viewport do canvas três vezes: `?renderer=dom`, `?renderer=cpu` e `?renderer=gpu`. Antes de cada captura, espera a câmera ficar parada por 300 ms. Confere que as três capturas têm a mesma câmera e o mesmo tema, e esconde as barras, os overlays de seleção e hover e as dicas (tooltips), que nenhum renderizador pinta.

Três comparações por variante, com a medida do `wasm.e2e` (um pixel difere quando um canal se afasta mais de 40):

- **DOM × GPU**: o que a pessoa vê ao trocar de renderizador. Também medido depois de um desfoque 3×3 nas duas imagens (o `slack` do `wasm.e2e`), para que um deslocamento de borda abaixo de um pixel não conte.
- **DOM × CPU**: a linha de base que o CI verifica. O que a GPU acrescenta a ela é da GPU.
- **CPU × GPU, fora da faixa**: fração de pixels da GPU fora da faixa de cor da vizinhança 3×3 na captura da CPU por mais de 12. Diferenças de suavização entre os dois rasterizadores ficam dentro dessa faixa. Um erro de composição (alfa errado, costura, forma faltando) não fica.

O portão (o teste falha se não passar): backend `webgpu`, nenhum erro da página ou do wgpu, CPU × GPU fora da faixa < 0,05 %, e DOM × GPU ≤ DOM × CPU + 0,1 ponto percentual. Vereditos informados: `ok` (DOM × GPU < 0,5 %), `aa-only` (acima de 0,5 % só antes do desfoque), `dom-vs-vello` (acima de 0,5 % também depois do desfoque, e o vello_cpu mostra o mesmo), `gpu-divergent` (portão falhou).

Cenas: dez quadros sintéticos (`packages/e2e/test/gpu/scenes.ts`), as oito fixtures de `packages/e2e/fixtures` (incluindo `wasm-layers`, `bezier` e o layout fracionário com bordas do PAP-A-065, como pede o PAP-A-096), e os quatro workspaces do Paprika local do mantenedor. Eles foram exportados de uma cópia do volume Docker, só para leitura, via `PAPRIKA_GPU_EXTRA`, e não vão para o git. 22 cenas × 4 variantes = 88 variantes, 264 capturas por rodada. Uma rodada completa leva 8 min 14 s.

A rodada "antes" usou o build sem a correção e uma revisão anterior do harness. Essa revisão ainda não escondia o overlay de seleção e as dicas nem conferia o tema, então alguns números DOM × GPU dela incluem isso. A coluna CPU × GPU compara duas capturas de renderizador da mesma página e não é afetada.

## Resultados por cena

| Cena | Cobre | Nós (elegíveis ao WASM) | Zooms | CPU×GPU fora da faixa, antes → depois (pior) | DOM×GPU >40 (pior) | DOM×CPU >40 (pior) | DOM×GPU com desfoque (pior) | Vereditos depois (claro encaixe · claro ampliado · escuro encaixe · escuro ampliado) |
|---|---|---|---|---|---|---|---|---|
| `scene:shapes` | solid rect, ellipse and path fills, nested frames | 9 (9) | 100 %, 195 % | 0,529 % → 0,000 % | 0,939 % | 0,944 % | 0,355 % | ok · aa-only · ok · aa-only |
| `scene:strokes` | inside solid strokes 1/2/6 px, center and dashed strokes (DOM fallback), path stroke | 10 (8) | 100 %, 195 % | 0,529 % → 0,000 % | 1,915 % | 1,916 % | 0,907 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `scene:corners` | uniform radius, pill, per-corner radii (DOM fallback) and a rounded frame that clips | 9 (8) | 100 %, 195 % | 0,529 % → 0,000 % | 0,852 % | 0,850 % | 0,327 % | ok · aa-only · ok · aa-only |
| `scene:shadows` | one outer shadow (WASM), spread, several shadows and inner shadow (DOM fallback) | 6 (4) | 100 %, 195 % | 0,133 % → 0,000 % | 0,501 % | 0,494 % | 0,415 % | ok · ok · ok · aa-only |
| `scene:gradients` | linear, radial and conic gradients (DOM) over and under WASM shapes | 7 (3) | 100 %, 195 % | 0,529 % → 0,000 % | 0,267 % | 0,267 % | 0,000 % | ok · ok · ok · ok |
| `scene:opacity` | node opacity, nested opacity, alpha in fill and stroke colours | 7 (7) | 100 %, 195 % | 0,133 % → 0,000 % | 0,917 % | 0,917 % | 0,512 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:rotation` | rotated rect and ellipse (WASM), rotated frame with children (DOM fallback) | 6 (5) | 100 %, 195 % | 0,529 % → 0,000 % | 0,786 % | 0,783 % | 0,575 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:text` | text over WASM shapes and shapes over text (paint order), weights and sizes | 8 (4) | 100 %, 195 % | 0,529 % → 0,000 % | 1,141 % | 1,139 % | 0,003 % | aa-only · aa-only · aa-only · aa-only |
| `scene:images` | image fit cover, contain and fill, with radius, between WASM shapes | 7 (3) | 100 %, 195 % | 0,529 % → 0,000 % | 0,737 % | 0,737 % | 0,275 % | aa-only · ok · aa-only · ok |
| `scene:connectors` | diagram shapes and connectors (DOM) beside WASM shapes | 8 (2) | 100 %, 195 % | 0,133 % → 0,000 % | 0,526 % | 0,526 % | 0,001 % | ok · ok · ok · aa-only |
| `fixture:bezier` | `packages/e2e/fixtures/bezier.paprika.json` | 8 (8) | 100 %, 195 % | 0,130 % → 0,000 % | 0,989 % | 1,010 % | 0,766 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `fixture:wasm-layers` | `packages/e2e/fixtures/wasm-layers.paprika.json` | 9 (6) | 100 %, 195 % | 0,131 % → 0,000 % | 0,348 % | 0,348 % | 0,000 % | ok · ok · ok · ok |
| `fixture:wasm-gpu-blank` | `packages/e2e/fixtures/wasm-gpu-blank.paprika.json` | 14 (13) | 49 %, 96 % | 0,326 % → 0,000 % | 0,303 % | 0,301 % | 0,177 % | ok · ok · ok · ok |
| `fixture:wasm-nested-borders` | `packages/e2e/fixtures/wasm-nested-borders.paprika.json` | 23 (19) | 92 %, 180 % | 0,000 % → 0,000 % | 2,149 % | 2,149 % | 0,892 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `fixture:wasm-path-stroke` | `packages/e2e/fixtures/wasm-path-stroke.paprika.json` | 7 (7) | 100 %, 195 % | 0,131 % → 0,000 % | 0,673 % | 0,673 % | 0,845 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `fixture:wasm-fractional-path` | `packages/e2e/fixtures/wasm-fractional-path.paprika.json` | 3 (2) | 100 %, 195 % | 0,334 % → 0,000 % | 0,273 % | 0,273 % | 0,143 % | ok · ok · ok · ok |
| `fixture:demo` | `packages/e2e/fixtures/demo.paprika.json` | 23 (10) | 76 %, 148 % | 6,354 % → 0,000 % | 1,223 % | 1,223 % | 0,414 % | aa-only · aa-only · aa-only · aa-only |
| `fixture:brand` | `packages/e2e/fixtures/brand.paprika.json` | 376 (291) | 28 %, 55 % | 0,973 % → 0,000 % | 1,902 % | 1,901 % | 0,747 % | aa-only · aa-only · aa-only · dom-vs-vello |
| `extra:a4dsy2qnvp` | workspace real (exportado, fora do git) | 18451 (12866) | 32 %, 63 % | 0,462 % → 0,000 % | 1,487 % | 1,470 % | 0,891 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `extra:l9gunew9dk` | workspace real (exportado, fora do git) | 1612 (974) | 14 %, 27 % | 0,378 % → 0,001 % | 1,429 % | 1,428 % | 0,106 % | aa-only · aa-only · aa-only · aa-only |
| `extra:xmie89ok27` | workspace real (exportado, fora do git) | 7546 (5461) | 17 %, 34 % | 0,141 % → 0,000 % | 0,713 % | 0,713 % | 0,114 % | aa-only · aa-only · aa-only · aa-only |
| `extra:m1nbvc1i13` | workspace real (exportado, fora do git) | 4914 (3118) | 32 %, 63 % | 0,462 % → 0,000 % | 1,502 % | 1,487 % | 0,895 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |

Os workspaces extras são `a4dsy2qnvp` (App · nova interface), `l9gunew9dk` (Site · LP e docs), `m1nbvc1i13` (Interface · marca) e `xmie89ok27` (Bibliotecas · proposta). A linha de `m1nbvc1i13` vem de uma nova rodada depois de esconder as dicas: a primeira pegou a dica "Esconder painel de propriedades" numa captura. Os números completos por variante estão em [`after/report.json`](../../../en-US/research/gpu-parity-2026-11-28/after/report.json) e [`before/report.json`](../../../en-US/research/gpu-parity-2026-11-28/before/report.json).

## A divergência e a correção

A 195 % no tema escuro, na mesma coluna, atravessando a borda de cima de um retângulo vermelho (`#e63946` = 230, 57, 70) sobre o fundo do canvas (15, 18, 32):

| Linha | DOM | GPU antes | GPU depois |
|---|---|---|---|
| 23 | (15, 18, 32) | (59, 28, 44) | (15, 18, 32) |
| 24 | (140, 45, 61) | **(243, 73, 96)** | (140, 45, 61) |
| 25 | (230, 57, 70) | (230, 57, 70) | (230, 57, 70) |

Antes da correção, a linha 24 é mais clara que o preenchimento e mais clara que o fundo. Nenhuma mistura correta dos dois produz isso. O shader fine do vello (`vello_shaders` 0.12, `fine.wgsl`) divide a cor pelo alfa antes do `textureStore`, então o alvo guarda alfa direto. O `web.rs` configura o canvas com `CompositeAlphaMode::PreMultiplied` e pinta sobre uma cor de base transparente (`setBackground(0, 0, 0, 0)`), e o `TextureBlitter` copiava os texels como estavam. O compositor então calculava `rgb + (1 − a) · fundo` com um `rgb` direto. Os pixels de borda saíam claros demais: linhas brancas ao longo de quadros claros, bordas mais claras em cenas escuras. O vello_cpu entrega alfa direto ao `putImageData`, que espera exatamente isso, então o CI nunca viu.

A correção (`crates/render/src/present.rs`): quando a superfície é premultiplicada, o blit usa um blend state que multiplica a cor pelo alfa (`src × SrcAlpha + dst × 0`, alfa substituído). A passada de cópia agora premultiplica sem custo extra. O `readPixels` continua lendo o alvo com alfa direto, que é o que o `ImageData` espera. Testes unitários em `present.rs` conferem a conta do blend. A suíte de GPU é o teste de regressão em hardware (o CI não tem GPU).

## Desempenho

Pan com a roda em `a4dsy2qnvp` (18.451 nós) no modo GPU, Chrome com janela, 3 séries de 120 eventos de roda × 2 sessões por build, intervalos de quadro pelo `requestAnimationFrame` (a tela roda a cerca de 180 Hz):

| Build | p50 | p95 | máx |
|---|---|---|---|
| Antes (cópia direta) | 5,6 ms | 7,1–8,0 ms | 8,4 ms |
| Depois (cópia que premultiplica) | 5,5–5,6 ms | 7,1–7,7 ms | 11,1 ms (um ponto fora; as outras séries 8,1–8,4 ms) |

Nenhuma mudança mensurável: o blend é uma multiplicação numa passada que já existia.

## Galeria

Cores do diff: vermelho = um canal acima de 40, âmbar = acima de 8, azul = fora da faixa da vizinhança, cinza = a imagem de referência.

**`scene:shapes`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__dom.png" width="180" alt="scene:shapes dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__gpu.png" width="180" alt="scene:shapes gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__diff-dom-gpu.png" width="180" alt="scene:shapes domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU after">

**`scene:strokes`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__dom.png" width="180" alt="scene:strokes dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__gpu.png" width="180" alt="scene:strokes gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__diff-dom-gpu.png" width="180" alt="scene:strokes domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU after">

**`scene:corners`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__dom.png" width="180" alt="scene:corners dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__gpu.png" width="180" alt="scene:corners gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__diff-dom-gpu.png" width="180" alt="scene:corners domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU after">

**`scene:shadows`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__dom.png" width="180" alt="scene:shadows dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__gpu.png" width="180" alt="scene:shadows gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__diff-dom-gpu.png" width="180" alt="scene:shadows domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU after">

**`scene:gradients`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__dom.png" width="180" alt="scene:gradients dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__gpu.png" width="180" alt="scene:gradients gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__diff-dom-gpu.png" width="180" alt="scene:gradients domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU after">

**`scene:opacity`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__dom.png" width="180" alt="scene:opacity dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__gpu.png" width="180" alt="scene:opacity gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__diff-dom-gpu.png" width="180" alt="scene:opacity domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU after">

**`scene:rotation`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__dom.png" width="180" alt="scene:rotation dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__gpu.png" width="180" alt="scene:rotation gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__diff-dom-gpu.png" width="180" alt="scene:rotation domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU after">

**`scene:text`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__dom.png" width="180" alt="scene:text dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__gpu.png" width="180" alt="scene:text gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__diff-dom-gpu.png" width="180" alt="scene:text domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU after">

**`scene:images`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__dom.png" width="180" alt="scene:images dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__gpu.png" width="180" alt="scene:images gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__diff-dom-gpu.png" width="180" alt="scene:images domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU after">

**`scene:connectors`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__dom.png" width="180" alt="scene:connectors dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__gpu.png" width="180" alt="scene:connectors gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__diff-dom-gpu.png" width="180" alt="scene:connectors domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU after">

**`fixture:bezier`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__dom.png" width="180" alt="fixture:bezier dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__gpu.png" width="180" alt="fixture:bezier gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__diff-dom-gpu.png" width="180" alt="fixture:bezier domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU after">

**`fixture:wasm-layers`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__dom.png" width="180" alt="fixture:wasm-layers dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__gpu.png" width="180" alt="fixture:wasm-layers gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-layers domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU after">

**`fixture:wasm-gpu-blank`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__dom.png" width="180" alt="fixture:wasm-gpu-blank dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__gpu.png" width="180" alt="fixture:wasm-gpu-blank gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__diff-dom-gpu.png" width="180" alt="fixture:wasm-gpu-blank domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU after">

**`fixture:wasm-nested-borders`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__dom.png" width="180" alt="fixture:wasm-nested-borders dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__gpu.png" width="180" alt="fixture:wasm-nested-borders gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__diff-dom-gpu.png" width="180" alt="fixture:wasm-nested-borders domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU after">

**`fixture:wasm-path-stroke`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__dom.png" width="180" alt="fixture:wasm-path-stroke dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__gpu.png" width="180" alt="fixture:wasm-path-stroke gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-path-stroke domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU after">

**`fixture:wasm-fractional-path`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__dom.png" width="180" alt="fixture:wasm-fractional-path dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__gpu.png" width="180" alt="fixture:wasm-fractional-path gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-fractional-path domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU after">

**`fixture:demo`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__dom.png" width="180" alt="fixture:demo dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__gpu.png" width="180" alt="fixture:demo gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__diff-dom-gpu.png" width="180" alt="fixture:demo domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU after">

**`fixture:brand`** — claro, zoom de encaixe: DOM · GPU · diff DOM×GPU. Escuro, ampliado: diff CPU×GPU antes · depois da correção.

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__dom.png" width="180" alt="fixture:brand dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__gpu.png" width="180" alt="fixture:brand gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__diff-dom-gpu.png" width="180" alt="fixture:brand domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU after">


## Em aberto

- **PAP-A-012**: não reproduzido aqui (de novo). A pintura sai completa em WebGPU em todas as cenas. A correção acima não explica um quadro inteiro em branco, então o item ficou aberto para uma nova tentativa na máquina onde aconteceu. Atualização de 2026-11-29: o mantenedor confirmou que foi esta mesma RTX 5090, então o PAP-A-012 foi fechado como não reproduzível; a fixture da baleia fica no `pnpm test:gpu`.
- **PAP-A-105 (novo)**: DOM × vello em zoom fracionário. Até 2,15 % dos pixels (0,9 % depois do desfoque) diferem em traços internos de 1–2 px, formas rotacionadas e bordas fracionárias a 180–195 %, iguais no vello_cpu e na GPU. O Chrome alinha bordas a pixels do dispositivo sob a transformação de escala, e o vello as cobre de forma analítica. O `wasm.e2e` só verifica perto de 100 %.
- **PAP-A-106 (novo)**: uma rodada de paridade de GPU no CI. Isso precisa de um runner com GPU e tela. Até lá, o `pnpm test:gpu` é um passo manual do checklist de release (PAP-A-097).
