[🇺🇸 English](../../../en-US/research/gpu-parity-2026-11-28/README.md) | 🇧🇷 Português

# Paridade DOM × WASM/GPU numa GPU real (2026-11-28)

A verificação de portão da v0.1.0 para PAP-A-012 e PAP-A-096 rodou no Chrome com janela, na máquina do mantenedor, com uma GPU real. O CI compara DOM e WASM apenas no vello_cpu porque o Chromium headless não tem adaptador WebGPU de hardware. Esta rodada comparou todas as cenas de paridade nos três renderizadores, achou uma divergência exclusiva da GPU e a corrigiu.

## Veredito

### Divergência de alfa na GPU (corrigida)

Antes da correção, 67 das 88 variantes tinham pixels em que a captura da GPU saía mais clara que qualquer pixel vizinho na captura do vello_cpu, cobrindo de 0,1 % a 6,4 % do viewport (pior caso em `fixture:demo`).

A causa estava em `crates/render`: a saída do vello na GPU usa alfa direto, mas a superfície do canvas é premultiplicada, e a passada de cópia não fazia a conversão. Toda borda suavizada sobre o canvas vazio saía mais clara que a própria forma, criando uma costura visível em quadros e formas. Depois da correção, 0 de 88 variantes diferem do vello_cpu (pior caso de 0,001 %).

### Pintura completa em WebGPU (PAP-A-012)

Nenhuma forma sumiu na GPU. A fixture do PAP-A-012 (`wasm-gpu-blank`, o quadro da baleia), os 4 workspaces reais (até 18.451 nós) e todas as demais cenas foram pintados por inteiro em WebGPU, sem perda de dispositivo nem erros do wgpu.

O quadro em branco de 2026-11-24 não se reproduziu nesta máquina. Como já não havia se reproduzido nesta RTX 5090 antes, esta rodada manteve o PAP-A-012 aberto para nova tentativa na outra máquina. (Veja a atualização de 2026-11-29 em Em aberto.)

### Diferenças restantes entre DOM e vello (PAP-A-105)

Depois da correção, DOM × GPU iguala DOM × CPU com diferença abaixo de 0,03 ponto percentual em todas as variantes. As diferenças que restam (até 2,15 % dos pixels acima da tolerância entre 180 e 195 % de zoom, em traços de 1 a 2 px e bordas fracionárias) também aparecem no vello_cpu. Como o CI executa o `wasm.e2e` só perto de 100 % de zoom, esses desvios foram registrados em um novo item do backlog (PAP-A-105) e ficaram fora desta correção.

## Ambiente

| Campo | Valor |
|---|---|
| GPU | NVIDIA GeForce RTX 5090 (GB202, Blackwell), 32 GB, driver 595.99.02 (GPU ativa em `chrome://gpu`); AMD Radeon (iGPU Granite Ridge) também presente, sem uso |
| SO | Linux 7.0.0-44-generic, GNOME em Wayland |
| Navegador | Google Chrome 158.0.8127.88 com janela, aberto pelo Playwright 1.65.1 com `--enable-unsafe-webgpu --ignore-gpu-blocklist` |
| `chrome://gpu` | WebGPU: Hardware accelerated; WebGL, Canvas, Compositing, Rasterization: Hardware accelerated; GL_RENDERER ANGLE (NVIDIA GeForce RTX 5090, OpenGL ES 3.2 NVIDIA 595.99.02); Dawn no backend Vulkan da RTX 5090 |
| Adaptador WebGPU visto pela página | `vendor: nvidia`, `architecture: blackwell`, `isFallbackAdapter: false` (não é SwiftShader). A camada informou `data-backend="webgpu"` nas 88 capturas de GPU |
| Headless | `--headless` com todas as combinações de flags testadas (Vulkan, ANGLE Vulkan, ozone headless) fica sem adaptador; com ANGLE gl-egl recebe SwiftShader (`isFallbackAdapter: true`), que o renderizador recusa. Por isso a suíte abre o navegador com janela |
| Paprika | Worktree da `origin/main` `dc1c5b2` + esta branch, servidor Go compilado do worktree, um servidor novo por cena (a instância Docker na porta 4777 não foi tocada) |
| Viewport | 1280 × 800, fator de escala 1, viewport do canvas 710 × 753 px (painéis abertos) |

## Método

