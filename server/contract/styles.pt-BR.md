# Paprika: receitas de estilos visuais

Uma receita por visual nomeado, feita só com campos que já existem. Os valores são pontos de partida: use a paleta e a escala
tipográfica dos tokens do documento quando houver, e mantenha os seis critérios de revisão do guia principal (espaçamento,
tipografia, contraste, alinhamento, encaixe no frame, repetição). A prancha packages/e2e/fixtures/styles.paprika.json desenha um
card por receita.

Regras gerais:
- Desenhe o fundo primeiro. Vidro, neumorfismo, clay e aurora dependem do que fica atrás do card: um quadro, página ou frame com
  o preenchimento, o gradiente ou as formas desfocadas certos.
- Uma lista de sombras pinta em ordem: a primeira fica por cima. Até 8 entradas; `inner: true` desenha dentro da caixa.
- Fios decorativos num card que não é controle (traço de 1px perto da cor do fundo) disparam non-text-contrast: ponha
  lintIgnore: ["non-text-contrast"] nesse card, nunca em botões ou campos, cujas bordas precisam chegar a 3:1.
- Formas que vazam de propósito de um frame que recorta (brilhos desfocados, uma mancha atrás do vidro) levam lintIgnore: ["overflow"].
- Ponha card ou botão repetido num componente (create_component), para toda cópia manter a mesma receita.
- render_screenshot, export_code (HTML, React, Tailwind, SVG) e export_image (PNG, JPEG, WebP, AVIF, PDF) mantêm todos os efeitos
  abaixo em frames, retângulos, elipses e imagens; o PDF põe esses nós como imagem e mantém o texto vetorial. O SVG omite sombra
  interna e spread em paths e shapes de diagrama: avise quando a pessoa pedir esses.

## Flat
- Só preenchimentos sólidos: sem sombra, sem gradiente. Separe superfícies por cor, não por profundidade.
- radius 0 a 8; traço nenhum ou 1px num tom mais escuro do preenchimento.
- Hierarquia por peso e tamanho (700 nos títulos, 400 no corpo), não por efeitos.
- Card: {fill: "#ffffff", radius: 6} sobre um quadro saturado ({fill: "#2563eb"}); botão {fill: "#2563eb", radius: 4}, rótulo branco.
- Cuidado: texto branco sobre matizes médios (laranja, verde, ciano) costuma falhar em 4.5:1; o lint_design avisa.

## Minimalismo
- Paleta neutra com um acento; espaço generoso: padding 24 a 48, gap 16 a 32.
- Card: {fill: "#ffffff", radius: 12, stroke: {color: "#e5e7eb", width: 1}, lintIgnore: ["non-text-contrast"]} sobre {fill: "#fafafa"}.
- Tipo: 400 e 600, lineHeight 1.4 a 1.6, corpo em #52525b ou mais escuro (cinzas mais claros falham no AA).

## Modo escuro
- Ponha as cores em tokens e escreva os valores escuros com set_tokens {mode: "dark"}; use mode: "dark" no frame, para a mesma
  tela ficar clara e escura lado a lado.
- Fundo quase preto, não #000 (#0f1115); superfícies clareiam conforme sobem (#171a21, #1b1f27, #232833).
- Texto #e6e8ee, secundário #a1a7b3; dessature os acentos (#8ab4f8 em vez de #2563eb) e use texto escuro sobre acento claro.
- Sombra quase não aparece no escuro: marque a borda com stroke {color: "rgba(255,255,255,0.08)", width: 1}.

