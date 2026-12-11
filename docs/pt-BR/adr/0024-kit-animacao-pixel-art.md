[🇺🇸 English](../../en-US/adr/0024-pixel-art-animation-toolkit.md) | 🇧🇷 Português

# ADR 0024: Kit determinístico de animação em pixel art (Camada 1)

- Status: Aceito (2026-12-06)
- Data: 2026-12-06
- Código: `packages/core` (`spriteAnim.ts`, `spriteRig.ts`, `spriteOps.ts`, `index.ts`), o port em Go em `server/internal/core` (`spriteanim.go`, `spriterig.go`, `spriteops.go`, `sprite_golden_test.go`), `server/internal/server` (`mcp_anim.go`, `mcp_sprite.go`, `mcp_rig.go`, `sprite_import.go`), `server/contract/mcp.json`, `apps/web/src/components/frontends/canvas/overlays/pixel-edit.tsx`
- Relacionado: [ADR 0013: Nós de sprite](0013-nos-de-sprite.md), [ADR 0022: Rigging e skeleton para pixel art](0022-rigging-de-sprites.md), [ADR 0023: Suite de animação para pixel art](0023-suite-animacao-sprites.md)

## Contexto

Com os ADRs 0013, 0022 e 0023 implementados, o Paprika já suporta sprites multi-camada indexados e RGBA, cels esparsos e vinculados, rigging cutout FK com *bake* reversível, onion skin configurável, verificação em filmstrip (`preview_animation`), importação `.ase`/`.aseprite` e exportação `SpriteFrames` (`.tres`) para Godot 4.

Mesmo antes de entrar qualquer interpolação externa ou neural, produzir ciclos limpos de animação em pixel art ainda esbarra em cinco gargalos determinísticos:

1. `preview_animation` reporta apenas `staticTransitions` (quadros consecutivos idênticos byte a byte). Ele não detecta silhuetas encostando na borda, deriva de chão ou pivô, colapso de área ou altura, *flicker* cromático de 1 quadro nem salto na emenda do loop. Em paralelo, o canvas `onion` de fundo em `PixelEditOverlay` chama `spriteOnionRaster` com o quadro ativo pintado com opacidade total por baixo de `main`, então pixels apagados com a borracha em tempo real continuam aparecendo no fundo até o ponteiro ser solto.
2. Sprites recortados rente à pose de repouso não têm margem para pulos, golpes ou recuo, e ampliar `gridWidth`/`gridHeight` não desloca cels e raízes FK do rig juntos.
3. `pose_rig` define as poses quadro a quadro, obrigando a calcular na mão cada ângulo intermediário, curva de *easing*, estabilização de cabeça no espaço de mundo e fechamento de loop.
4. Girar camadas cutout só com amostragem inversa *nearest-neighbor* gera degraus quebrados, furos internos, pixels órfãos de 1 px e costuras duplas entre juntas adjacentes.
5. `import_sprite` parte do princípio de que os PNGs já chegam em uma grade 1:1 limpa. Rascunhos em alta resolução e quadros gerados trazem anti-aliasing, pixels de tamanhos mistos (*mixels*), bordas semitransparentes e cintilação de paleta entre quadros.

Este ADR define a arquitetura da Camada 1 (recursos 100% determinísticos no Core e no MCP), dividida em cinco fatias independentes na ordem de dependência. Evoluções de UI no modo pixel (arrastar ossos no canvas e ferramentas de seleção e simetria) ficam para PRs *design-first* seguintes, e provedores externos ou locais de IA (Camada 2) ficam fora deste escopo.

## Decisão

### Fatia 1: `includeCurrent` no onion skin e auditoria temporal determinística (`PAP-A-191`)

#### `includeCurrent` no onion skin

`SpriteOnionOptions` ganha `includeCurrent?: boolean`, com padrão `true` para manter inalterados todos os chamadores, screenshots e goldens atuais. Quando `includeCurrent` for `false`, `spriteOnionRaster` compõe apenas os quadros fantasmas `before` e `after`, devolvendo um raster totalmente transparente se não houver fantasmas desenhados. `PixelEditOverlay` passa `includeCurrent: false` ao canvas `onion` de fundo para que traços de borracha em tempo real em `main` revelem a transparência e os fantasmas imediatamente.