A nova suíte roda via `pnpm test:gpu` (`packages/e2e/test/gpu/gpu-parity.test.ts`). Para cada cena, ela sobe um servidor novo carregado com o documento e testa quatro variantes: tema claro e escuro, no zoom de encaixe e após três passos de ampliação (1,25³ ≈ 1,95×).

Em cada variante, a suíte abre um contexto novo do navegador e captura o viewport do canvas três vezes (`?renderer=dom`, `?renderer=cpu` e `?renderer=gpu`), aguardando a câmera parar por 300 ms antes de cada captura. Ela confere se as três capturas compartilham a mesma câmera e o mesmo tema, e esconde as barras, os overlays de seleção e hover e as dicas (tooltips), já que nenhum renderizador pinta esses elementos.

### Comparações

Cada variante executa três comparações usando o limiar do `wasm.e2e` (um pixel difere quando qualquer canal se afasta mais de 40):

| Comparação | O que mede |
|---|---|
| DOM × GPU | O que a pessoa vê ao trocar de renderizador. Também é medida após um desfoque 3×3 nas duas imagens (o `slack` do `wasm.e2e`), descartando deslocamentos de borda abaixo de um pixel. |
| DOM × CPU | A linha de base verificada pelo CI. O que DOM × GPU acrescenta além dela vem do caminho de GPU. |
| CPU × GPU (fora da faixa) | Fração de pixels da GPU cuja cor sai mais de 12 fora da faixa da vizinhança 3×3 na captura da CPU. Diferenças de suavização entre os dois rasterizadores ficam dentro dessa faixa; erros de composição (alfa errado, costura, forma faltando) saem dela. |

### Critério de aprovação e vereditos

Uma variante passa no portão apenas quando as quatro condições são atendidas:

- Backend igual a `webgpu`
- Nenhum erro de página nem de wgpu
- CPU × GPU fora da faixa menor que 0,05 %
- DOM × GPU menor ou igual a DOM × CPU + 0,1 ponto percentual

Cada variante recebe um de quatro vereditos:

| Veredito | Significado |
|---|---|
| `ok` | DOM × GPU abaixo de 0,5 % |
| `aa-only` | DOM × GPU acima de 0,5 % apenas antes do desfoque |
| `dom-vs-vello` | DOM × GPU acima de 0,5 % também depois do desfoque, com o vello_cpu mostrando o mesmo desvio |
| `gpu-divergent` | Falha no critério de aprovação |

### Cenas testadas

Uma rodada completa cobre 22 cenas × 4 variantes = 88 variantes (264 capturas) e leva 8 min 14 s:

- 10 quadros sintéticos em `packages/e2e/test/gpu/scenes.ts`
- 8 fixtures em `packages/e2e/fixtures`, incluindo `wasm-layers`, `bezier` e o layout fracionário com bordas do PAP-A-065 pedido pelo PAP-A-096
- 4 workspaces reais do Paprika local do mantenedor, exportados de uma cópia somente leitura do volume Docker, carregados via `PAPRIKA_GPU_EXTRA` e fora do git

### Nota sobre a rodada "antes"

A rodada "antes" usou o build sem a correção e uma revisão anterior do harness. Como essa revisão ainda não escondia o overlay de seleção nem as dicas e não conferia o tema, alguns números DOM × GPU dela incluem esses elementos. A coluna CPU × GPU compara duas capturas de renderizador da mesma página e não sofreu impacto.

## Resultados por cena