## Neubrutalismo
- Preenchimentos chapados e vivos (#ffde59, #ff6b6b, #a3e635) sobre página creme (#fff4e0); texto preto.
- Traço preto grosso {color: "#000000", width: 3} e sombra dura sem desfoque: shadow {x: 6, y: 6, blur: 0, spread: 0, color: "#000000"}
  (3/3 em controles pequenos).
- radius 0 a 8; tipo pesado (700 a 900).
- Cuidado: a sombra deslocada precisa de espaço: deixe margem x/y até a borda de um pai com clip: true, senão ela é cortada.

## Glassmorphism
- Precisa de fundo colorido: um gradiente {type: "linear", angle: 135, stops: [...]} no quadro e uma ou duas formas atrás do card,
  para o desfoque aparecer.
- Card: fill "rgba(255,255,255,0.18)" (0.12 a 0.25), backdropFilter {blur: 18, saturate: 1.6} (blur 12 a 24),
  stroke {color: "rgba(255,255,255,0.4)", width: 1}, radius 16 a 24, shadow {x: 0, y: 8, blur: 32, spread: 0, color: "rgba(0,0,0,0.18)"}.
- Texto branco, 600 ou mais nos títulos; botão branco sólido com rótulo escuro lê melhor.
- Cuidado: o contraste muda com o que passa atrás do card. Confira o screenshot no ponto mais carregado e aumente a opacidade do
  preenchimento ou escureça o fundo quando o texto branco enfraquecer.

## Neumorfismo
- Card e fundo dividem um preenchimento (#e0e5ec). A profundidade vem de um par de sombras clara e escura:
  shadow [{x: -8, y: -8, blur: 16, spread: 0, color: "#ffffff"}, {x: 8, y: 8, blur: 16, spread: 0, color: "#a3b1c6"}].
- Controles pressionados ou afundados: o mesmo par com inner: true e valores menores (3/6).
- Guarde os dois pares como tokens de sombra ("neu.raised": "-8px -8px 16px #ffffff, 8px 8px 16px #a3b1c6", "neu.pressed" com inset) para cada card e botão repetir pelo nome.
- radius 16 a 24, sem traço nas superfícies.
- Cuidado: o visual quase não tem contraste por natureza. Texto do corpo precisa de #4b5563 ou mais escuro, e todo controle precisa
  de borda visível (traço de 1px a 3:1, como #4b5563) ou preenchimento de acento; o non-text-contrast do lint_design confere.

## Claymorphism
- Pastéis saturados (#a5b4fc, #f9a8d4) sobre página suave (#fde7f1); radius 24 a 40, sem traço.
- Três sombras: uma externa colorida {x: 0, y: 14, blur: 28, spread: 0, color: "rgba(79,70,229,0.35)"} (o matiz do preenchimento),
  um brilho interno {x: -6, y: -6, blur: 12, spread: 0, color: "rgba(255,255,255,0.6)", inner: true}
  e uma sombra interna {x: 6, y: 6, blur: 12, spread: 0, color: "rgba(30,27,75,0.18)", inner: true}.
- Texto escuro da mesma família de matiz (#1e1b4b sobre lilás) mantém o AA nos pastéis.

## Material
- Superfícies brancas sobre #f5f5f5, radius 12 (cards) e 20 (botões pílula), grade de 8px, uma cor primária (#6750a4).
- Elevação é um par de sombras por nível. Guarde cada nível num token de sombra e dê aos nós shadow: "$elev.1":
  set_tokens {type: "shadow", collection: "effects", tokens: {"elev.1": "0 1px 2px rgba(0,0,0,0.3), 0 1px 3px 1px rgba(0,0,0,0.15)",
  "elev.2": "0 1px 3px rgba(0,0,0,0.3), 0 4px 8px 3px rgba(0,0,0,0.15)"}}. Um modo escuro pode trocar o mesmo token.
- Texto #1d1b20, secundário #49454f.

## Aurora
- Base escura (#0b1026) num frame com clip: true e, atrás do conteúdo, 2 a 4 elipses grandes de cores saturadas:
  filter {blur: 60} a {blur: 120}, opacity 0.6 a 0.9, parte fora do frame (lintIgnore: ["overflow"]).
- Conteúdo por cima: um card escuro translúcido {fill: "rgba(11,16,38,0.55)"} ou um card de vidro, texto claro.
- Cuidado: o brilho é mais forte onde as elipses se sobrepõem; confira o contraste do texto ali no screenshot.

## Bento grid
- Um frame com layout {mode: "grid", columns: ["1fr", "1fr", "1fr", "1fr"], gap: 12 a 16, padding: 12 a 16} sobre um fundo
  quente ou neutro. Dê trilhas fixas às linhas ({rows: [92, 92]}) para blocos iguais, ou omita rows para cada linha abraçar o
  bloco mais alto.
- Cada bloco é um frame com width e height "fill", radius 16 a 24 e um preenchimento; misture tamanhos com gridColumn {span: 2}
  e gridRow {span: 2}: um destaque 2×2, alguns blocos 1×1, uma faixa 2×1. Faça os spans de cada linha somarem o número de colunas
  para as bordas externas ficarem alinhadas.
- Dentro de um bloco: layout {mode: "column", padding: 16, justify: "end"}, um título 600 a 700 e uma linha curta; imagens usam
  width/height "fill" e fit "cover".
- Use no máximo dois blocos de destaque; os demais dividem a cor neutra da superfície.
- Cuidado: sem rows, um bloco vazio com height "fill" fica com altura 0; o lint_design avisa grid-span-overflow quando um
  start + span passa das colunas ou linhas declaradas (o grid então cria trilhas "hug").

## Skeuomorfismo e interface espacial (aproximações)
- Skeuomorfismo: gradientes lineares para materiais (parada de cima mais clara), um brilho interno e uma sombra externa suave.
  Vários preenchimentos empilhados, texturas e modos de mesclagem ainda não existem (PAP-A-102, PAP-A-103).
- Interface espacial: painéis de vidro (veja Glassmorphism) com sombras maiores e mais suaves ({y: 24, blur: 64}) para sugerir
  profundidade; a rotação é só 2D (PAP-A-104).
