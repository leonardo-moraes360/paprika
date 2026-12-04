[🇺🇸 English](../../en-US/adr/0023-sprite-animation-suite.md) | 🇧🇷 Português

# ADR 0023: Suite de animação para pixel art (onion skin, verificação em filmstrip e presets de engine)

- **Status:** Aceito (2026-12-04)
- **Data:** 2026-12-04
- **Código:** `packages/core` (`spriteAnim.ts`, `index.ts`), o port em Go em `server/internal/core` (`spriteanim.go`, `sprite_golden_test.go`), `server/internal/export` (`sprite.go`, `sprite_filmstrip.go`, `sprite_godot.go`), `server/internal/server` (`mcp.go`, `mcp_sprite.go`, `mcp_anim.go`, `http.go`), `server/contract/mcp.json`
- **Relacionado:** [ADR 0013: Nós de sprite](0013-nos-de-sprite.md), [ADR 0022: Rigging e skeleton para pixel art](0022-rigging-de-sprites.md)

## Contexto

Sprites no Paprika já modelam frames com duração individual, tags nomeadas (`forward`, `reverse`, `pingpong`, `pingpong_reverse`, `repeat`), cels vinculados (ADR 0013) e rigging cutout em FK ao vivo com poses por frame (ADR 0022). Ainda assim, a verificação visual e a entrega de animações para engines de jogos tinham três lacunas:

1. **Sem onion skin configurável no core nem nos screenshots.** `render_screenshot` renderiza apenas um frame (`frame: N`), e o overlay do canvas web mostrava apenas `frame - 1` com 25% de opacidade fixa, sem tint, sem frames futuros (`after`), sem wrap em loop e sem paridade no servidor.
2. **Sem inspeção rápida de um ciclo completo.** Revisar uma animação pelo MCP exigia chamar `render_screenshot` frame a frame ou exportar um sheet cru sem fundo quadriculado, rótulos de frame/duração, expansão da ordem de reprodução ou overlay dos bones do rig.
3. **Presets limitados para game engines.** `export_sprite` gerava JSON Paprika e Aseprite (com `layers` vazio e sem `repeat` nas tags), mas não incluía resumo de playback (FPS, duração total, loop) nem recurso nativo `SpriteFrames` (`.tres`) do Godot 4.

Seguindo a mesma diretriz de entrega do ADR 0022, este ADR estabelece primeiro os helpers no core (TypeScript + Go com goldens), as ferramentas MCP e os presets de exportação, deixando a UI no modo pixel (controles de onion skin, preview de animação, presets no diálogo de exportação) para uma etapa seguinte com board design-first.

## Decisão

### 1. Sequência canônica de reprodução (`spritePlaySequence`)

Ambos os cores expõem `spritePlaySequence(doc, spriteId, tag?)` (TS) e `SpritePlaySequence(doc, spriteID, tag)` (Go):

- Resolve os índices de frames na ordem de reprodução para o sprite inteiro ou para uma tag nomeada, expandindo `forward`, `reverse`, `pingpong` (`[0..n-1, n-2..1]`) e `pingpong_reverse` (`[n-1..0, 1..n-2]`).
- Calcula `totalDurationMs` (soma das durações na sequência de reprodução), `fps` (`round4(frames.length * 1000 / totalDurationMs)`), `repeat` (`tag.repeat` ou `null`) e `loop` (`repeat !== 1`).
- Alinha `create_sprite` e `edit_frames` ao schema do core aceitando `repeat` opcional (`0..65535`) nas tags.

### 2. Onion skin configurável e determinístico (`spriteOnionRaster` e `spriteOnionFrameDoc`)

Ambos os cores expõem `spriteOnionRaster(doc, spriteId, frame, options?)` e `spriteOnionFrameDoc(doc, frame, options?)`:

```text
SpriteOnionOptions
  before?: number        // 0..8 frames anteriores (padrão 1)
  after?: number         // 0..8 frames seguintes (padrão 1)
  opacity?: number       // 0.05..0.95 opacidade base do fantasma a distância 1 (padrão 0.35)
  tint?: boolean         // true (padrão): tinge anteriores em vermelho (#e11d48) e seguintes em azul (#2563eb)
  beforeColor?: string   // #rgb ou #rrggbb (padrão "#e11d48")
  afterColor?: string    // #rgb ou #rrggbb (padrão "#2563eb")
  loop?: boolean         // faz wrap dos vizinhos dentro do intervalo do sprite/tag (padrão false)
  tag?: string           // tag opcional usada para limitar e fazer wrap dos vizinhos
```

