[🇺🇸 English](../../en-US/adr/0023-sprite-animation-suite.md) | 🇧🇷 Português

# ADR 0023: Suíte de animação para pixel art (onion skin, verificação em filmstrip e presets de engine)

- Status: Aceito (2026-12-04)
- Data: 2026-12-04
- Código: `packages/core` (`spriteAnim.ts`, `index.ts`), port em Go em `server/internal/core` (`spriteanim.go`, `sprite_golden_test.go`), `server/internal/export` (`sprite.go`, `sprite_filmstrip.go`, `sprite_godot.go`), `server/internal/server` (`mcp.go`, `mcp_sprite.go`, `mcp_anim.go`, `http.go`), `server/contract/mcp.json`
- Relacionado: [ADR 0013: Nós de sprite](0013-nos-de-sprite.md), [ADR 0022: Rigging e skeleton para pixel art](0022-rigging-de-sprites.md)

## Contexto

Sprites no Paprika já modelam frames com duração individual, tags nomeadas (`forward`, `reverse`, `pingpong`, `pingpong_reverse`, `repeat`), cels vinculados (ADR 0013) e rigging cutout em FK ao vivo com poses por frame (ADR 0022). Ainda existiam três lacunas para a verificação visual e a entrega de animações a game engines:

1. O onion skin não era configurável no core nem nos screenshots. `render_screenshot` renderizava um único frame (`frame: N`), e o overlay do canvas web mostrava apenas `frame - 1` com 25% de opacidade fixa, sem tint, sem frames futuros (`after`), sem wrap em loop e sem paridade no servidor.
2. Não havia como inspecionar um ciclo completo de uma vez. Revisar uma animação pelo MCP exigia chamar `render_screenshot` frame a frame ou exportar um sprite sheet cru, sem fundo quadriculado de contraste, rótulos de frame e duração, expansão da ordem de reprodução ou overlay dos bones do rig.
3. Os presets de exportação para game engines eram limitados. `export_sprite` gerava JSON Paprika e Aseprite (com `layers` vazio e sem `repeat` nas tags), mas não emitia resumo de playback (FPS, duração total, flag de loop) nem o recurso nativo `SpriteFrames` (`.tres`) do Godot 4.

Seguindo a mesma ordem de entrega do ADR 0022, esta decisão cobre primeiro os helpers de animação no core (TypeScript e Go com paridade por goldens), as ferramentas MCP e os presets de exportação. As atualizações de interface no modo pixel (controles configuráveis de onion skin, preview na timeline e presets no diálogo de exportação) ficam para uma etapa seguinte com board design-first.

## Decisão

### 1. Sequência canônica de reprodução (`spritePlaySequence`)

O TypeScript expõe `spritePlaySequence(doc, spriteId, tag?)` e o Go expõe `SpritePlaySequence(doc, spriteID, tag)`. Para o sprite inteiro ou para uma tag nomeada, o helper resolve os índices de frames na ordem de reprodução e expande `forward`, `reverse`, `pingpong` (`[0..n-1, n-2..1]`) e `pingpong_reverse` (`[n-1..0, 1..n-2]`).

Ele também calcula quatro campos de reprodução:

- `totalDurationMs`: soma das durações dos frames na sequência de reprodução
- `fps`: `round4(frames.length * 1000 / totalDurationMs)`
- `repeat`: `tag.repeat` ou `null`
- `loop`: `repeat !== 1`

Para acompanhar o schema do core, `create_sprite` e `edit_frames` também aceitam `repeat` opcional (`0..65535`) nas tags.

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

#### Suporte a rigs e compatibilidade com renderizadores

Cada frame fantasma passa por `spriteRaster`, portanto as poses FK ao vivo do ADR 0022 aparecem no onion skin automaticamente, sem código específico para rig.

O protocolo de renderização não muda. `spriteOnionFrameDoc` cria uma cópia temporária do documento para renderização e substitui cada sprite por uma única `sprite_layer` RGBA no frame `"0"` com o raster já composto. Ele remove `rig` nessa cópia para que as poses não sejam aplicadas duas vezes. Com isso, `render_screenshot`, `/api/screenshot`, `paprika-render` e Chromium renderizam o onion skin de forma idêntica.

#### Matemática inteira para paridade TS/Go

Para manter a saída idêntica entre TypeScript e Go, a composição usa aritmética inteira:

