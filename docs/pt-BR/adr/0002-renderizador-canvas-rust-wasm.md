[🇺🇸 English](../../en-US/adr/0002-canvas-renderer-rust-wasm.md) | 🇧🇷 Português

# ADR 0002: Renderizador do canvas em Rust/WASM (WebGPU com fallback para CPU)

| Campo | Valor |
|---|---|
| Status | Aceito como renderizador híbrido opcional (veja a atualização de 2026-11-21). O DOM continua como padrão. |
| Data | 2026-11-21 |
| Código | [`crates/render`](../../../crates/render), [`packages/core/src/displayList.ts`](../../../packages/core/src/displayList.ts), `web-legacy/src/wasmLayer.ts` |
| Harness de benchmark | [`experiments/canvas-wasm/`](https://github.com/paprikaoss/paprika/tree/040b843/experiments/canvas-wasm/README.pt-BR.md) |

> Notas históricas: Em 2026-11, o `web-legacy` foi substituído pelo `apps/web` e removido da árvore, então os caminhos para `web-legacy` abaixo não existem mais. Em 2026-11-25, o protótipo `experiments/canvas-wasm` também saiu da árvore; os links para ele abaixo apontam para o commit `040b843`, o último que o contém.

## Contexto

O canvas (`web-legacy/src/Canvas.tsx`) renderiza um elemento HTML por nó, estilizado pelo `nodeStyle` (`packages/core/src/style.ts`), com pan e zoom feitos por um transform CSS. Nós path (bezier) viram SVG inline montado pelo `pathAttrs`.

O mesmo `nodeStyle` gera o HTML usado pelo `render_screenshot` (Playwright) e pelo export React/HTML, então o PNG conferido pelo agente bate com o que o humano vê na tela (decisão 4 da arquitetura, invariante "nodeStyle é a única fonte de renderização").

Dá para levar o desenho do canvas para Rust compilado em WASM e desenhar mais rápido, usando WebGPU quando houver GPU e caindo para a CPU quando não houver?

## Opções avaliadas

| Opção | GPU | Fallback CPU | Paths (bezier) | Texto | Observações |
|---|---|---|---|---|---|
| A. Manter DOM/CSS (hoje) | Compositor do navegador | Navegador | SVG | Navegador | Um único motor para canvas, screenshot e export. |
| B. Renderizador Canvas2D em TS | Navegador (Skia, GPU quando houver) | Navegador (Skia) | `Path2D` | `fillText` + layout manual | Sem toolchain nova; o navegador escolhe GPU ou CPU sozinho. |
| C. vello (WebGPU) + vello_cpu, Rust/WASM (prototipado) | Compute no WebGPU | vello_cpu (SIMD) | Nativo (`kurbo::BezPath`) | Exige parley/skrifa + carregamento de fontes | Mesmo modelo de cena nos dois backends. O vello exige compute shaders, então não há nível WebGL2. |
| D. Renderizador próprio em wgpu (quads SDF instanciados) | WebGPU, ou WebGL2 via wgpu | Nenhum (ou tiny-skia) | Exige tesselação (lyon) | Atlas de glifos | Rápido para caixas, muito mais código para paths e texto. |
| E. Só tiny-skia (Rust/WASM) | Não | Sim | Sim | Exige shaper | Maduro, mas só CPU; o vello_cpu é a opção de CPU mais nova e mais rápida. |
| F. CanvasKit (Skia em WASM) | WebGL | Sim | Sim | Sim (API de parágrafo completa) | ~6 a 7 MB, base de código em C++ e um segundo motor que diverge do CSS. |

## O que o protótipo faz

O protótipo `experiments/canvas-wasm` usa Rust 2024, vello 0.12, vello_cpu 0.4, wgpu 30 e wasm-bindgen 0.2.130.

### Display list e seleção de backend

O JavaScript achata o documento numa display list empacotada em `Float32Array` (16 floats por nó: caixa, raio, rotação, opacidade, fill e stroke) junto com uma tabela de paths (`viewBox`, regra de preenchimento, caps, joins e `d`). O layout continua no navegador: quando um frame usa auto layout, o protótipo mede as caixas uma vez num DOM oculto montado com `nodeStyle`.

`createRenderer(canvas, "auto")` tenta o WebGPU primeiro. Tudo o que pode falhar (adapter, device e shaders do vello) roda antes de o canvas receber um contexto `webgpu`, deixando o mesmo canvas livre para o caminho de CPU, que desenha com vello_cpu e `putImageData`.

Adapters por software contam como ausência de GPU. O Chromium headless expõe um adapter WebGPU do SwiftShader em que os compute shaders do vello levaram de 500 a 830 ms por frame, de 45 a 220× mais lento que o vello_cpu. Por isso, o modo `auto` rejeita adapters com `DeviceType::Cpu` (`mode: "gpu"` ainda força o uso deles).

### Formas suportadas

O protótipo desenha retângulos, elipses, cantos arredondados, borda interna, rotação pelo centro, clip de frame e nós path (regra de preenchimento, caps, joins e `viewBox` com `xMidYMid meet`).

Ficam de fora texto, imagens, sombras, gradientes e opacidade de grupo.

### Verificação

| Verificação | Resultado |
|---|---|
| `cargo test` (nativo, vello_cpu) | 4/4: rect/elipse/clip, zoom, pivô da rotação, path com `viewBox` + `evenodd` |
| `cargo clippy --all-targets`, `cargo fmt --check` | limpo |
| `bench/gpu-readback-check.cjs` (vello no WebGPU, pixels lidos de volta do alvo na GPU) | PASS |
| Frames estáticos GPU vs CPU (pixels com diferença acima de 16/255) | demo 86, bezier 348, 1.000 formas 4.087 de 1.024.000 (só bordas de antialiasing) |
| Fallback sem WebGPU (Chromium headless, sem adapter) | `auto` escolhe CPU e informa o motivo em `fallbackReason` |
| `bench/tsconfig.json` (`tsc --strict`) | limpo |

O exemplo bezier sai igual nos quatro caminhos ([comparação](https://github.com/paprikaoss/paprika/blob/040b843/experiments/canvas-wasm/bench/results/compare-bezier.png)).

A apresentação de um canvas WebGPU na tela não foi verificada. Neste container (Chromium headless, sem GPU), até um canvas WebGPU em JS puro perde o device ao apresentar (`bench/webgpu-canvas-probe.cjs`), então o caminho de GPU foi conferido apenas offscreen. Validar a apresentação na tela depende de rodar o teste numa máquina com GPU de verdade.

## Benchmark

O protótipo passou por um benchmark sem GPU para medir o desempenho em CPU e o custo do DOM:

- Ambiente: Chromium 1243 headless, Xeon 2,1 GHz com 4 vCPUs, sem GPU, 1280×800 com DPR 1.
- Cena: boards sintéticos de 100 formas (retângulos, elipses, blobs bezier, strokes, rotação e transparência).
- Teste de zoom: anima zoom e pan por 120 frames, provocando re-raster completo a cada frame.
- Teste de edição: troca o fill de um nó por frame.
- Métricas: tempos em ms (média do trabalho na main thread por frame); fps é a cadência do `requestAnimationFrame`.
- Dados brutos: [`bench-nogpu.jsonl`](https://github.com/paprikaoss/paprika/blob/040b843/experiments/canvas-wasm/bench/results/bench-nogpu.jsonl).

| Nós | Modo | Primeiro frame | Zoom (trabalho) | Zoom fps | Edição (trabalho) |
|---:|---|---:|---:|---:|---:|
| 1.010 | DOM (hoje) | 18,9 | 0,03 | 60 | 0,05 |
| 1.010 | Canvas2D (JS) | 27,4 | 3,7 | 56 | 5,6 |
| 1.010 | vello_cpu (WASM) | 30,7 | 19,3 | 49 | 27,6 |
| 10.100 | DOM (hoje) | 181 | 0,03 | 56 | 0,05 |
| 10.100 | Canvas2D (JS) | 114 | 57,7 | 15,5 | 77,5 |
| 10.100 | vello_cpu (WASM) | 236 | 134 | 7,4 | 168 |
| 50.500 | DOM (hoje) | 1.021 | 0,04 | 17,6 | 0,09 |
| 50.500 | Canvas2D (JS) | 478 | 249 | 3,9 | 482 |
| 50.500 | vello_cpu (WASM) | 810 | 626 | 1,6 | 807 |

### O que os números mostram

1. Sem GPU, o WASM não desenha mais rápido. O vello_cpu (em uma thread, com SIMD128) é de 2,3 a 5× mais lento que o Canvas2D nativo do navegador, e os dois perdem para o DOM. Como o zoom do DOM roda nas threads do compositor, a main thread fica livre e o tempo de raster não entra na coluna de trabalho; a coluna de fps mostra o compositor no limite com 50 mil nós (17,6 fps).
2. Os custos reais do DOM estão em montar a árvore (1 s para 50 mil nós) e no React re-renderizar todos os nós a cada mudança no documento (`RenderNode` não é memoizado). A edição DOM do benchmark atualiza um único elemento, que é o melhor caso.
3. O comportamento em GPU de hardware continua sem medição aqui. O vello numa GPU real deve ficar bem à frente a partir de 10 mil formas, mas não há números desse cenário neste benchmark. Abaixo de ~1.000 nós (todos os exemplos atuais), os três modos mantêm 60 fps.

## Trade-offs em relação ao export HTML/CSS

### Custos de paridade, layout e toolchain

- Export e screenshot continuam em HTML/CSS. Um canvas em WASM introduz um segundo motor que precisa bater com o `nodeStyle`, o que quebra o invariante de "fonte única de renderização" a menos que o `@paprika/core` gere a display list ao lado do `nodeStyle` e um teste de paridade de pixels a compare com o screenshot HTML.
- Texto em WASM concentra o maior esforço. Hoje o navegador faz shaping, quebra e medição; levar isso para WASM exige shaper e quebra de linha (parley/skrifa), carregamento e fallback de fontes e quebra compatível com o CSS. A alternativa é um modelo híbrido em que o texto fica numa camada DOM acima do canvas.
- O CSS resolve `hug`, `fill`, linha/coluna e `wrap`. Ou o navegador continua resolvendo o layout (o protótipo mede um DOM oculto, o que custa um layout por mudança), ou o Rust assume o layout com taffy e o export precisa reproduzir o mesmo resultado.
- Caixa de seleção, rótulos de frame e hit testing leem `getBoundingClientRect` do DOM hoje. Um canvas isolado precisa de hit testing próprio, lidando com rotação e paths.
- O binário WASM pesa 1,9 MB (≈600 KB com gzip), o build passa a exigir toolchain Rust e `wasm-bindgen-cli`, e o canvas não tem árvore de acessibilidade nativa.

### O que o renderizador WASM traz

Com o desenho em WASM, o canvas ganha geometria bezier nativa e um único modelo de cena para GPU e CPU. Quando o texto estiver resolvido em WASM, abre-se também um caminho para gerar screenshots sem Chromium: o servidor em Go poderia rodar o mesmo renderizador WASM num runtime WASM, como o wazero (não testado).

## Decisão

1. Manter o canvas DOM na `main`, deixando o protótipo em `experiments/canvas-wasm` como evidência e harness de benchmark.
2. Medir numa máquina com GPU de verdade (`bench/run.cjs` ou a página do bench) antes de adotar o renderizador.
3. Fazer primeiro o trabalho barato no DOM se documentos grandes virarem uso real: memoizar `RenderNode` por nó, pular boards fora da tela (`content-visibility: auto` nos frames raiz) e evitar medições do DOM a cada render.
4. Reavaliar (para mudar o status para Aceito, com desenho híbrido) só se os números com GPU real mostrarem o vello a 60 fps onde o DOM cai abaixo de 30 fps (10 mil nós ou mais) e existirem documentos desse tamanho. No desenho híbrido, uma camada WASM desenha formas e paths, uma camada DOM mantém texto e seleção, o `@paprika/core` monta a display list e um teste de paridade a compara com o screenshot HTML.

## Consequências

- Nenhuma mudança no produto, nos exports ou no comportamento do MCP.
- `experiments/` fica fora do workspace pnpm e do `pnpm check`; compilar exige Rust (`experiments/canvas-wasm/build.sh`).
- O formato da display list, a regra do adapter por software e a verificação por readback podem ser reaproveitados se o desenho híbrido for adotado depois.

## Atualização 2026-11-21: integrado como híbrido opcional

Depois de ler a avaliação acima, o dono do projeto pediu a integração imediata, seguindo direto para o passo 4 sem esperar pela medição em GPU real. Entrou o desenho híbrido do passo 4 atrás de uma chave, mantendo o DOM como padrão.

### Build e display list

- `crates/render` (movido de `experiments/`) é compilado pelo `pnpm build` em `web-legacy/src/wasm/`. Sem toolchain Rust, o build avisa e pula essa etapa, deixando só o DOM disponível no canvas.
- O `@paprika/core` monta a display list (`displayList`, `wasmPaintable`) a partir dos mesmos campos que o `nodeStyle` lê. O navegador continua fazendo o layout do DOM; depois de cada render, o canvas mede as caixas (`offsetLeft`/`offsetTop`, antes da rotação) e envia a lista.

### Comportamento do modo híbrido

- No modo WASM, o DOM mantém todos os elementos (layout, texto, imagens, hit testing e seleção), mas deixa transparentes o fill, a cor da borda e a sombra dos nós desenhados em WASM. A borda mantém a largura para o auto layout não mexer, e paths viram caixas vazias.
- O renderizador agora também desenha sombras de caixa (retângulos arredondados com blur) e alfa do stroke. O caminho de CPU desenha num canvas transparente para que o fundo pontilhado apareça.
- Nós que o renderizador não desenha com exatidão (cores não sólidas, sombra em path) continuam pintados pelo DOM.
- `render_screenshot` e os exports continuam em HTML/CSS, então a saída vista pelos agentes não muda.

### Testes de paridade e regras de sobreposição

- `packages/e2e/test/e2e/wasm.e2e.test.ts` renderiza o exemplo bezier e `packages/e2e/fixtures/wasm-layers.paprika.json` nos dois modos e exige menos de 0,5% de pixels diferentes.
- Como o canvas WASM fica embaixo do DOM, a paridade cobre overlap: uma forma só fica no WASM quando nenhum nó pintado pelo DOM antes dela na ordem de pintura sobrepõe seus bounds pintados (incluindo ancestrais com pintura própria, stroke, shadow, rotação e clip). O resto volta para o DOM, em cascata.
- A suíte também confere que uma edição via MCP chega aos pixels do WASM, que tanto o servidor TypeScript quanto o Go servem o `.wasm` como `application/wasm` e que a chave fica salva.

### Diferenças conhecidas e pendências

- A opacidade aninhada é multiplicada por nó em vez de composta por grupo.
- Um nó pintado pelo DOM não fica mais acima de toda forma WASM; a detecção de overlap devolve as formas cobertas ao DOM.
- A medição em uma GPU de hardware continua em aberto.
