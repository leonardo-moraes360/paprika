[🇺🇸 English](../../en-US/adr/0016-server-text-beyond-inter.md) | 🇧🇷 Português

# ADR 0016: Texto no servidor além da Inter: fontes sob demanda, shaping em Go

| Campo | Valor |
| --- | --- |
| Status | Aceito (decisão do mantenedor, 2026-12-03) |
| Data | 2026-12-03 |
| Backlog | PAP-A-122 |
| Código atual | `server/internal/core/textmetrics.go`, `server/internal/core/displaylist.go` (`TextGlyphRunOf`), `server/internal/server/webfonts.go`, `server/internal/render/`, `proto/render/v1/render.proto`, `crates/render/src/text.rs`, `crates/render/src/server.rs` |

## Contexto

Desde que a imagem Docker deixou de incluir o Chromium (ADR 0012, PAP-A-089), o `paprika-render` desenha todo screenshot e toda exportação raster. Hoje ele só consegue desenhar a Inter:

- `TextGlyphRunOf` não devolve nada se a face não for a Inter. O core Go quebra as linhas com as tabelas da Inter (`fontmetrics_data.go`) e envia pares `(code point, x)` por linha.
- O sidecar embute os três pesos da Inter e mapeia code points para glifos com seu próprio charmap.
- Qualquer outra família, assim como qualquer escrita fora da cobertura da Inter (CJK, árabe, devanágari, tailandês, hangul, emoji), fica fora do PNG e gera um aviso.

Ao rodar a partir do código-fonte com um Chromium local, o servidor ainda recorre ao Chromium, enquanto a imagem Docker não tem navegador.

Duas peças úteis já existem no código:

- O `webfonts.go` busca e guarda em cache o CSS e os arquivos do Google Fonts para o caminho do Chromium, pedindo arquivos WOFF2 com um user agent do Chrome.
- O core usa avanços `estimate` (`FontAvg`) para qualquer família que não seja Inter ou monoespaçada. Os dois cores (TS e Go) usam esses avanços para dimensionar caixas de texto `hug`, enquanto o canvas desenha o texto no DOM com a fonte real do navegador.

## Decisão

Em 2026-12-03, o mantenedor decidiu buscar fontes no Google Fonts sob demanda (em cache no diretório de dados, com a família Noto como fallback de escritas) e fazer a diagramação e o shaping do texto no servidor Go. O servidor envia glifos posicionados ao sidecar, que não faz shaping nem quebra de linha.

### Fontes

Um pacote novo `fonts` (`server/internal/fonts`) resolve `(família, peso, estilo)` em um arquivo de fonte nesta ordem:

1. Um arquivo em `PAPRIKA_FONT_DIRS`, uma lista de pastas cujo padrão é `<data>/fonts/local`, onde instalações offline podem colocar arquivos TTF ou OTF.
2. O cache em `<data>/fonts/cache/<sha256>`.
3. O `css2` do Google Fonts buscado com um user agent que não é de navegador, que devolve URLs de TTF puro em `fonts.gstatic.com`. A busca reaproveita a lista de hosts permitidos, a espera entre tentativas e a chave `PAPRIKA_WEB_FONTS=off` do `webfonts.go`, e sobe o limite por arquivo para 32 MB por causa das fontes CJK.

A Inter mantém seus arquivos embutidos (`server/internal/export/fonts`), então a face padrão funciona sem acesso à rede.

Quando a face pedida não tem um code point, o fallback segue uma cadeia fixa:

1. Inter.
2. A família Noto correspondente à escrita do code point: Noto Sans JP, SC, TC ou KR conforme o `lang` do texto (padrão JP para Han), além de Noto Sans Arabic, Hebrew, Devanagari, Bengali, Thai e outras escritas.
3. Noto Color Emoji.

Como o navegador recorre às fontes do sistema operacional, os glifos CJK e de emoji não batem pixel a pixel com o canvas, mas o PNG exibe os caracteres certos em uma face parecida. Quando uma face não pode ser carregada (instalação offline, família desconhecida ou arquivo grande demais), o comportamento atual permanece: o texto fica de fora e um aviso nomeia a família.

### Diagramação e shaping

O servidor Go usa `github.com/go-text/typesetting` (um port do HarfBuzz em Go puro que funciona com `CGO_ENABLED=0`) para separar o texto por escrita, direção e face (incluindo bidi), fazer o shaping de cada trecho e quebrar as linhas na largura da caixa usando os avanços reais.

