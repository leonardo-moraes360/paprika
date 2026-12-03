[🇺🇸 English](../../en-US/adr/0016-server-text-beyond-inter.md) | 🇧🇷 Português

# ADR 0016: Texto no servidor além da Inter: fontes sob demanda, shaping em Go

- **Status:** Aceito (decisão do mantenedor, 2026-12-03)
- **Data:** 2026-12-03
- **Backlog:** PAP-A-122
- **Código hoje:** `server/internal/core/textmetrics.go`, `server/internal/core/displaylist.go` (`TextGlyphRunOf`), `server/internal/server/webfonts.go`, `server/internal/render/`, `proto/render/v1/render.proto`, `crates/render/src/text.rs`, `crates/render/src/server.rs`

## Contexto

Desde que a imagem Docker deixou o Chromium (ADR 0012, PAP-A-089), o `paprika-render` desenha todo screenshot e export raster.
Ele só sabe desenhar a Inter:

- `TextGlyphRunOf` não devolve nada se a face não for a Inter.
  - O core Go quebra as linhas com as tabelas da Inter (`fontmetrics_data.go`).
  - Ele manda pares `(code point, x)` por linha.
- O sidecar embute os três pesos da Inter e mapeia code points em glifos com o próprio charmap.
- Qualquer outra família, e qualquer escrita que a Inter não cobre (CJK, árabe, devanágari, tailandês, hangul, emoji), fica fora do PNG. Um aviso diz isso.

Rodando do código-fonte com um Chromium local, ainda há a volta para o Chromium, mas a imagem não tem navegador.

Duas peças já existem:

- O `webfonts.go` busca e guarda em cache o CSS e os arquivos do Google Fonts para o caminho do Chromium. São arquivos WOFF2, com user agent do Chrome.
- O core usa avanços `estimate` (`FontAvg`) para qualquer família além da Inter ou monoespaçada.
  - Os dois cores (TS e Go) usam esses avanços para dimensionar caixas de texto `hug`.
  - O canvas desenha o texto no DOM, com a fonte real do navegador.

## Decisão

O mantenedor escolheu, em 2026-12-03:

- **As fontes vêm do Google Fonts sob demanda**, em cache no diretório de dados, com a Noto como fallback para as escritas.
- **O servidor Go diagrama e faz o shaping do texto** e manda glifos posicionados ao sidecar.

O sidecar não faz shaping nem quebra de linha.

### Fontes

- Um pacote novo `fonts` (`server/internal/fonts`) resolve `(família, peso, estilo)` num arquivo de fonte, nesta ordem:
  1. Um arquivo em `PAPRIKA_FONT_DIRS`, uma lista de pastas. O padrão é `<data>/fonts/local`, e uma instalação offline pode colocar ali arquivos TTF/OTF.
  2. O cache `<data>/fonts/cache/<sha256>`.
  3. O `css2` do Google Fonts buscado com um user agent que não é de navegador, que devolve URLs de TTF puro em `fonts.gstatic.com`.
     - Usa a mesma lista de hosts permitidos, a mesma espera entre tentativas e a mesma chave `PAPRIKA_WEB_FONTS=off` do `webfonts.go`.
     - O limite por arquivo sobe para 32 MB, por causa do CJK.
- A Inter continua com os arquivos embutidos (`server/internal/export/fonts`), então a face padrão não precisa de rede.
- O fallback para code points que faltam na face pedida segue uma cadeia fixa:
  1. Inter.
  2. A família Noto da escrita do code point: Noto Sans JP, SC, TC ou KR pelo `lang` do texto (padrão JP para Han), Noto Sans Arabic, Hebrew, Devanagari, Bengali, Thai e assim por diante.
  3. Noto Color Emoji.

  O navegador cai nas fontes do sistema operacional, então os glifos CJK e emoji não vão bater pixel a pixel com o canvas. O PNG passa a ter os caracteres certos numa face parecida, em vez de nada.
- Uma face que não carrega (offline, família desconhecida, arquivo grande demais) mantém o comportamento de hoje: o texto fica de fora e um aviso nomeia a família.

### Diagramação e shaping

- O `github.com/go-text/typesetting` (Go puro, um port do HarfBuzz; funciona com `CGO_ENABLED=0`) faz três coisas:
  - separa o texto por escrita, direção e face (bidi incluído);
  - faz o shaping de cada trecho;
  - quebra as linhas na largura da caixa com os avanços reais.