- Byte base de opacidade: $A_0 = \lfloor \text{clamp}(\text{opacity}, 0.05, 0.95) \times 255 + 0.5 \rfloor$.
- Opacidade por distância em um lado com `count` fantasmas na distância $d \in [1, \text{count}]$ (compostos do mais distante ao mais próximo): $A_d = \max(1, \lfloor A_0 \cdot (\text{count} + 1 - d) / \text{count} \rfloor)$.
- Canais RGB tingidos quando `tint` está ativo, misturados com a cor de tint $(T_r, T_g, T_b)$ por arredondamento inteiro: $c' = \lfloor (90 c + 165 T + 127) / 255 \rfloor$.
- O alfa efetivo é `div255(srcA * A_d)`, composto de trás para frente (`before` do mais distante ao mais próximo, depois `after` do mais distante ao mais próximo e o `frame` ativo com opacidade total por cima) com o mesmo blend inteiro Porter-Duff `over` de `spriteRaster`.

### 3. Verificação visual em filmstrip (`preview_animation` e `export_sprite` `format: "filmstrip"`)

#### Formato filmstrip em `export_sprite`

`export_sprite` adiciona `format: "filmstrip"` (também disponível em `GET /api/sprite?format=filmstrip`) e gera `<base>-filmstrip.png`:

- Cada frame é desenhado sobre um fundo quadriculado de transparência em `scale` inteiro (escalado automaticamente para pelo menos 64 px por célula quando omitido em `preview_animation`).
- Os frames ficam organizados em grade (`columns`, padrão de até 8 colunas), com cabeçalho por célula exibindo o índice do frame (`#0`, `#1`, ...), a duração (`100ms`) e o nome da tag quando filtrada.
- As opções incluem `playOrder` para expandir a ordem de reprodução da tag, `onion` para aplicar onion skin em cada célula e `showRig` para desenhar bones e juntas FK do ADR 0022 calculados por `RigWorldBones` sobre cada célula.

#### Inspeção em chamada única com `preview_animation`

`preview_animation` é uma ferramenta MCP somente leitura (`readOnlyHint: true`) para inspeção visual e diagnóstica de um ciclo de animação em uma única chamada. Ela usa `playOrder: true`, escala legível automática e `showRig: true` quando o sprite possui rig.

A ferramenta retorna o PNG do filmstrip (inline ou salvo em `path`) junto com `structuredContent`, que informa:

- A sequência de reprodução, `totalDurationMs`, `fps`, `loop` e `repeat`
- O resumo de todas as tags e o resumo do rig
- `staticTransitions`: transições consecutivas com rasters idênticos byte a byte, úteis para identificar travamentos acidentais ou cels não editados

### 4. Presets de exportação para engines (`paprika`, `aseprite`, `godot`)

`export_sprite` e `GET /api/sprite` estendem o parâmetro `json` para `"paprika" | "aseprite" | "godot"` (padrão `"paprika"`).

#### `paprika`

`paprika` preserva todos os campos existentes (`image`, `size`, `frameSize`, `scale`, `frames`, `tags` e `rig` do ADR 0022), inclui `repeat` nas tags quando definido e adiciona o resumo `animations` (`name`, `frames` na ordem de reprodução, `direction`, `repeat`, `loop`, `totalDurationMs`, `fps`).

#### `aseprite`

`aseprite` preenche `meta.layers` com as camadas `sprite_layer` não-referência reais do sprite (`{ name, opacity, blendMode: "normal" }`) e emite `repeat` como string em `meta.frameTags` quando definido, conforme a especificação JSON do Aseprite.

#### `godot`

`godot` gera `<base>-sheet.png` e `<base>.tres` (`text/plain; charset=utf-8`), um recurso `SpriteFrames` do Godot 4 (`[gd_resource type="SpriteFrames" format=3]`). O arquivo `.tres` contém:

- Um `ExtResource` para a textura do sheet
- Um sub-recurso `AtlasTexture` por retângulo de frame
- Uma entrada em `animations` por tag (ou `"default"` sem tags), preservando direção de reprodução (`reverse`, `pingpong`, `pingpong_reverse`), `loop` (`repeat !== 1`), `speed` (FPS) e multiplicadores de `duration` por frame

## Consequências

- Nenhuma mudança no schema do documento: arquivos `.paprika.json`, linhas SQLite e payloads de sync permanecem intactos, e sprites sem tags ou rig não têm custo adicional.
- Fixtures golden em `server/internal/core/testdata/golden.json` travam a paridade TS/Go de `spriteOnionRaster`, `spriteOnionFrameDoc` e `spritePlaySequence`.
- `packages/e2e/test/perf/` aplica um orçamento de performance no pior caso (`spriteOnionFrameMs`: 256×256, 8 camadas × 24 frames, onion `before: 2, after: 2, tint: true`).
- A UI do modo pixel (popover de onion skin, preview flutuante de animação, editor de tags/`repeat` e opção Godot no diálogo de Exportação) fica para um PR seguinte com board design-first desenhado no Paprika via MCP.