`TextGlyphRunOf` ganha um caminho para faces que não são a Inter, em que cada linha vira runs de `(id da fonte, tamanho, id do glifo, x, y)`. O posicionamento da linha de base mantém a regra medida contra o Chromium (topo da linha + piso de meia entrelinha + ascendente, na grade do dispositivo), usando o ascendente e o descendente da face do run. O caminho da Inter mantém suas tabelas e seus testes golden sem alterações.

O tamanho das caixas não muda. Os dois cores continuam dimensionando texto `hug` com as tabelas compartilhadas (Inter, monoespaçada e `estimate`), de modo que o canvas, o core TS e o core Go concordam sobre cada caixa. Os avanços reais decidem apenas a posição dos glifos e as quebras de linha dentro da caixa, como o navegador faz no DOM. Levar o dimensionamento `hug` para métricas reais exige carregar a mesma fonte na medição do navegador, o que fica fora de escopo aqui e está registrado no PAP-A-133.

### Protocolo do sidecar

Um novo RPC, `LoadFont(LoadFontRequest{id, data})`, envia os bytes da fonte ao sidecar usando o SHA-256 do arquivo como `id`. O cliente Go chama esse RPC uma vez por fonte e por processo do sidecar, fora de `Render`, para que arquivos CJK grandes não trafeguem a cada quadro. O limite de mensagem gRPC dessa chamada sobe para comportar o limite de arquivo.

As linhas de texto em `Render` ganham uma forma por id de glifo que identifica cada fonte pelo `id`. Se o sidecar ainda não carregou alguma fonte referenciada, ele responde `NOT_FOUND` com os ids ausentes. O cliente Go carrega essas fontes e tenta novamente uma vez, o que também cobre reinícios do sidecar.

O sidecar mantém as fontes carregadas em um cache LRU limitado por bytes (padrão de 256 MB) e desenha os glifos por id com o vello, incluindo glifos coloridos (COLR). Formatos coloridos que o vello não consegue desenhar continuam gerando aviso.

## Consequências

- Screenshots, formatos raster de `export_image` e `fit_to_reference` mostram texto em qualquer família do Google Fonts e nas principais escritas sem precisar do Chromium.
- O primeiro uso de uma família precisa de rede. Instalações offline podem colocar arquivos de fonte em `PAPRIKA_FONT_DIRS`, e o aviso indica essa opção.
- O tamanho da imagem Docker não muda. O diretório de dados cresce conforme as fontes usadas (um arquivo CJK tem de 5 a 20 MB).
- As quebras de linha em texto de largura fixa batem com o canvas quando o servidor e o navegador usam o mesmo arquivo de fonte. Em CJK e emoji, o desenho dos glifos difere do navegador, mas os caracteres exibidos são os mesmos.
- Caixas `hug` para texto fora da Inter continuam usando métricas estimadas até o PAP-A-133 implementar medição real nos dois cores. Até lá, textos de largura fixa podem quebrar em mais ou menos linhas do que a altura da caixa comporta, transbordando ou deixando espaço sobrando como já ocorre no canvas.
- Runs de texto rico com outras famílias passam por shaping individual por run.

## Plano

1. Criar o pacote `fonts` para resolver, buscar e guardar fontes em cache, junto com o suporte a pastas locais. Os testes unitários rodam contra um servidor HTTP falso, sem acesso à rede na CI.
2. Implementar shaping no core Go em `TextGlyphRunOf` para faces que não são a Inter, atrás de uma interface de provedor de fontes para manter o core sem dependência de rede. Cobrir quebras de linha, alinhamento, bidi e a cadeia de fallback em testes com a Inter e uma fonte OFL de fixture.
3. Atualizar o sidecar e o cliente Go: adicionar `LoadFont`, a forma de texto por id de glifo e o LRU de fontes no sidecar; adicionar carregamento com nova tentativa no cliente Go; e fazer `PainterNotes` parar de avisar sobre texto que agora pode ser desenhado.
4. Criar um portão de paridade com uma fixture contendo Roboto, uma fonte serifada e uma linha CJK, renderizada pelo Chromium e pelo `paprika-render`. A meta é ≥ 0,99 no texto latino e caracteres presentes na linha CJK. Em seguida, atualizar as docs (Docker, MCP) e o backlog.

## Opções não escolhidas

### Embutir a Noto na imagem

Incluir as fontes Noto na imagem daria suporte offline às escritas, mas adicionaria dezenas de MB a uma imagem feita para ser pequena.

### Fazer shaping no sidecar (`harfrust`)

Colocar o shaping no sidecar deixaria a diagramação fora do core. O core Go não conseguiria reaproveitá-la quando o dimensionamento `hug` passar a usar métricas reais, nem no texto de `ExportSVG`/PDF, o que faria duas diagramações do mesmo texto divergirem.
