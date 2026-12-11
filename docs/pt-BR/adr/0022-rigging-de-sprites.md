[🇺🇸 English](../../en-US/adr/0022-sprite-rigging.md) | 🇧🇷 Português

# ADR 0022: Rigging e skeleton para pixel art

- Status: Aceito (2026-12-04)
- Data: 2026-12-04
- Código: `packages/core` (`schema.ts`, `sprite.ts`, `spriteRig.ts`, `spriteOps.ts`), o port em Go em `server/internal/core` (`schema_sprite.go`, `sprite.go`, `spriterig.go`, `spriteops.go`), `server/internal/export/sprite.go`, `server/contract/mcp.json`, `server/internal/server/mcp_rig.go`
- Relacionado: [ADR 0013: Nós de sprite](0013-nos-de-sprite.md)

## Contexto

Sprites no Paprika (ADR 0013) guardam uma grade fixa de pixels, paleta, frames, tags e filhos `sprite_layer` com cels esparsos codificados em RLE. Animar um personagem em partes (cabeça, tronco, braços, pernas, armas) manualmente exige redesenhar ou deslocar cels frame a frame, e agentes não tinham como posar um personagem hierarquicamente entre frames.

O rigging em pixel art precisa atender a quatro requisitos:

- Preservar bordas nítidas de pixel.
- Encaixar-se na árvore existente `sprite` + `sprite_layer`.
- Manter paridade determinística byte a byte entre TypeScript e Go (`spriteRaster`).
- Permitir voltar ao retoque manual pixel a pixel a qualquer momento.

## Decisão

### 1. Skeleton em cutout por camada com forward kinematics (FK)

Um `sprite` ganha o campo opcional `rig`, e uma `sprite_layer` ganha o campo opcional `boneId` para vincular essa camada a um bone no rig do sprite pai. Quando `rig` é omitido, documentos, goldens e `spriteRaster` têm custo zero e permanecem inalterados.

```text
sprite
  rig?: {
    bones: [                       // até 64 bones
      {
        id: string,                // [A-Za-z0-9_-]{1,64}, único no rig
        name: string,              // 1..100 caracteres
        parentId: string | null,   // id do bone pai (null para raízes)
        x: number,                 // X da junta em repouso (grade do sprite se raiz, local ao pai se filho)
        y: number,                 // Y da junta em repouso (grade do sprite se raiz, local ao pai se filho)
        rotation: number,          // ângulo de repouso em graus (horário na tela: +X direita, +Y baixo)
        length: number,            // comprimento do bone em pixels da grade (0..1024, para ponta e visualização)
      }
    ],
    poses: {
      "<frameIndex>": {
        "<boneId>": {
          dx?: number,             // deslocamento X local relativo à pose de repouso
          dy?: number,             // deslocamento Y local relativo à pose de repouso
          rotation?: number,       // rotação local em graus relativa à pose de repouso
        }
      }
    }
  }

sprite_layer
  boneId?: string                  // vincula a camada a um bone no rig do sprite pai
```

#### Validação e operações de frame

Os cores em TypeScript e Go recusam rigs inválidos:

- IDs de bone duplicados
- Referências `parentId` inexistentes
- Ciclos na hierarquia de bones
- Chaves de frame em `poses` além de `frames.length - 1`
- Poses que referenciam IDs de bone desconhecidos
- `sprite_layer.boneId` apontando para rig ou bone ausente

As operações de frame (`sprite_frames`) que inserem, duplicam, movem ou excluem frames reindexam `rig.poses` junto com os cels das camadas, com inversos exatos de desfazer e refazer.

### 2. Avaliação FK ao vivo em `spriteRaster`

As camadas são pintadas na pose de repouso do sprite. Em qualquer frame `f`, `spriteRaster` avalia cada bone em ordem topológica (pais antes dos filhos):

- Transformação global de repouso: $R(b) = \text{compose}(R(\text{pai}), (b.x, b.y, b.\text{rotation}))$.
- Transformação global posada: $P(b) = \text{compose}(P(\text{pai}), (b.x + p.dx, b.y + p.dy, b.\text{rotation} + p.\text{rotation}))$.
- Delta da camada: $\Delta\theta = P_\theta - R_\theta$. Quando $\Delta\theta = 0$ e $(P_x, P_y) = (R_x, R_y)$, a camada executa o laço rápido de identidade existente.

