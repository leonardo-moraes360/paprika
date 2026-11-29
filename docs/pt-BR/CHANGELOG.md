[🇺🇸 English](../../CHANGELOG.md) | 🇧🇷 Português

# Changelog

Toda mudança visível para quem usa entra em **Unreleased** (não lançado). Um lançamento transforma essa seção em `## <versão> - <data>` ([lançamentos](lancamento.md)). As versões seguem o [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## Unreleased

- O `/mcp` pode exigir um token: com `PAPRIKA_MCP_TOKEN` definido, um request sem `Authorization: Bearer <token>` recebe 401. Fica desligado por padrão, e o log da subida avisa quando o servidor escuta além do localhost ou roda com `--team` sem ele. O `compose.yaml` repassa a variável.
- O servidor MCP agora fala o protocolo 2026-07-28 junto com as versões anteriores, no HTTP e no stdio. Um cliente 2026-07-28 funciona sem `initialize` e sem sessão: `server/discover`, `tools/list` e `tools/call` levam a versão e o cliente no `_meta`, e os headers são conferidos com o corpo. Os clientes anteriores seguem com o `initialize` como antes. Nas duas eras, uma ferramenta inexistente agora é erro de protocolo (`-32602`) em vez de um resultado com `isError`, e uma versão não suportada responde `-32022` com a lista das suportadas. Um lote com header de versão é recusado (lotes saíram da spec na 2025-06-18), a `2024-10-07` saiu da lista (nunca foi versão da spec) e o servidor não anuncia mais `tools.listChanged`, que nunca enviava.
- O servidor não guarda mais na memória todo workspace que já leu. Ele mantém o ativo e os dois lidos por último, e um que fica parado por cinco minutos volta para o banco. Antes, a memória crescia a cada workspace que uma aba ou um agente abria, até o container estourar (seis workspaces de 15 mil nós: 445 MiB de heap antes, 315 MiB agora, sem crescer mais). Num container, o servidor também dá ao heap do Go um limite suave de 60% do limite de memória (o `GOMEMLIMIT` muda isso) e avisa no log quando passa de 80% dele. O `compose.yaml` agora dá 2 GiB.
- O inspector do frame tem um seletor de **Contorno** (Retângulo, Elipse, Path) em "Preenchimento e traço". Elipse esconde o raio, que fica guardado. Path mostra uma prévia do contorno, quantos segmentos ele tem e a regra de preenchimento. Também tem **Trocar por path selecionado…**: clique num path no canvas para copiar o contorno dele para o frame, ajustado ao frame e num passo só do desfazer; o path fica onde estava, e Esc cancela. Num contorno path o gradiente cônico não pode ser escolhido. Trocar de contorno guarda o contorno do path, então voltar para Path o restaura, e o `contourPath` agora pode ficar guardado enquanto o `contour` é `rect` ou `ellipse`. O menu das camadas tem **Converter em frame** para retângulo, oval ou path (desabilitado numa cópia dentro de instância).
- Qualquer elipse e qualquer path agora podem virar um frame que guarda conteúdo: `convert_to_frame` dá a um oval `contour: "ellipse"` e a um path `contour: "path"`, mantendo a rotação, o lugar num fluxo de layout auto e o visual, e o desfazer restaura a forma exatamente. Um agente também pode passar `children` a um `rect`, uma `ellipse` ou um `path` no `create_nodes`: ele é criado como frame com esse contorno e o resultado avisa. O contorno de path agora guarda as pontas e junções do traço do path (`strokeCap`, `strokeJoin`, round por padrão).
- Um frame pode ter qualquer contorno: `contour: "path"` com `contourPath {d, viewBox}` pinta, contorna e recorta o frame como esse path, esticado sobre a caixa dele, no canvas, no screenshot e em todos os exports. O contorno acompanha a escala do frame e o traço mantém a largura. Sombra e gradiente conic ainda não são suportados nele.
- O aninhamento tem limite de 64 níveis para todo contêiner (frame, grupo, página), no canvas e no servidor: uma escrita que põe um nó mais fundo é recusada com uma mensagem que diz qual nó e como resolver. Um documento que já passa disso continua abrindo e aceita escritas que não o deixam mais fundo.
- Um frame pode ser oval: `contour: "ellipse"` pinta, contorna e recorta o frame como a elipse inscrita na caixa dele, no canvas, no screenshot e em todos os exports, então texto e outro conteúdo podem ficar dentro de uma elipse que não é círculo.
- Editar o master de um componente não manda mais o documento inteiro para cada aba aberta: as cópias das instâncias mantêm o lugar, então as abas recebem só as cópias que mudaram (384 KB em vez de 5,9 MB num documento com 1.000 instâncias), e a escrita no servidor fica cerca de 20% mais rápida.

## 0.1.0 - 2026-11-29

A primeira versão. O que ela traz:

- **Um canvas no navegador** (`http://localhost:4777`): workspaces num overview com pastas e capas, páginas, frames com auto layout, formas, texto, imagens, paths com edição de bézier, componentes e instâncias, tokens de design com modos de tema e um histórico de desfazer compartilhado com os agentes.
- **Um servidor MCP embutido** (HTTP em `/mcp` e stdio): 71 ferramentas para ler, desenhar, conferir e exportar um design, todas com anotações MCP. Os agentes e a pessoa se veem ao vivo no canvas, e a pessoa pode apontar no canvas para pedir uma mudança a um agente.
- **Verificações e exports:** `lint_design` (contraste, transbordo, tokens, texto pequeno e mais), `render_screenshot`, export em PNG, JPEG, WebP, AVIF, PDF e SVG, e export de código em HTML, React, Tailwind, CSS Modules, Angular e Svelte.
- **Dados locais:** um binário Go com SQLite; arquivos `.paprika.json` entram e saem com `paprika import` e `paprika export`.
- **Renderizadores:** o DOM por padrão e um renderizador opcional em Rust/WASM (WebGPU, com fallback para CPU), conferido pixel a pixel contra o DOM.
- **Modo time** (`paprika serve --team`): sincronização ponto a ponto entre as máquinas de um time.
- **Imagens Docker:** `runtime` (com Chrome para screenshots) e `slim`.
- **Interface em inglês e português do Brasil.**
