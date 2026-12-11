[🇺🇸 English](../../en-US/research/aseprite-reference.md) | 🇧🇷 Português

# Aseprite como referência de pixel art

Em 2026-12-02, o mantenedor definiu o [Aseprite](https://www.aseprite.org/) como referência para pixel art no Paprika. Antes disso, a [spike de pixel art](pixel-art-2d.md) e a [seção AB do backlog](../backlog.md#ab-pixel-art-e-animação-de-sprites-2026-11-28) (PAP-A-109..116) se referiam apenas a "um editor de pixel art dedicado".

Todas as comparações abaixo foram conferidas em 2026-12-02 na documentação pública do Aseprite ([aseprite/docs](https://github.com/aseprite/docs)) e na especificação do formato de arquivo. Nada aqui está implementado ainda.

## Como usamos

O Paprika usa o Aseprite como referência de fluxo de trabalho, vocabulário e interoperabilidade de arquivos.

### O que adotamos

- As tarefas que um artista de sprites executa e a ordem em que trabalha.
- Os conceitos principais: paleta indexada, camadas × frames, cels, cels vinculados, tags, onion skin e sprite sheet + JSON.
- O formato de arquivo `.ase`/`.aseprite` e o layout JSON da sprite sheet, lidos e escritos estritamente a partir da documentação pública para permitir troca nos dois sentidos.

### O que deixamos de fora

Código, layout de interface, ícones, cursores, atalhos de teclado, nomes de menu, marca e visual ficam de fora. O Aseprite tem código-fonte disponível sob uma [EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt) que restringe o uso do código a fins pessoais ou a contribuições ao próprio Aseprite, então ninguém lê o código-fonte do Aseprite para implementar recursos no Paprika.

O Paprika mantém nomes próprios (`sprite`, `sprite_layer`, `paint` e similares), atalhos próprios (definidos na prancha design-first) e os componentes do guia da marca.

### Onde o Paprika se diferencia

No Paprika, os pixels ficam no mesmo documento de design que a UI, os tokens e os diagramas do projeto, e as edições sincronizam com o time. Agentes também desenham e leem sprites pelo MCP sem depender de visão, usando o formato `rows` + `legend` descrito na spike.

## Mapa de recursos

Significado dos status: "Na AB" já consta na seção AB do backlog, "Lacuna" indica adições propostas na próxima seção e "Pós-MVP" marca recursos adiados de propósito.

| Recurso do Aseprite | O que é | Plano no Paprika | Status |
|---|---|---|---|
| [Modos de cor](https://github.com/aseprite/docs/blob/main/color-mode.md) | RGB, Indexado (até 256 entradas, um índice transparente, 0 por padrão) e Tons de cinza | `colorMode: "indexed" \| "rgba"`, `transparentIndex` (PAP-A-110). Tons de cinza não têm modo próprio | Lacuna: decidir tons de cinza |
| Paleta | Editar, reordenar, carregar presets, trocar cores | `palette` com refs a tokens, `set_palette` com `remap` (PAP-A-110, A-113, A-114); rampas de tokens depois (A-116) | Na AB |
| [Camadas](https://github.com/aseprite/docs/blob/main/layers.md) | Visibilidade, trava, opacidade, grupos, modos de mesclagem | Filhos `sprite_layer` reaproveitam `hidden`/`locked`/`opacity` (A-110); grupos e mesclagem pós-MVP (A-116) | Na AB / Pós-MVP |
| [Camada de referência](https://github.com/aseprite/docs/blob/main/reference-layer.md) | Imagem para decalcar que nunca é exportada | Não planejado | Lacuna |
| Cels, [cels vinculados](https://github.com/aseprite/docs/blob/main/linked-cels.md) | Uma imagem por camada × frame; cels vinculados compartilham pixels entre frames | Cels esparsos com `{ link: n }` (A-110) | Na AB |
| Frames | Duração por frame em ms | `frames: [{ duration }]` (A-110), `edit_frames` (A-113) | Na AB |
| [Tags](https://github.com/aseprite/docs/blob/main/tags.md) | Intervalos de frames com nome, direção e repetição | `tags` com `forward`/`reverse`/`pingpong` e `repeat` (A-110). O formato também tem ping-pong reverso | Lacuna: acrescentar direção |
| [Onion skin](https://github.com/aseprite/docs/blob/main/onion-skinning.md) | Frames anterior e seguinte esmaecidos ou tingidos | Estado de visão na linha do tempo (A-114), `render_screenshot` com `onion` (A-113) | Na AB |
| Ferramentas | Lápis, borracha, balde, conta-gotas, linha, retângulo, elipse, seleção, mover | A-114 (conjunto do MVP); laço e seleção livre no A-116 | Na AB / Pós-MVP |
| Traço pixel-perfect | O lápis remove o pixel de canto extra das diagonais para manter a linha com um pixel | Não planejado | Lacuna |
| [Tintas (inks)](https://github.com/aseprite/docs/blob/main/ink.md) | Simples, composição alfa, copiar alfa+cor, travar alfa, [sombreamento](https://github.com/aseprite/docs/blob/main/shading.md) | Mesclagem normal no MVP; pincel de sombreamento no A-116. Travar alfa não está planejado | Lacuna: travar alfa |
| [Simetria](https://github.com/aseprite/docs/blob/main/symmetry.md) | Espelha o traço num eixo horizontal e/ou vertical | A-116 | Pós-MVP |
| [Modo ladrilhado](https://github.com/aseprite/docs/blob/main/tiled-mode.md) | Repete o canvas em volta dele mesmo para desenhar tiles sem emenda pelas bordas | Não planejado (deslocar com volta está no A-116) | Lacuna |
| [Tilemaps e tilesets](https://github.com/aseprite/docs/blob/main/tilemap.md) | Camadas de tilemap cujas células apontam para tiles; modos manual, automático e pilha | A-116 | Pós-MVP |
| [Slices](https://github.com/aseprite/docs/blob/main/slices.md) | Regiões com nome, 9-slice e pivô, exportadas no JSON da sheet | A-116 | Pós-MVP |
| [Export de sprite sheet](https://github.com/aseprite/docs/blob/main/sprite-sheet.md) | Linhas, colunas, empacotada; por camada ou tag; dados em JSON | `export_sprite` (A-112, A-113) | Na AB |
| [Opções de export na CLI](https://github.com/aseprite/docs/blob/main/cli.md) | `--format json-hash\|json-array`, `--trim`, `--border-padding`, `--shape-padding`, `--inner-padding`, `--extrude`, `--split-layers`, `--split-tags`, `--scale`, modo batch | Padding e escala estão no A-112; o JSON é "o nosso, mais uma opção com o layout comum" | Lacuna: nomear opções |
| Import de sprite sheet | Fatiar um PNG por tamanho de célula, deslocamento e espaçamento | A-115 (só tamanho de célula) | Lacuna: deslocamento e espaçamento |
| [Formato de arquivo](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) | Chunks de camadas, cels, paleta, tags, slices, tilesets, user data | Import no A-115; export para ida e volta no A-116 | Na AB / Pós-MVP |
| [Scripts](https://github.com/aseprite/docs/blob/main/scripting.md) | API em Lua | Coberto pela superfície MCP do Paprika (A-113) | Na AB |

## O que a comparação acrescenta

Estas propostas se aplicam às linhas da seção AB. Elas ainda não entraram em `backlog.md` porque o PR #360 está alterando o PAP-A-109 nesse arquivo; serão incluídas depois que o PR for mergeado, com aprovação do mantenedor.

### PAP-A-110 (ADR)

- Acrescentar `pingpong_reverse` às direções de tag para que arquivos `.ase` façam ida e volta sem perda.
- Decidir como lidar com tons de cinza: importar como `rgba` com valores de cinza (recomendado, pois evita criar um terceiro modo) ou adicionar um modo dedicado.
- Adicionar uma flag `reference` em `sprite_layer` para que camadas de decalque apareçam na edição e fiquem de fora do `spriteRaster` no export e nas sprite sheets.

### PAP-A-112 / A-113 (export)

Dar às opções da sprite sheet os nomes do conjunto amplamente conhecido: `layout` (linhas/colunas/empacotada), `trim`, `borderPadding`, `shapePadding`, `innerPadding`, `extrude`, `scale`, `splitLayers`, `splitTags` e `tag`.

Usar o JSON de sheet do Aseprite (`frames` como hash ou array, `meta.frameTags`, `meta.layers`, `meta.slices`) como a opção de "layout comum" no `export_sprite`, já que importadores de engines de jogo leem esse formato. O JSON próprio do Paprika continua como padrão.

### PAP-A-114 (modo pixel)

Adicionar traço pixel-perfect como opção do lápis (ligado por padrão em 1 px) e travar alfa como opção de ferramenta (pintando só onde a camada já tem pixel). São duas mudanças pequenas que deixam o resultado bem mais limpo.

### PAP-A-115 (import)

Permitir fatiar sprite sheets importadas com deslocamento e espaçamento, além do tamanho de célula.

### PAP-A-116 (depois)

Incluir prévia em modo ladrilhado para desenhar pelas bordas de um tile sem emenda, junto de deslocar com volta e tilemaps.

## Agentes: o Aseprite pelo MCP

Servidores MCP da comunidade já controlam o Aseprite pela API em Lua. Segundo o próprio README (não executado aqui), o maior servidor conferido é o [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp), que lista 123 ferramentas em 18 categorias. O conjunto inclui rampas de sombreamento com variação de matiz, dithering ordenado, contornos, presets de paleta retrô com quantização, renders com onion skin, diff entre frames e checagens de limites e lint para animação.

### Lições para o ADR do PAP-A-113

Ferramentas de retorno importam tanto quanto as de desenho quando o agente trabalha sem visão. Um diff de frames (mostrando quais pixels mudaram entre dois frames) e uma checagem de lint (sinalizando pixels soltos, cores fora da paleta e pixels fora dos limites da tag) permitem ao agente conferir a própria animação. Os dois recursos cabem como opções do `get_pixels` ou em uma ferramenta pequena `check_sprite`.

Receitas e operações de nível mais alto ajudam mais do que primitivas cruas em rampas, dithering e contornos, áreas em que agentes costumam gerar pixel art ruim sozinhos. A receita de pixel já planejada nas instruções do servidor deve cobrir essas técnicas, e `transform_pixels` (A-116) deve manter `outline` e recoloração por mapa.

Servidores MCP externos para o Aseprite exigem o app desktop aberto e o controlam de fora. O Paprika guarda os pixels dentro do próprio documento, então o agente lê de volta exatamente o que escreveu, o time acompanha as mudanças ao vivo e o histórico registra cada traço.

## Fontes

- Documentação do Aseprite (fontes em Markdown): [aseprite/docs](https://github.com/aseprite/docs), páginas linkadas na tabela acima.
- Formato de arquivo: [ase-file-specs.md](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) (chunk de tags `0x2018` com as direções forward, reverse, ping-pong e ping-pong reverse).
- Licença: [EULA do Aseprite](https://github.com/aseprite/aseprite/blob/main/EULA.txt).
- Comparação de agentes: README do [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp).