- `TextGlyphRunOf` ganha um caminho para faces que não são a Inter:
  - Cada linha vira runs de `(id da fonte, tamanho, id do glifo, x, y)`.
  - A regra da linha de base continua a medida contra o Chromium (topo da linha + piso de meia entrelinha + ascendente, na grade do dispositivo), com o ascendente e o descendente da face do run.
- **O tamanho das caixas não muda.** Os dois cores continuam dimensionando texto `hug` com as tabelas compartilhadas (Inter, monoespaçada, `estimate`), então o canvas, o core TS e o core Go concordam em toda caixa. Os avanços reais só decidem a posição dos glifos e as quebras de linha dentro da caixa, que é o que o navegador faz no DOM.
  - Levar o dimensionamento `hug` a métricas reais exige a mesma fonte na medida do navegador.
  - Isso fica fora do escopo; é o PAP-A-133.
- O caminho da Inter mantém as tabelas e os testes golden sem mudança.

### Protocolo do sidecar

- Um RPC novo, `LoadFont(LoadFontRequest{id, data})`:
  - O `id` é o SHA-256 do arquivo.
  - Ele é chamado uma vez por fonte por processo do sidecar.
  - Ele fica fora do `Render`, para um arquivo CJK grande não viajar a cada quadro. O limite de mensagem gRPC desta chamada sobe para caber o limite de arquivo.
- As linhas de texto do `Render` ganham uma forma com id de glifo que nomeia a fonte pelo `id`.
  - O sidecar responde `NOT_FOUND` com os ids que faltam quando não carregou alguma.
  - O cliente Go carrega as fontes e tenta de novo uma vez, o que também cobre um reinício do sidecar.
- O sidecar guarda as fontes num LRU limitado em bytes (padrão 256 MB).
- Ele desenha glifos por id com o vello, glifos coloridos (COLR) incluídos. Um formato colorido que o vello não desenha continua como aviso.

## Consequências

- Screenshots, formatos raster do `export_image` e `fit_to_reference` mostram texto em qualquer família do Google Fonts e nas principais escritas sem Chromium.
- O primeiro uso de uma família precisa de rede. Uma instalação offline coloca arquivos em `PAPRIKA_FONT_DIRS`, e o aviso diz isso.
- O tamanho da imagem não muda. O diretório de dados cresce com as fontes usadas (um arquivo CJK tem de 5 a 20 MB).
- A quebra de linha de texto de largura fixa bate com o canvas quando o servidor e o navegador usam o mesmo arquivo. CJK e emoji diferem no desenho do glifo, não em quais caracteres aparecem.
- Caixas `hug` de texto fora da Inter continuam com a estimativa. Um item de backlog seguinte, o PAP-A-133, cobre a medida real nos dois cores.
  - Até lá, um texto de largura fixa pode quebrar em mais ou menos linhas do que a altura da caixa comporta.
  - Ele então transborda ou sobra espaço, como já acontece no canvas.
- Texto rico com runs em outras famílias faz o shaping por run.

## Plano

1. **Pacote de fontes:** resolver, buscar e guardar em cache, mais as pastas locais. Os testes unitários rodam contra um servidor HTTP falso; nada toca a rede na CI.
2. **Shaping no core Go:** `TextGlyphRunOf` para faces que não são a Inter, atrás de uma interface de provedor de fontes, para o core continuar sem rede. Testes com a Inter e uma fonte OFL de fixture cobrem quebras de linha, alinhamento, bidi e a cadeia de fallback.
3. **Sidecar:**
   - `LoadFont`, a forma de texto com id de glifo e o LRU de fontes.
   - No cliente Go: carregar e tentar de novo.
   - `PainterNotes` para de avisar sobre texto que agora consegue desenhar.
4. **Portão de paridade:** uma fixture com Roboto, uma serifada e uma linha CJK, desenhada pelo Chromium e pelo `paprika-render`. A meta é ≥ 0,99 no texto latino e caracteres presentes na linha CJK. Depois as docs (Docker, MCP) e o backlog.

## Opções não escolhidas

- **Noto embutida na imagem:** escritas offline, mas dezenas de MB a mais numa imagem feita para ser pequena.
- **Shaping no sidecar (`harfrust`):** o shaping ficaria fora do core. O core Go não poderia reaproveitá-lo na mudança futura do dimensionamento `hug` para métricas reais, nem no texto do `ExportSVG`/PDF, então duas diagramações do mesmo texto iriam se afastar.