#### Auditoria temporal determinística (`spriteAuditAnimation`)

Os dois cores (TS e Go com goldens) implementam `spriteAuditAnimation(doc, spriteId, { tag?, playOrder? })`, com `playOrder` padrão `true`, alinhado ao `preview_animation`. A auditoria fica fora de `lint_design` por padrão para o lint geral de página não pagar custo de rasterização de sprites, e `preview_animation` sempre a devolve em `structuredContent` reaproveitando os rasters em cache já montados para a sequência.

Todas as métricas usam matemática inteira de pixels e `round4`:

| Métrica | Formato | O que verifica |
| --- | --- | --- |
| `staticTransitions` | `[{ step, fromFrame, toFrame }]` | Passos consecutivos de reprodução com rasters RGBA idênticos byte a byte (preserva o campo existente de `preview_animation`). |
| `clippedEdges` | `[{ frame, edges }]` | Quadros únicos, em ordem crescente, com pixels opacos (`alpha > 0`) tocando `top` (`y = 0`), `right` (`x = W - 1`), `bottom` (`y = H - 1`) ou `left` (`x = 0`). |
| `pivotDrift` | `{ baseYMin, baseYMax, baseYRange, maxCenterStep, maxCenterStepIndex }` | Variação da linha de base (`max y` dos pixels opacos) e maior salto euclidiano do centroide entre passos consecutivos não vazios. |
| `areaStability` | `{ emptyFrames, minArea, maxArea, areaRatio, minHeight, maxHeight, heightRatio }` | Estabilidade da área opaca e da altura da caixa delimitadora nos quadros não vazios (`min / max`, ou `1` quando vazio). |
| `paletteFlicker` | `{ oscillatingPixels, singleFrameColorCount, singleFrameColors }` | Quantidade de pixels únicos `(x, y)` com oscilação `A → B → A` em quaisquer 3 passos opacos consecutivos, mais cores que aparecem em apenas 1 quadro único (quando há ≥ 2 quadros únicos, limitado aos primeiros 16 hex ordenados). |
| `loopSeam` | `null` ou `{ fromFrame, toFrame, changedPixels, changedRatio, baseYDelta, centerDelta }` | `null` quando `loop` é `false` ou a sequência tem menos de 2 passos; caso contrário compara o último passo de reprodução de volta ao primeiro (`changedPixels / unionOpaque`). |

### Fatia 2: Enquadramento ancorado do canvas (`reframe_sprite`, `PAP-A-192`)

`reframe_sprite` redimensiona a grade de pixels de um sprite sem reamostrar. A ferramenta desloca todos os cels das camadas por inteiros exatos `(dx, dy)` e soma o mesmo `(dx, dy)` às raízes FK do rig (`parentId: null`), preservando 100% da animação. Para evitar que o desenho "pule" na página, o ajuste atualiza `width` e `height` proporcionalmente para manter o `pixelScale` atual e compensa `x` e `y` do nó pelo deslocamento da âncora. Se a redução cortar pixels opacos, a ferramenta recusa a operação com um erro acionável informando a caixa ocupada, salvo quando `allowCrop: true` é passado.

O planejador puro `reframeSpriteOps(doc, spriteId, options)` entra nos dois cores (TS e Go com goldens) emitindo ops `update` padrão, sem novo tipo de op nem mudança no protocolo de sync.

Parâmetros:

- Dimensões alvo via `scale` (`1.0..3.0` no lado maior, quadrado ou preservando a proporção) ou `gridWidth`/`gridHeight` explícitos (`1..1024`).
- `anchor`: `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left` ou `bottom-right`.
- `fill`: `"transparent"`, índice ou cor da paleta, ou `"edge-extend"` com `fillLayerId` opcional.
- `allowCrop`: padrão `false`.

### Fatia 3: Interpolação de keyframes FK (`interpolate_rig`, `PAP-A-193`)