- **Matemática inteira para paridade TS/Go:**
  - Byte base de opacidade: $A_0 = \lfloor \text{clamp}(\text{opacity}, 0.05, 0.95) \times 255 + 0.5 \rfloor$.
  - Para um lado com `count` fantasmas na distância $d \in [1, \text{count}]$ (compostos do mais distante ao mais próximo): $A_d = \max(1, \lfloor A_0 \cdot (\text{count} + 1 - d) / \text{count} \rfloor)$.
  - Com `tint` ativo, cada canal RGB mistura com a cor de tint $(T_r, T_g, T_b)$ por arredondamento inteiro: $c' = \lfloor (90 c + 165 T + 127) / 255 \rfloor$.
  - O alfa efetivo é `div255(srcA * A_d)`, composto de trás para frente (`before` mais distante→mais próximo, depois `after` mais distante→mais próximo e o `frame` ativo com opacidade total por cima) usando o mesmo blend inteiro Porter-Duff `over` de `spriteRaster`.
- **Suporte automático a rigs (ADR 0022):** Cada frame fantasma é rasterizado via `spriteRaster`, portanto poses FK ao vivo aparecem automaticamente no onion skin.
- **Sem mudanças no protocolo de renderização:** `spriteOnionFrameDoc` substitui cada sprite em uma cópia temporária por uma única `sprite_layer` RGBA no frame `"0"` contendo o raster já composto com onion skin (removendo `rig` nessa cópia para não transformar duas vezes). Assim, `render_screenshot`, `/api/screenshot`, `paprika-render` e Chromium renderizam o onion skin de forma idêntica.

### 3. Verificação visual em filmstrip (`preview_animation` e `export_sprite` `format: "filmstrip"`)

- **`export_sprite`** ganha `format: "filmstrip"` (também disponível em `GET /api/sprite?format=filmstrip`), gerando `<base>-filmstrip.png`:
  - Renderiza cada frame sobre um fundo quadriculado de transparência em `scale` inteiro (escalado automaticamente para pelo menos 64 px por célula quando omitido em `preview_animation`).
  - Organiza os frames em grade (`columns`, padrão até 8 colunas no filmstrip) com cabeçalho por célula exibindo índice do frame (`#0`, `#1`, …), duração (`100ms`) e nome da tag quando filtrada.
  - Suporta `playOrder` (expandir ordem de reprodução da tag), `onion` (aplicar onion skin em cada célula) e `showRig` (desenhar bones e juntas FK do ADR 0022 via `RigWorldBones` sobre cada célula).
- **`preview_animation`** (ferramenta MCP somente leitura, `readOnlyHint: true`):
  - Inspeção visual e diagnóstica completa de um ciclo em uma única chamada. Usa `playOrder: true`, escala legível automática e `showRig: true` quando o sprite possui rig.
  - Retorna o PNG do filmstrip (inline ou salvo em `path`) mais `structuredContent` com a sequência de reprodução, `totalDurationMs`, `fps`, `loop`, `repeat`, resumo de todas as tags, resumo do rig e `staticTransitions` (transições consecutivas com rasters idênticos byte a byte, detectando travamentos acidentais ou cels não editados).

### 4. Presets de exportação para engines (`paprika`, `aseprite`, `godot`)

`export_sprite` (e `GET /api/sprite`) estende `json` para `"paprika" | "aseprite" | "godot"` (padrão `"paprika"`):

- **`paprika`**: preserva todos os campos existentes (`image`, `size`, `frameSize`, `scale`, `frames`, `tags` e `rig` do ADR 0022), inclui `repeat` nas tags quando definido e adiciona o resumo `animations` (`name`, `frames` na ordem de reprodução, `direction`, `repeat`, `loop`, `totalDurationMs`, `fps`).
- **`aseprite`**: preenche `meta.layers` com as camadas `sprite_layer` não-referência reais do sprite (`{ name, opacity, blendMode: "normal" }`) e emite `repeat` como string em `meta.frameTags` quando definido, conforme a especificação JSON do Aseprite.
- **`godot`**: gera `<base>-sheet.png` e `<base>.tres` (`text/plain; charset=utf-8`), um recurso `SpriteFrames` do Godot 4 (`[gd_resource type="SpriteFrames" format=3]`) com `ExtResource` para a textura do sheet, um `AtlasTexture` por retângulo de frame e uma entrada em `animations` por tag (ou `"default"` sem tags) respeitando direção (`reverse`, `pingpong`, `pingpong_reverse`), `loop` (`repeat !== 1`), `speed` (FPS) e multiplicadores de `duration` por frame.

## Consequências

- Nenhuma mudança no schema do documento: arquivos `.paprika.json`, linhas SQLite e sync permanecem intactos, e sprites sem tags ou rig têm custo zero.
- `spriteOnionRaster`, `spriteOnionFrameDoc` e `spritePlaySequence` ficam travados por fixtures golden em `server/internal/core/testdata/golden.json`.
- Um orçamento de performance no pior caso (`spriteOnionFrameMs`: 256×256, 8 camadas × 24 frames, onion `before: 2, after: 2, tint: true`) é aplicado em `packages/e2e/test/perf/`.
- A UI do modo pixel (popover de onion skin, preview flutuante de animação, editor de tags/`repeat`, opção Godot no diálogo de Exportação) fica para um PR seguinte com board design-first desenhado no Paprika via MCP.