| Cena | Cobre | Nós (elegíveis ao WASM) | Zooms | CPU×GPU fora da faixa, antes → depois (pior) | DOM×GPU >40 (pior) | DOM×CPU >40 (pior) | DOM×GPU com desfoque (pior) | Vereditos depois (claro encaixe · claro ampliado · escuro encaixe · escuro ampliado) |
|---|---|---|---|---|---|---|---|---|
| `scene:shapes` | preenchimentos sólidos em retângulo, elipse e caminho, quadros aninhados | 9 (9) | 100 %, 195 % | 0,529 % → 0,000 % | 0,939 % | 0,944 % | 0,355 % | ok · aa-only · ok · aa-only |
| `scene:strokes` | traços internos sólidos de 1/2/6 px, traços centralizados e tracejados (fallback DOM), traço de caminho | 10 (8) | 100 %, 195 % | 0,529 % → 0,000 % | 1,915 % | 1,916 % | 0,907 % | aa-only · dom-vs-vello · aa-only · dom-vs-vello |
| `scene:corners` | raio uniforme, pílula, raios por canto (fallback DOM) e quadro arredondado com recorte | 9 (8) | 100 %, 195 % | 0,529 % → 0,000 % | 0,852 % | 0,850 % | 0,327 % | ok · aa-only · ok · aa-only |
| `scene:shadows` | uma sombra externa (WASM), spread, várias sombras e sombra interna (fallback DOM) | 6 (4) | 100 %, 195 % | 0,133 % → 0,000 % | 0,501 % | 0,494 % | 0,415 % | ok · ok · ok · aa-only |
| `scene:gradients` | gradientes linear, radial e cônico (DOM) acima e abaixo de formas WASM | 7 (3) | 100 %, 195 % | 0,529 % → 0,000 % | 0,267 % | 0,267 % | 0,000 % | ok · ok · ok · ok |
| `scene:opacity` | opacidade de nó, opacidade aninhada, alfa em cores de preenchimento e traço | 7 (7) | 100 %, 195 % | 0,133 % → 0,000 % | 0,917 % | 0,917 % | 0,512 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:rotation` | retângulo e elipse rotacionados (WASM), quadro rotacionado com filhos (fallback DOM) | 6 (5) | 100 %, 195 % | 0,529 % → 0,000 % | 0,786 % | 0,783 % | 0,575 % | ok · dom-vs-vello · ok · dom-vs-vello |
| `scene:text` | texto sobre formas WASM e formas sobre texto (ordem de pintura), pesos e tamanhos | 8 (4) | 100 %, 195 % | 0,529 % → 0,000 % | 1,141 % | 1,139 % | 0,003 % | aa-only · aa-only · aa-only · aa-only |
| `scene:images` | ajuste de imagem cover, contain e fill, com raio, entre formas WASM | 7 (3) | 100 %, 195 % | 0,529 % → 0,000 % | 0,737 % | 0,737 % | 0,275 % | aa-only · ok · aa-only · ok |
| `scene:connectors` | formas de diagrama e conectores (DOM) ao lado de formas WASM | 8 (2) | 100 %, 195 % | 0,133 % → 0,000 % | 0,526 % | 0,526 % | 0,001 % | ok · ok · ok · aa-only |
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

Os workspaces extras são `a4dsy2qnvp` (App · nova interface), `l9gunew9dk` (Site · LP e docs), `m1nbvc1i13` (Interface · marca) e `xmie89ok27` (Bibliotecas · proposta). A linha de `m1nbvc1i13` vem de uma nova rodada após esconder as dicas, pois a primeira pegou a dica "Esconder painel de propriedades" numa captura. Os dados completos por variante estão em [`after/report.json`](../../../en-US/research/gpu-parity-2026-11-28/after/report.json) e [`before/report.json`](../../../en-US/research/gpu-parity-2026-11-28/before/report.json).

## A divergência e a correção

### Causa raiz

A 195 % de zoom no tema escuro, lendo a mesma coluna através da borda superior de um retângulo vermelho (`#e63946` = 230, 57, 70) sobre o fundo do canvas (15, 18, 32), o erro de alfa aparece de forma direta:

| Linha | DOM | GPU antes | GPU depois |
|---|---|---|---|
| 23 | (15, 18, 32) | (59, 28, 44) | (15, 18, 32) |
| 24 | (140, 45, 61) | **(243, 73, 96)** | (140, 45, 61) |
| 25 | (230, 57, 70) | (230, 57, 70) | (230, 57, 70) |

Antes da correção, a linha 24 é mais clara que o preenchimento e mais clara que o fundo, resultado que nenhuma mistura válida dos dois produz.

O shader fine do vello (`vello_shaders` 0.12, `fine.wgsl`) divide a cor pelo alfa antes do `textureStore`, deixando o alvo em alfa direto. O `web.rs` configura o canvas com `CompositeAlphaMode::PreMultiplied` e pinta sobre base transparente (`setBackground(0, 0, 0, 0)`), enquanto o `TextureBlitter` copiava os texels sem alteração. O compositor então calculava `rgb + (1 − a) · fundo` usando um `rgb` direto, clareando toda borda suavizada em linhas brancas junto a quadros claros e bordas acesas em cenas escuras. O CI nunca detectou isso porque o `vello_cpu` entrega alfa direto ao `putImageData`, que espera exatamente alfa direto.

### Correção

Em `crates/render/src/present.rs`, quando a superfície é premultiplicada, o blit passa a usar um blend state que multiplica a cor pelo alfa (`src × SrcAlpha + dst × 0`, substituindo o alfa). A premultiplicação ocorre na passada de cópia já existente, sem custo extra.