`interpolate_rig` preenche as poses intermediárias do rig FK em um único passo de undo (`update`). O planejador puro `interpolateRigOps(doc, spriteId, options)` entra nos dois cores (TS e Go com goldens) e grava as poses interpoladas direto em `sprite.rig.poses`. Como o schema do documento não muda, `spriteRaster` ao vivo, `bake_rig`, `preview_animation`, o JSON exportado e o painel `PixelRig` na web funcionam de imediato. O core continua agnóstico à anatomia, sem presets rígidos de ciclos humanoides embutidos.

O planejador lê `keyframes` esparsos explícitos ou os quadros já posados no intervalo ou `tag`, com suporte a:

- Interpolação angular pelo menor arco (`shortest-angle`).
- Curvas de *easing*: `linear`, `ease-in`, `ease-out`, `ease-in-out` e `overshoot`.
- `loop: true`, que trata o quadro `end + 1` como retorno ao primeiro keyframe para fechar o ciclo.
- `lockBones` para estabilização em espaço de mundo (como `fixed-head`), compensando a rotação acumulada dos ossos pais.
- `linkCelsFrom` opcional com paridade ao `pose_rig`.

### Fatia 4: Rotação própria para pixel art e pós-composição no bake (`PAP-A-194`)

#### Filtro de rotação RotSprite

`sprite.rig` ganha o campo opcional `rotationFilter?: "nearest" | "rotsprite"`, com padrão `"nearest"` para manter documentos e goldens existentes idênticos byte a byte. Quando `"rotsprite"` estiver ativo, tanto `spriteRaster` ao vivo quanto `bake_rig` usam o mesmo amostrador inteiro determinístico RotSprite: upscale 3× Scale3x/AdvMAME3x, rotação inversa e downsample 3× determinístico por maioria ou centro. Isso preserva a invariante de paridade exata do ADR 0022 (`spriteRaster(bakedDoc) === spriteRaster(liveDoc)`).

#### Opções de pós-processamento no bake

`bake_rig` ganha três opções não destrutivas de pós-processamento:

- `cleanupOrphans`: remove pixels isolados de 1 px gerados por rotação em cada cel assado.
- `postOutline`: aplica contorno externo de 1 px na silhueta composta final sobre uma camada `sprite_layer` dedicada `"Outline"`, mantendo as camadas das partes editáveis sem costuras internas duplicadas.
- `smear`: desenha arcos de movimento entre posições consecutivas da ponta (`tip`) dos ossos escolhidos em uma camada `sprite_layer` dedicada `"Smear"`, usando os índices ou cores escolhidos da paleta.

### Fatia 5: Recuperação de grade e quantização conjunta na importação (`pixelate`, `PAP-A-195`)

`import_sprite` (MCP) e `POST /api/sprite/import` (HTTP) aceitam um bloco opcional `pixelate` implementado em Go puro, reaproveitando `server/internal/vision` (`edge.go`, `quantize.go`, `color.go`).

Modos de amostragem (`mode`):

- `"auto_grid"`: detecta o passo nativo de pixel por projeção de gradiente e amostragem *k-centroid* por célula.
- `"k_centroid"`: faz downscale para `targetWidth`/`targetHeight` explícitos via *k-centroid* por célula.
- `"pixeloe"`: faz preservação morfológica local de contornos de alto contraste antes do downscale.

Opções de alfa e paleta:

- `cleanAlpha` (padrão `true`): aplica limiar de alfa binário.
- `maxColors` (padrão `24` quando não há `palette` explícita).
- `sharedPalette` (padrão `true`): extrai uma única paleta OKLab compartilhada entre todos os quadros da folha ou lista antes de indexar, eliminando *flicker* de quantização entre quadros.

## Consequências

- As Fatias 1, 2, 3 e 5 não alteram o schema do documento. A Fatia 4 adiciona apenas um campo opcional com padrão (`rig.rotationFilter`), sem impacto em sprites existentes.
- Cada novo helper e planejador entra nos dois cores (`packages/core` e `server/internal/core`), com fixtures golden em `server/internal/core/testdata/golden.json`.
- Orçamentos de performance no pior caso são adicionados por fatia em `packages/e2e/test/perf/`, começando por `spriteAuditMs` na Fatia 1.
- As evoluções de UI (arrastar ossos no canvas, diálogos de reframe e interpolação, ferramentas pixel-perfect, seleção e simetria) seguem em PRs *design-first* desenhados no Paprika via MCP.
