[🇺🇸 English](../../en-US/adr/0024-pixel-art-animation-toolkit.md) | 🇧🇷 Português

# ADR 0024: Kit determinístico de animação em pixel art (Camada 1)

- **Status:** Aceito (2026-12-06)
- **Data:** 2026-12-06
- **Código:** `packages/core` (`spriteAnim.ts`, `spriteRig.ts`, `spriteOps.ts`, `index.ts`), o port em Go em `server/internal/core` (`spriteanim.go`, `spriterig.go`, `spriteops.go`, `sprite_golden_test.go`), `server/internal/server` (`mcp_anim.go`, `mcp_sprite.go`, `mcp_rig.go`, `sprite_import.go`), `server/contract/mcp.json`, `apps/web/src/components/frontends/canvas/overlays/pixel-edit.tsx`
- **Relacionado:** [ADR 0013: Nós de sprite](0013-nos-de-sprite.md), [ADR 0022: Rigging e skeleton para pixel art](0022-rigging-de-sprites.md), [ADR 0023: Suite de animação para pixel art](0023-suite-animacao-sprites.md)

## Contexto

Com os ADRs 0013, 0022 e 0023, o Paprika já oferece sprites multi-camada indexados e RGBA, cels esparsos e vinculados, rigging cutout FK com *bake* reversível, onion skin configurável, verificação em filmstrip (`preview_animation`), importação `.ase`/`.aseprite` e exportação `SpriteFrames` (`.tres`) para Godot 4.

Na prática, produzir ciclos limpos de animação em pixel art ainda esbarra em cinco gargalos determinísticos antes de qualquer interpolação externa ou neural:

1. **Feedback temporal limitado e bug visual no onion skin do canvas.** `preview_animation` reporta apenas `staticTransitions` (quadros consecutivos byte-a-byte idênticos); não detecta silhuetas encostando na borda, deriva de chão/pivô, colapso de área/altura, *flicker* cromático de 1 quadro ou salto na emenda do loop. Além disso, em `PixelEditOverlay`, o canvas `onion` chama `spriteOnionRaster` com o quadro ativo opaco por baixo de `main`, fazendo pixels apagados em tempo real com a borracha continuarem visíveis até soltar o ponteiro.
2. **Falta de enquadramento ancorado do canvas.** Sprites recortados rente à pose de repouso não têm margem para pulos, golpes ou recuo. Alterar `gridWidth`/`gridHeight` hoje não desloca cels e raízes FK em conjunto.
3. **Poses de rig quadro a quadro.** `pose_rig` exige informar cada quadro manualmente; criar ciclos fluidos exige calcular na mão ângulos intermediários, curvas de *easing*, estabilização de cabeça no espaço de mundo e fechamento de loop.
4. **Artefatos de rotação *nearest-neighbor* pura no rig.** Girar camadas cutout apenas com amostragem inversa *nearest-neighbor* produz degraus quebrados, furos internos, pixels órfãos de 1 px e costuras duplas entre juntas adjacentes.
5. **Falta de recuperação de grade e quantização sem *flicker* na importação.** `import_sprite` assume PNGs já em grade 1:1 limpa. Rascunhos em alta resolução ou quadros gerados chegam com anti-aliasing, *mixels*, bordas semitransparentes e cintilação de paleta entre quadros.

Este ADR define a arquitetura da **Camada 1** (recursos 100% determinísticos no Core + MCP), entregue em cinco fatias independentes na ordem de dependência. Evoluções de UI no modo pixel (drag de ossos no canvas, ferramentas de seleção/simetria) ficam para PRs seguintes *design-first*, e provedores externos/locais de IA (Camada 2) ficam fora deste escopo.

## Decisão

### Fatia 1 — `includeCurrent` no onion skin e auditoria temporal determinística (`PAP-A-191`)