O `readPixels` continua lendo o alvo em alfa direto, conforme esperado pelo `ImageData`. Testes unitários em `present.rs` validam a conta do blend, e o `pnpm test:gpu` é o teste de regressão em hardware, já que o CI não tem GPU.

## Desempenho

Pan com a roda em `a4dsy2qnvp` (18.451 nós) no modo GPU, Chrome com janela, 3 séries de 120 eventos de roda × 2 sessões por build, medindo intervalos de quadro via `requestAnimationFrame` numa tela de cerca de 180 Hz:

| Build | p50 | p95 | máx |
|---|---|---|---|
| Antes (cópia direta) | 5,6 ms | 7,1 a 8,0 ms | 8,4 ms |
| Depois (cópia que premultiplica) | 5,5 a 5,6 ms | 7,1 a 7,7 ms | 11,1 ms (um ponto fora; outras séries 8,1 a 8,4 ms) |

Os tempos de quadro não mudaram, porque o blend acrescenta uma única multiplicação numa passada que já rodava.

## Galeria

Da esquerda para a direita, cada faixa mostra: claro em zoom de encaixe (DOM, GPU, diff DOM×GPU) seguido de escuro ampliado (diff CPU×GPU antes da correção, diff CPU×GPU depois da correção).

Cores do diff: vermelho indica canal fora em mais de 40, âmbar indica mais de 8, azul indica pixels fora da faixa da vizinhança 3×3 e cinza é a imagem de referência.

`scene:shapes`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__dom.png" width="180" alt="scene:shapes dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__gpu.png" width="180" alt="scene:shapes gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__light_100__diff-dom-gpu.png" width="180" alt="scene:shapes domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shapes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shapes CPU×GPU after">

`scene:strokes`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__dom.png" width="180" alt="scene:strokes dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__gpu.png" width="180" alt="scene:strokes gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__light_100__diff-dom-gpu.png" width="180" alt="scene:strokes domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_strokes__dark_195__diff-cpu-gpu.png" width="180" alt="scene:strokes CPU×GPU after">

`scene:corners`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__dom.png" width="180" alt="scene:corners dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__gpu.png" width="180" alt="scene:corners gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__light_100__diff-dom-gpu.png" width="180" alt="scene:corners domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_corners__dark_195__diff-cpu-gpu.png" width="180" alt="scene:corners CPU×GPU after">

`scene:shadows`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__dom.png" width="180" alt="scene:shadows dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__gpu.png" width="180" alt="scene:shadows gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__light_100__diff-dom-gpu.png" width="180" alt="scene:shadows domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_shadows__dark_195__diff-cpu-gpu.png" width="180" alt="scene:shadows CPU×GPU after">

`scene:gradients`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__dom.png" width="180" alt="scene:gradients dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__gpu.png" width="180" alt="scene:gradients gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__light_100__diff-dom-gpu.png" width="180" alt="scene:gradients domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_gradients__dark_195__diff-cpu-gpu.png" width="180" alt="scene:gradients CPU×GPU after">

`scene:opacity`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__dom.png" width="180" alt="scene:opacity dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__gpu.png" width="180" alt="scene:opacity gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__light_100__diff-dom-gpu.png" width="180" alt="scene:opacity domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_opacity__dark_195__diff-cpu-gpu.png" width="180" alt="scene:opacity CPU×GPU after">

`scene:rotation`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__dom.png" width="180" alt="scene:rotation dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__gpu.png" width="180" alt="scene:rotation gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__light_100__diff-dom-gpu.png" width="180" alt="scene:rotation domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_rotation__dark_195__diff-cpu-gpu.png" width="180" alt="scene:rotation CPU×GPU after">

`scene:text`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__dom.png" width="180" alt="scene:text dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__gpu.png" width="180" alt="scene:text gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__light_100__diff-dom-gpu.png" width="180" alt="scene:text domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_text__dark_195__diff-cpu-gpu.png" width="180" alt="scene:text CPU×GPU after">

`scene:images`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__dom.png" width="180" alt="scene:images dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__gpu.png" width="180" alt="scene:images gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__light_100__diff-dom-gpu.png" width="180" alt="scene:images domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_images__dark_195__diff-cpu-gpu.png" width="180" alt="scene:images CPU×GPU after">

