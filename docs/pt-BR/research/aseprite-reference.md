[🇺🇸 English](../../en-US/research/aseprite-reference.md) | 🇧🇷 Português

# Aseprite como referência de pixel art

Decidido pelo mantenedor em 2026-12-02: o [Aseprite](https://www.aseprite.org/) é a fonte de inspiração para
pixel art no Paprika. A [spike de pixel art](pixel-art-2d.md) e as linhas da
[seção AB do backlog](../backlog.md#ab-pixel-art-e-animação-de-sprites-2026-11-28) (PAP-A-109..116) foram
escritas pensando em "um editor de pixel art dedicado"; esta página dá nome a ele, cruza seus recursos com essas
linhas e lista o que a comparação acrescenta. Conferido na documentação pública do Aseprite
([aseprite/docs](https://github.com/aseprite/docs)) e na especificação do formato em 2026-12-02. Nada aqui está
implementado.

## Como usamos

O Aseprite é referência de **fluxo, vocabulário e interoperabilidade**, não algo a copiar.

- **O que pegamos.** Quais trabalhos um artista de sprites faz e em que ordem, os conceitos que esse trabalho
  pede (paleta indexada, camadas × frames, cels, cels vinculados, tags, onion skin, sprite sheet + JSON) e o
  formato `.ase`/`.aseprite` e o layout do JSON da sheet, lidos e escritos pela documentação pública, para o
  trabalho ir e voltar.
- **O que não pegamos.** Código, layout da interface, ícones, cursores, mapa de teclas, nomes de menu, marca ou
  visual. O Aseprite tem código-fonte disponível sob uma [EULA](https://github.com/aseprite/aseprite/blob/main/EULA.txt)
  que limita o código a uso pessoal ou a contribuições para o próprio projeto, então nenhum código do Aseprite é
  lido para implementar. O Paprika mantém nomes próprios (`sprite`, `sprite_layer`, `paint`, …), teclas próprias
  (decididas na prancha design-first) e os componentes do guia da marca.
- **Onde o Paprika quer ser diferente.** Os pixels ficam num documento de design ao lado da UI, dos tokens e dos
  diagramas do mesmo projeto, sincronizam com o time, e agentes desenham e leem pelo MCP sem visão (o formato
  `rows` + `legend` da spike).

## Mapa de recursos

Status: ✅ já está no plano AB, ➕ lacuna que a comparação acrescenta (ver a próxima seção), ⏸ pós-MVP de
propósito.

| Recurso do Aseprite | O que é | Plano no Paprika | Status |
|---|---|---|---|
| [Modos de cor](https://github.com/aseprite/docs/blob/main/color-mode.md) | RGB, Indexado (até 256 entradas, um índice transparente, 0 por padrão) e Tons de cinza | `colorMode: "indexed" \| "rgba"`, `transparentIndex` (PAP-A-110). Tons de cinza não têm modo próprio | ➕ decidir tons de cinza |
| Paleta | Editar, reordenar, carregar presets, trocar cores | `palette` com refs a tokens, `set_palette` com `remap` (PAP-A-110, A-113, A-114); rampas de tokens depois (A-116) | ✅ |
| [Camadas](https://github.com/aseprite/docs/blob/main/layers.md) | Visibilidade, trava, opacidade, grupos, modos de mesclagem | Filhos `sprite_layer` reaproveitam `hidden`/`locked`/`opacity` (A-110); grupos e mesclagem pós-MVP (A-116) | ✅ / ⏸ |
| [Camada de referência](https://github.com/aseprite/docs/blob/main/reference-layer.md) | Uma imagem para decalcar que nunca é exportada | Não planejado | ➕ |
| Cels, [cels vinculados](https://github.com/aseprite/docs/blob/main/linked-cels.md) | Uma imagem por camada × frame; vinculados compartilham pixels entre frames | Cels esparsos com `{ link: n }` (A-110) | ✅ |
| Frames | Duração por frame em ms | `frames: [{ duration }]` (A-110), `edit_frames` (A-113) | ✅ |
| [Tags](https://github.com/aseprite/docs/blob/main/tags.md) | Intervalos de frames com nome, direção e repetição | `tags` com `forward`/`reverse`/`pingpong` e `repeat` (A-110). O formato também tem **ping-pong reverso** | ➕ acrescentar direção |
| [Onion skin](https://github.com/aseprite/docs/blob/main/onion-skinning.md) | Frames anterior/seguinte esmaecidos ou tingidos | Estado de visão na linha do tempo (A-114), `render_screenshot` com `onion` (A-113) | ✅ |
| Ferramentas | Lápis, borracha, balde, conta-gotas, linha, retângulo, elipse, seleção, mover | A-114 (conjunto do MVP), laço e seleção livre no A-116 | ✅ / ⏸ |
| Traço pixel-perfect | O lápis tira o pixel de canto extra das diagonais para a linha ficar com um pixel | Não planejado | ➕ |
| [Tintas (inks)](https://github.com/aseprite/docs/blob/main/ink.md) | Simples, composição alfa, copiar alfa+cor, travar alfa, [sombreamento](https://github.com/aseprite/docs/blob/main/shading.md) | Mesclagem normal no MVP; pincel de sombreamento no A-116. Travar alfa não planejado | ➕ travar alfa |
| [Simetria](https://github.com/aseprite/docs/blob/main/symmetry.md) | Espelha o traço num eixo horizontal e/ou vertical | A-116 | ⏸ |
| [Modo ladrilhado](https://github.com/aseprite/docs/blob/main/tiled-mode.md) | Repete o canvas em volta dele mesmo para desenhar tiles sem emenda pelas bordas | Não planejado (deslocar com volta está no A-116) | ➕ |
| [Tilemaps e tilesets](https://github.com/aseprite/docs/blob/main/tilemap.md) | Camadas de tilemap cujas células apontam para tiles; modos manual, automático e pilha | A-116 | ⏸ |
| [Slices](https://github.com/aseprite/docs/blob/main/slices.md) | Regiões com nome, 9-slice e pivô, exportadas no JSON da sheet | A-116 | ⏸ |
| [Export de sprite sheet](https://github.com/aseprite/docs/blob/main/sprite-sheet.md) | Linhas, colunas, empacotada; por camada ou tag; dados em JSON | `export_sprite` (A-112, A-113) | ✅ |
| [Opções de export na CLI](https://github.com/aseprite/docs/blob/main/cli.md) | `--format json-hash\|json-array`, `--trim`, `--border-padding`, `--shape-padding`, `--inner-padding`, `--extrude`, `--split-layers`, `--split-tags`, `--scale`, modo batch | Padding e escala estão no A-112; o JSON é "o nosso, mais uma opção com o layout comum" | ➕ nomear as opções |
| Import de sprite sheet | Fatiar um PNG por tamanho de célula, deslocamento e espaçamento | A-115 (só tamanho de célula) | ➕ deslocamento e espaçamento |
| [Formato de arquivo](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md) | Chunks de camadas, cels, paleta, tags, slices, tilesets, user data | Import no A-115; export para ida e volta no A-116 | ✅ / ⏸ |
| [Scripts](https://github.com/aseprite/docs/blob/main/scripting.md) | API em Lua | A resposta do Paprika é a superfície MCP (A-113) | ✅ |

## O que a comparação acrescenta

São propostas para as linhas AB. Ainda não estão no `backlog.md` porque o PAP-A-109 está sendo alterado lá em
outro PR (#360); entram quando ele for mergeado, com o ok do mantenedor.

1. **PAP-A-110 (ADR).** Acrescentar `pingpong_reverse` às direções de tag, para arquivos `.ase` irem e voltarem
   sem perda. Decidir tons de cinza: importar como `rgba` com valores de cinza (recomendado, sem modo novo) ou
   criar um terceiro modo. Acrescentar uma flag `reference` em `sprite_layer`: aparece na edição e fica fora do
   `spriteRaster` de export e das sheets.
2. **PAP-A-112 / A-113 (export).** Dar às opções da sheet os nomes do conjunto já conhecido: `layout`
   (linhas/colunas/empacotada), `trim`, `borderPadding`, `shapePadding`, `innerPadding`, `extrude`, `scale`,
   `splitLayers`, `splitTags`, `tag`. A opção de "layout comum" do `export_sprite` é o JSON de sheet do Aseprite
   (`frames` como hash ou array, `meta.frameTags`, `meta.layers`, `meta.slices`), que importadores de engines de
   jogo já leem; o JSON próprio do Paprika continua sendo o padrão.
3. **PAP-A-114 (modo pixel).** Traço pixel-perfect como opção do lápis (ligado por padrão em 1 px) e travar alfa
   como opção de ferramenta (pinta só onde a camada já tem pixel). Os dois são pequenos e mudam o quanto o
   resultado fica limpo.
4. **PAP-A-115 (import).** Fatiar sheet com deslocamento e espaçamento, não só tamanho de célula.
5. **PAP-A-116 (depois).** Prévia em modo ladrilhado (desenhar pelas bordas de um tile sem emenda), junto de
   deslocar com volta e tilemaps.

## Agentes: o Aseprite pelo MCP

Servidores MCP da comunidade já controlam o Aseprite a partir de um agente pela API em Lua. O maior conferido,
[diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp), diz no README que tem 123 ferramentas em 18
categorias, entre elas rampas de sombreamento com variação de matiz, dithering ordenado, contornos, presets de
paleta retrô com quantização, renders com onion skin, diff entre frames e checagens de limites e lint para
animação. Não foi executado aqui; é o que o README afirma.

Lições para o PAP-A-113, a pesar no ADR:

- **Ferramentas de retorno valem tanto quanto as de desenho.** Um diff de frames (quais pixels mudaram entre dois
  frames) e um lint (pixels soltos, cores fora da paleta, pixels fora dos limites da tag) deixam o agente
  conferir a própria animação sem visão. Os dois cabem como opções do `get_pixels` ou num `check_sprite`
  pequeno.
- **Receitas valem mais que primitivas.** Rampas, dithering e contornos são onde agentes fazem pixel art ruim
  sozinhos; a receita de pixel nas instruções do servidor (já planejada) deve cobri-los, e o `transform_pixels`
  (A-116) deve manter `outline` e recolorir por mapa.
- **A vantagem do Paprika continua a mesma.** Esses servidores precisam do app desktop aberto e o controlam de
  fora; o Paprika guarda os pixels no próprio documento, então o agente lê de volta exatamente o que escreveu, o
  time vê ao vivo e o histórico guarda cada traço.

## Fontes

- Documentação do Aseprite (fontes em Markdown): [aseprite/docs](https://github.com/aseprite/docs), páginas
  linkadas na tabela acima.
- Formato de arquivo: [ase-file-specs.md](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md)
  (chunk de tags `0x2018` com as direções forward, reverse, ping-pong e ping-pong reverse).
- Licença: [EULA do Aseprite](https://github.com/aseprite/aseprite/blob/main/EULA.txt).
- Comparação de agentes: README do [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp).