1. **`includeCurrent` em `spriteOnionRaster`.**
   - `SpriteOnionOptions` ganha `includeCurrent?: boolean` (padrão `true`, mantendo inalterados todos os chamadores, screenshots e goldens atuais).
   - Quando `includeCurrent` for `false`, `spriteOnionRaster` compõe apenas os fantasmas `before` e `after` (devolvendo um raster totalmente transparente quando nenhum fantasma é desenhado).
   - `PixelEditOverlay` passa `includeCurrent: false` ao canvas `onion` de fundo, para que traços de borracha em tempo real em `main` revelem transparência e fantasmas imediatamente.
2. **`spriteAuditAnimation` em ambos os cores (TS + Go com goldens).**
   - Assinatura: `spriteAuditAnimation(doc, spriteId, { tag?, playOrder? })` (`playOrder` padrão `true`, alinhado ao `preview_animation`).
   - Fica fora de `lint_design` por padrão para não pagar custo de rasterização de sprites no lint geral de página; é sempre devolvido em `structuredContent` do `preview_animation` (reaproveitando os rasters em cache da sequência).
   - Retorna métricas determinísticas com matemática inteira de pixels e `round4`:
     - `staticTransitions`: `[{ step, fromFrame, toFrame }]` — passos consecutivos de reprodução com rasters RGBA idênticos byte a byte (preserva o campo existente do `preview_animation`).
     - `clippedEdges`: `[{ frame, edges }]` — quadros únicos (ordem crescente) com pixels opacos (`alpha > 0`) tocando `top` (`y = 0`), `right` (`x = W - 1`), `bottom` (`y = H - 1`) ou `left` (`x = 0`).
     - `pivotDrift`: `{ baseYMin, baseYMax, baseYRange, maxCenterStep, maxCenterStepIndex }` — variação da linha de base (`max y` de pixels opacos) e maior salto euclidiano do centroide entre passos consecutivos não vazios.
     - `areaStability`: `{ emptyFrames, minArea, maxArea, areaRatio, minHeight, maxHeight, heightRatio }` — estabilidade de área opaca e altura da caixa delimitadora nos quadros não vazios (`min / max`, `1` quando vazio).
     - `paletteFlicker`: `{ oscillatingPixels, singleFrameColorCount, singleFrameColors }` — quantidade de pixels únicos `(x, y)` com oscilação `A → B → A` em quaisquer 3 passos opacos consecutivos, mais cores que aparecem em apenas 1 quadro único (quando há ≥ 2 quadros únicos, limitado aos primeiros 16 hex ordenados).
     - `loopSeam`: `null` quando `loop` é `false` ou a sequência tem menos de 2 passos; caso contrário `{ fromFrame, toFrame, changedPixels, changedRatio, baseYDelta, centerDelta }` comparando o último passo de reprodução de volta ao primeiro (`changedPixels / unionOpaque`).

### Fatia 2 — Enquadramento ancorado do canvas (`reframe_sprite`, `PAP-A-192`)

- Planejador puro `reframeSpriteOps(doc, spriteId, options)` em ambos os cores (TS + Go com goldens) emitindo ops `update` padrão (sem novo tipo de op nem mudança no protocolo de sync), exposto na ferramenta MCP dedicada `reframe_sprite`.
- Parâmetros: dimensões alvo via `scale` (`1.0..3.0`) ou `gridWidth`/`gridHeight` explícitos (`1..1024`), `anchor` (`center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right`), `fill` (`"transparent"`, índice/cor da paleta ou `"edge-extend"` com `fillLayerId` opcional) e `allowCrop` (padrão `false`).
- Desloca todos os cels das camadas por inteiros exatos `(dx, dy)` sem reamostrar e soma o mesmo `(dx, dy)` às raízes FK do rig (`parentId: null`), preservando 100% da animação.
- Preserva o `pixelScale` atual na página atualizando `width`/`height` proporcionalmente e ajustando `x`/`y` do nó pelo deslocamento da âncora, evitando que o desenho "pule" na página.
- Recusa reduções que cortariam pixels opacos com erro acionável indicando a caixa ocupada, salvo quando `allowCrop: true` é passado.

### Fatia 3 — Interpolação de keyframes FK (`interpolate_rig`, `PAP-A-193`)