`scene:connectors`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__dom.png" width="180" alt="scene:connectors dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__gpu.png" width="180" alt="scene:connectors gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__light_100__diff-dom-gpu.png" width="180" alt="scene:connectors domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/scene_connectors__dark_195__diff-cpu-gpu.png" width="180" alt="scene:connectors CPU×GPU after">

`fixture:bezier`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__dom.png" width="180" alt="fixture:bezier dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__gpu.png" width="180" alt="fixture:bezier gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__light_100__diff-dom-gpu.png" width="180" alt="fixture:bezier domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_bezier__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:bezier CPU×GPU after">

`fixture:wasm-layers`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__dom.png" width="180" alt="fixture:wasm-layers dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__gpu.png" width="180" alt="fixture:wasm-layers gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-layers domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-layers__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-layers CPU×GPU after">

`fixture:wasm-gpu-blank`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__dom.png" width="180" alt="fixture:wasm-gpu-blank dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__gpu.png" width="180" alt="fixture:wasm-gpu-blank gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__light_49__diff-dom-gpu.png" width="180" alt="fixture:wasm-gpu-blank domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-gpu-blank__dark_96__diff-cpu-gpu.png" width="180" alt="fixture:wasm-gpu-blank CPU×GPU after">

`fixture:wasm-nested-borders`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__dom.png" width="180" alt="fixture:wasm-nested-borders dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__gpu.png" width="180" alt="fixture:wasm-nested-borders gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__light_92__diff-dom-gpu.png" width="180" alt="fixture:wasm-nested-borders domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-nested-borders__dark_180__diff-cpu-gpu.png" width="180" alt="fixture:wasm-nested-borders CPU×GPU after">

`fixture:wasm-path-stroke`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__dom.png" width="180" alt="fixture:wasm-path-stroke dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__gpu.png" width="180" alt="fixture:wasm-path-stroke gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-path-stroke domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-path-stroke__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-path-stroke CPU×GPU after">

`fixture:wasm-fractional-path`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__dom.png" width="180" alt="fixture:wasm-fractional-path dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__gpu.png" width="180" alt="fixture:wasm-fractional-path gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__light_100__diff-dom-gpu.png" width="180" alt="fixture:wasm-fractional-path domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_wasm-fractional-path__dark_195__diff-cpu-gpu.png" width="180" alt="fixture:wasm-fractional-path CPU×GPU after">

`fixture:demo`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__dom.png" width="180" alt="fixture:demo dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__gpu.png" width="180" alt="fixture:demo gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__light_76__diff-dom-gpu.png" width="180" alt="fixture:demo domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_demo__dark_148__diff-cpu-gpu.png" width="180" alt="fixture:demo CPU×GPU after">

`fixture:brand`

<img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__dom.png" width="180" alt="fixture:brand dom"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__gpu.png" width="180" alt="fixture:brand gpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__light_28__diff-dom-gpu.png" width="180" alt="fixture:brand domGpu"> <img src="../../../en-US/research/gpu-parity-2026-11-28/before/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU before"> <img src="../../../en-US/research/gpu-parity-2026-11-28/after/fixture_brand__dark_55__diff-cpu-gpu.png" width="180" alt="fixture:brand CPU×GPU after">

## Em aberto

### PAP-A-012

O quadro em branco não se reproduziu aqui novamente, e o WebGPU pintou todas as cenas por inteiro. Como a correção de alfa não explica um quadro totalmente em branco, o ticket continuou aberto após esta rodada para nova tentativa na máquina onde ocorreu.

Atualização (2026-11-29): o mantenedor confirmou que a falha original aconteceu nesta mesma RTX 5090, então o PAP-A-012 foi fechado como não reproduzível. A fixture da baleia continua no `pnpm test:gpu`.

### PAP-A-105 (novo)

DOM e vello divergem em níveis fracionários de zoom. Entre 180 e 195 % de zoom, até 2,15 % dos pixels (0,9 % depois do desfoque) diferem em traços internos de 1 a 2 px, formas rotacionadas e bordas fracionárias, com o mesmo resultado no vello_cpu e na GPU. O Chrome alinha bordas a pixels do dispositivo sob a transformação de escala, enquanto o vello calcula a cobertura de forma analítica. O `wasm.e2e` hoje só verifica perto de 100 % de zoom.

### PAP-A-106 (novo)

Rodar a paridade de GPU no CI exige um runner com GPU de hardware e tela. Até lá, o `pnpm test:gpu` continua como passo manual no checklist de release (PAP-A-097).