#### Amostragem inversa nearest-neighbor e determinismo TS/Go

Para transformações não identidade, `spriteRaster` calcula a caixa delimitadora justa de destino a partir dos quatro cantos transformados do cel e mapeia inversamente o centro de cada pixel de destino $(x + 0.5, y + 0.5)$ de volta às coordenadas do cel de origem:

- $sx = \lfloor R_x + (x + 0.5 - P_x)\cos\Delta\theta + (y + 0.5 - P_y)\sin\Delta\theta + 10^{-9} \rfloor$
- $sy = \lfloor R_y - (x + 0.5 - P_x)\sin\Delta\theta + (y + 0.5 - P_y)\cos\Delta\theta + 10^{-9} \rfloor$

Múltiplos exatos de 90° usam valores inteiros exatos para `(cos, sin)`. Outros ângulos arredondam `cos` e `sin` para 9 casas decimais (`1e-9`) e evitam contração FMA em Go, para que V8 e Go produzam rasters idênticos byte a byte.

#### Superfícies de renderização e exportação

Como `spriteFrameDoc` remapeia `rig.poses[frame]` para `"0"`, todas as superfícies de renderização e exportação renderizam os frames posados de forma idêntica: `render_screenshot`, `export_image`, `export_code`, `export_sprite` (folha PNG, GIF/WebP animado, ZIP por frame), canvas DOM e canvas WASM. Durante o preview de pintura, `frameComposer` aplica a mesma transformação às camadas não editadas.

### 3. Bake das poses para cels editáveis (`bakeRigOps`)

O bake transforma o cel de cada camada vinculada nos frames pedidos com exatamente o mesmo amostrador nearest-neighbor inverso. Ele preserva índices de paleta no modo indexado e RGBA bruto no modo rgba, e emite ops padrão `paint` + `update`:

- Cels com link apontando para um frame de origem modificado são desvinculados antes, para que frames fora do bake não mudem de forma inesperada.
- Fazer bake de todos os frames com `keepRig: false` (padrão) limpa `boneId` das camadas e remove `rig` do sprite.
- Fazer bake de um subconjunto de frames, ou passar `keepRig: true`, limpa apenas as entradas dos frames incluídos no bake em `rig.poses`.

Para todo frame `f`, `spriteRaster(bakedDoc, id, f)` é idêntico byte a byte a `spriteRaster(doc, id, f)`. Todo o bake roda como uma única transação desfazível.

### 4. Ferramentas MCP e exportação JSON da folha

Quatro ferramentas MCP cobrem o fluxo de rigging:

| Ferramenta | Finalidade |
| --- | --- |
| `set_rig` | Cria, atualiza ou remove `rig.bones` e `bindings` de camadas, devolvendo posições e pontas globais em repouso. |
| `pose_rig` | Define ou limpa deltas de pose em um ou vários frames em uma única chamada, com a opção `linkCelsFrom` para vincular cels vazios das camadas ligadas a bones a partir de um frame base. |
| `get_rig` | Inspeciona em modo somente leitura bones, bindings, poses e posições FK globais (juntas e pontas) na pose de repouso e em um frame opcional. |
| `bake_rig` | Grava frames posados em cels editáveis. |

#### Exportação JSON da folha

Ao exportar um sprite com rig como `sheet` no formato `json: "paprika"`, o JSON inclui um objeto `rig` (`bones`, `bindings` e `poses` dos frames exportados) em coordenadas da grade. Sprites sem rig omitem `rig`, para que o JSON existente continue idêntico byte a byte.

## Consequências

- O modelo não cria novos tipos de nó nem altera o protocolo de sync. Tanto `rig` quanto `boneId` trafegam pelas ops existentes `update` e `sprite_frames`, e o bake emite ops padrão `paint` + `update`.
- A UI no modo de edição de pixel (overlay de criação e seleção de bones, alças de rotação e trilha de pose na timeline) fica para uma etapa seguinte com board design-first desenhado no Paprika via MCP antes da implementação.
- Extensões pós-MVP (alvos de IK de 2 bones, filtro de rotação RotSprite, pesos ou regiões por pixel e interpolação contínua de keyframes) podem estender `sprite.rig` sem quebrar este modelo.