- Planejador puro `interpolateRigOps(doc, spriteId, options)` em ambos os cores (TS + Go com goldens), exposto na ferramenta MCP dedicada `interpolate_rig`.
- Materializa as poses interpoladas diretamente em `sprite.rig.poses` num único passo de undo (`update`) — zero mudança no schema do documento, mantendo compatibilidade imediata com `spriteRaster`, `bake_rig`, `preview_animation`, JSON exportado e painel `PixelRig`.
- Lê `keyframes` esparsos explícitos ou os quadros já posados no intervalo/`tag`, preenchendo os intermediários com:
  - interpolação angular pelo menor arco (`shortest-angle`),
  - curvas de *easing* (`linear`, `ease-in`, `ease-out`, `ease-in-out`, `overshoot`),
  - `loop: true` (fechando o ciclo do último keyframe de volta ao primeiro),
  - `lockBones` (estabilização em espaço de mundo como *fixed-head*, compensando a rotação acumulada dos ossos pais),
  - `linkCelsFrom` opcional com paridade ao `pose_rig`.
- Mantém o core agnóstico de anatomia (sem presets rígidos de ciclos humanoides embutidos).

### Fatia 4 — Rotação própria para pixel art e pós-composição no bake (`PAP-A-194`)

- `sprite.rig` ganha `rotationFilter?: "nearest" | "rotsprite"` opcional (padrão `"nearest"`, mantendo documentos e goldens existentes idênticos).
- Quando `"rotsprite"` estiver ativo, tanto `spriteRaster` ao vivo quanto `bake_rig` usam o mesmo amostrador inteiro determinístico RotSprite (upscale 3× Scale3x/AdvMAME3x → rotação inversa → downsample 3× determinístico por maioria/centro), preservando a invariante de paridade exata do ADR 0022 (`spriteRaster(bakedDoc) === spriteRaster(liveDoc)`).
- `bake_rig` ganha opções não-destrutivas de pós-processamento:
  - `cleanupOrphans`: remove pixels isolados de 1 px gerados por rotação em cada cel assado.
  - `postOutline`: aplica contorno externo de 1 px na silhueta composta final sobre uma camada `sprite_layer` dedicada `"Outline"`, mantendo as camadas das partes editáveis sem costuras internas duplicadas.
  - `smear`: gera arcos de movimento entre posições consecutivas da ponta (`tip`) dos ossos escolhidos em uma camada `sprite_layer` dedicada `"Smear"` usando índices/cores da paleta.

### Fatia 5 — Recuperação de grade e quantização conjunta na importação (`pixelate`, `PAP-A-195`)

- `import_sprite` (MCP) e `POST /api/sprite/import` (HTTP) ganham um bloco opcional `pixelate` implementado em Go puro reaproveitando `server/internal/vision` (`edge.go`, `quantize.go`, `color.go`):
  - `mode`: `"auto_grid"` (detecta passo nativo por projeção de gradiente + amostragem *k-centroid* por célula), `"k_centroid"` (downscale para `targetWidth`/`targetHeight` explícitos via *k-centroid*) ou `"pixeloe"` (preservação morfológica local de contornos de alto contraste antes do downscale).
  - `cleanAlpha` (padrão `true`, alfa binário), `maxColors` (padrão `24` quando não há `palette` explícita) e `sharedPalette` (padrão `true`: extrai uma única paleta OKLab compartilhada entre todos os quadros da folha/lista antes de indexar, eliminando *flicker* de quantização).

## Consequências

- As Fatias 1, 2, 3 e 5 exigem **zero mudança no schema do documento**; a Fatia 4 adiciona apenas um campo opcional com padrão (`rig.rotationFilter`), sem impacto em sprites existentes.
- Cada novo helper e planejador entra nos dois cores (`packages/core` e `server/internal/core`) com fixtures golden em `server/internal/core/testdata/golden.json`.
- Orçamentos de performance no pior caso são adicionados por fatia em `packages/e2e/test/perf/` (começando por `spriteAuditMs` na Fatia 1).
- As evoluções de UI (drag de ossos no canvas, diálogos de reframe/interpolação, ferramentas pixel-perfect/seleção/simetria) seguem em PRs *design-first* desenhados no Paprika via MCP.
