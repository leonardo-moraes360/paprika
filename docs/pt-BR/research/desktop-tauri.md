[🇺🇸 English](../../en-US/research/desktop-tauri.md) | 🇧🇷 Português

# Spike: app desktop do Paprika com Tauri

Pedido do mantenedor em 2026-12-03: avaliar um app desktop do Paprika feito com [Tauri 2](https://v2.tauri.app/).
Este spike compara as formas de empacotar o servidor Go, confere cada webview do sistema contra o canvas (DOM, WASM na CPU, WASM na WebGPU), olha o MCP para agentes locais, atualizações, assinatura, tamanho e o build multiplataforma na CI, e traz um protótipo mínimo em `apps/desktop/`.
A decisão proposta está no [ADR 0017](../adr/0017-app-desktop-tauri.md) (Proposto).

Base: `main` em 78b712d, Tauri CLI 2.13.0 (lançado em 2026-11-28), WebKitGTK 2.52.6 no Ubuntu 24.04.

## Resumo

- **Funciona.** Um shell Rust de 3,6 MB inicia o binário `paprika` como sidecar, espera a linha `canvas:` no stderr e aponta a janela para `http://127.0.0.1:<porta>`. O app web, o WebSocket e o MCP por HTTP não mudam. O `.deb` de Linux tem 22,2 MiB; o AppImage tem 95,3 MiB porque leva o WebKitGTK e o GStreamer.
- **O ponto fraco é a webview, não o Tauri.** A WebView2 (Windows) é Chromium, então a WebGPU funciona. O WKWebView (macOS) só tem WebGPU a partir do macOS 26 (Tahoe). O WebKitGTK (Linux) não tem WebGPU, então o canvas cai para o renderizador WASM na CPU ou para o DOM. O fallback de renderizador que já existe cobre isso; a paridade só é testada no Chromium, então o WebKit vira um alvo novo dos testes visuais.
- **Dois bloqueios achados no protótipo, os dois corrigidos no mesmo PR** (detalhes abaixo): o WebKitGTK derrubava o app inteiro na View Transition da visão geral → canvas (agora há uma transição sem GPU onde não há GPU), e o sidecar sobrevivia a um shell morto (agora `paprika serve --exit-on-stdin-close` com encerramento limpo).
- **Recomendação:** seguir com Tauri mais o binário Go como sidecar, com os passos em [Próximos passos](#próximos-passos). Docker e o binário puro ficam como estão. O Electron fica como alternativa se a paridade no WebKit sair cara demais.

## O que o protótipo faz

`apps/desktop/` (sem `package.json`, então fica fora do workspace pnpm; o empacotamento local é `pnpm desktop:package`, e a CI só o monta num release, veja abaixo):

| Peça | O que faz |
| --- | --- |
| `scripts/prepare.mjs` | Compila `server/cmd/paprika` em cruz (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) para `src-tauri/binaries/paprika-<target-triple>`, o nome que o `externalBin` do Tauri espera. O Go gera todos os SO/arquiteturas numa máquina só porque o SQLite é Go puro (ncruces/go-sqlite3). |
| `src-tauri/tauri.conf.json` | Uma janela; `externalBin: binaries/paprika`; `apps/web/dist/client` embutido como recurso `web/`; alvos `.deb` e AppImage. A janela começa em `splash/index.html`. |
| `src-tauri/src/main.rs` | Escolhe a porta 4777 quando livre, senão `0`; roda `paprika serve --exit-on-stdin-close --db <dados do app>/paprika.db --port … --web <recursos>/web` com um pipe no stdin; lê o stderr até `[paprika] canvas: <url>`; grava `<dados do app>/mcp-url.txt`; navega a janela até lá com `?transition=simple` quando detecta renderização por software (Linux sem nó `/dev/dri/renderD*`, ou `LIBGL_ALWAYS_SOFTWARE=1`) e `?transition=auto` nos outros casos; na saída fecha o pipe, espera até 7 s e só então mata. `PAPRIKA_DESKTOP_PATH=/w/<id>` abre um workspace direto. |

Sem IPC e sem plugin do Tauri. Duas mudanças pequenas fora de `apps/desktop/` saíram dos achados: a flag de transição em `apps/web` (F1) e o encerramento limpo em `server` (F2). O shell usa `std::process::Command` em vez do `tauri-plugin-shell`, que traria capabilities e uma API JS de que o app não precisa.

### Como foi conferido (Linux, no container da nuvem)

```sh
pnpm build                                           # app web + Go
node apps/desktop/scripts/prepare.mjs                # sidecar
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
dpkg -i target/release/bundle/deb/Paprika_0.0.1_amd64.deb
DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 paprika-desktop   # no Xvfb
```

- A árvore de processos foi `paprika-desktop` → `WebKitWebProcess`, `WebKitNetworkProcess` e `paprika serve --db ~/.local/share/org.paprikaspice.desktop/paprika.db --port 4777 …`.
- MCP por HTTP: `initialize` respondeu com `serverInfo.version = 0.0.0-desktop`, e `tools/list` devolveu 79 ferramentas.
- `import_html` via `curl` criou um frame. Com `PAPRIKA_DESKTOP_PATH=/w/<id>`, o canvas mostrou o frame no renderizador DOM.
- O renderizador WASM não foi compilado nesta rodada (sem `wasm-bindgen-cli`), então WASM no WebKitGTK não foi exercitado.

## Achados

### F1. O WebKitGTK cai na transição de abertura (bloqueio no Linux)

Clicar no card de um workspace na visão geral derrubou o app inteiro (saída 139, `SIGSEGV` em `libwebkit2gtk-4.1.so.0`, chamado de um timer do JavaScriptCore na thread de UI). Abrir `/w/<id>` direto funcionou. Com `document.startViewTransition` removido por um script injetado, o mesmo clique funcionou. Então o crash está no caminho de View Transitions do WebKitGTK ([PR #288](https://github.com/leonardo-moraes360/paprika/pull/288)).

Ressalva: foi visto no Xvfb com GL por software (`llvmpipe`, sem DRI3), e `WEBKIT_DISABLE_COMPOSITING_MODE=1` não resolveu. Precisa ser reproduzido num desktop Linux com GPU antes de reportar ao WebKit. De todo modo, um crash na webview derruba o app inteiro, o que uma aba de navegador nunca faz.

**Corrigido neste PR.** A passagem da visão geral para o canvas ganhou uma flag de modo (`apps/web/src/overview/open-transition-mode.ts`):

| Flag | O que acontece |
| --- | --- |
| `view` | As View Transitions de hoje (card → canvas, padrão → canvas crescendo do card). |
| `simple` | Sem View Transitions. Um documento em mãos em até 300 ms abre na hora; um mais lento ganha o mesmo padrão da marca (uma animação de opacidade em CSS, sem snapshots) e depois a rota o substitui. Nada novo é desenhado, então o passo de design não se aplica. |
| `auto` (padrão) | `view` com aceleração gráfica, `simple` sem: WebGPU, ou um contexto WebGL que não venha marcado por `failIfMajorPerformanceCaveat` e cujo renderizador não seja um rasterizador por software conhecido (llvmpipe, SwiftShader, …). |

`?transition=auto|view|simple` define a flag, que fica guardada no armazenamento local (`paprika.open-transition`), então um shell a define uma vez só.
O WebKit mascara o renderizador WebGL (o WebKitGTK no llvmpipe diz `Apple GPU` e não marca o caveat), então a página não consegue distinguir renderização por software ali. O shell desktop consegue: no Linux ele passa `?transition=simple` quando não há nó de render DRM ou quando `LIBGL_ALWAYS_SOFTWARE=1`. Conferido no Xvfb: o mesmo clique que derrubava o app agora abre o canvas, com `auto` vindo do shell e com `?transition=simple`.

### F2. O sidecar sobrevive a um shell que caiu (bloqueio)

Depois do crash do F1, o `paprika serve` continuou rodando com o PID 1 como pai e segurando a porta 4777. A próxima abertura do app caiu numa porta aleatória, no mesmo banco. O handler de `RunEvent::Exit` só roda numa saída limpa.

**Corrigido neste PR.**

- `paprika serve --exit-on-stdin-close` encerra quando o stdin fecha. O SO fecha o pipe em qualquer morte do pai, `SIGKILL` inclusive, no Linux, macOS e Windows. O shell segura o pipe e, numa saída normal, fecha o pipe e espera até 7 s antes de matar.
- O encerramento é limpo em todo `serve`, com ou sem a flag: `SIGINT`/`SIGTERM` ou EOF no stdin param de aceitar conexões, dão até 5 s às requisições HTTP abertas (uma chamada MCP em andamento) (`http.Server.Shutdown`) e depois fecham o sidecar de time, o `paprika-render` e o SQLite (que faz o checkpoint do WAL). Um segundo sinal ainda mata na hora. O servidor registra `encerrando…` e `encerrado`.
- Uma armadilha achada no teste: quando o pai morre, o stderr do servidor também vira um pipe quebrado, e o Go mata o processo com `SIGPIPE` na primeira escrita num fd 2 quebrado, que era a linha `encerrando…`. Com a flag o servidor ignora `SIGPIPE`, então a escrita falha em silêncio e o encerramento roda. `TestServeExitsCleanlyWhenParentPipesClose` reproduz isso (falha com `signal: broken pipe` sem a correção).
- Conferido no app: `kill -9` e `kill -TERM` no shell não deixaram nenhum processo `paprika` nem `paprika.db-wal` (o WAL passou pelo checkpoint).

### F3. Screenshots precisam do `paprika-render` embutido

O protótipo embute só o `paprika`, então `render_screenshot` e os exports raster disseram `screenshot unavailable`. O servidor já procura o `paprika-render` ao lado do próprio binário (ADR 0012), então a correção é um segundo `externalBin` (`binaries/paprika-render`), compilado nativamente por alvo com `cargo build --release --features server --bin paprika-render`. O modo time precisa do `paprika-sync` do mesmo jeito.

### F4. Porta 4777 e a instalação em Docker

A instalação do próprio mantenedor roda em Docker na porta 4777. O app desktop então escolhe uma porta aleatória e um banco próprio: dois Paprikas lado a lado, com agentes configurados para `:4777` falando com o do Docker. O protótipo grava a URL real em `<dados do app>/mcp-url.txt`; o produto precisa de uma resposta visível (veja [MCP para agentes](#mcp-para-agentes)).

### F5. Tipo de instalação no aviso de versão

`detectInstall` informa `source` para o app desktop. O aviso de versão precisa de um tipo `desktop` (o shell já define `PAPRIKA_INSTALL=desktop`, o servidor ignora), para o diálogo apontar para o atualizador do app em vez de `git pull` ou `compose pull`.

## Opções de shell

| | Tauri 2 + sidecar Go (protótipo) | Electron + processo filho Go | Wails (Go) | Sem shell: `paprika serve` + navegador |
| --- | --- | --- | --- | --- |
| Motor | Webview do sistema | Chromium embutido | Webview do sistema | Navegador da pessoa |
| WebGPU | Windows sim; macOS 26+; Linux não | Sim, onde o Chromium tiver | Igual ao Tauri | Depende do navegador |
| Paridade com os testes de hoje | Alvo novo (WebKit) | Mesmo motor do Playwright | Alvo novo (WebKit) | Já testado no Chromium |
| Tamanho da instalação (Linux) | `.deb` 22 MiB, AppImage 95 MiB | ~110–150 MiB a mais (Chromium) | Parecido com o Tauri | 0 (só o binário) |
| Linguagem do shell | Rust (já está no repo: `crates/render`, `crates/sync`) | JS/TS | Go (o servidor poderia rodar no mesmo processo) | — |
| Atualizador | `tauri-plugin-updater` (assinado, `latest.json`) | `electron-updater` | Próprio | Aviso que já existe |
| Menus nativos, bandeja, deep links, associação de arquivos | Plugins | Nativo | Parcial | Não |

O Tauri também tem um runtime Chromium (CEF) em desenvolvimento. Ele fecharia as lacunas de WebGPU e paridade mantendo o mesmo shell, mas não foi avaliado aqui e não é estável.

**Por que o binário Go continua sidecar e não é linkado no shell.** É o mesmo binário do Docker e da CLI, ele já acha a raiz do app web e o `paprika-render` ao lado de si, e o `paprika mcp` (stdio) pode rodar como segundo processo no mesmo banco. Linkar Go no Rust (c-archive) exigiria cgo, uma toolchain por alvo e um segundo caminho de release para o mesmo código. O Wails poderia hospedá-lo no mesmo processo, mas traria as mesmas webviews do Tauri com um ecossistema mais novo.

## Webviews e o canvas

| SO | Webview | WebGPU | Canvas no app |
| --- | --- | --- | --- |
| Windows 10/11 | WebView2 (Chromium, evergreen) | Sim (Chromium 113+; ARM64 atrás de flag) | WASM na WebGPU, como no Chrome |
| macOS 26+ | WKWebView | Sim, ligada por padrão | WASM na WebGPU; paridade Safari/WebKit não testada |
| macOS ≤ 15 | WKWebView | Não (a flag do Safari não chega ao WKWebView) | WASM na CPU ou DOM |
| Linux | WebKitGTK 4.1 | Não (Tauri: "not supported directly … for webkitgtk") | WASM na CPU ou DOM |

Consequências:

- O menu de renderizador já cai (`gpu` → `cpu` → `dom`) quando um backend falha, então o app abre em todo lugar. O padrão no WebKit deve ser `dom` ou `cpu`, decidido pela suíte de paridade da regra 3, não à mão.
- `wasm.e2e.test.ts` e os testes visuais rodam só no Chromium. O Playwright traz um build do WebKit: um projeto `webkit` nas suítes de paridade e E2E é o jeito mais barato de tornar o WebKit um alvo testado antes de um release.
- WebKitGTK e WKWebView diferem do Chromium em fontes e métricas de texto. O texto que o core dimensiona com `hug` usa as métricas do core, mas o DOM desenha com as fontes do motor.

## MCP para agentes

- **HTTP:** o servidor fica em `127.0.0.1:4777` quando livre. O app deve mostrar a URL do MCP com um botão de copiar (o status "MCP at /mcp" já existe) e oferecer "Conectar um agente" com os trechos de `docs/pt-BR/conectar-agente.md`, montados com a porta real.
- **stdio:** o `.deb` instala o sidecar como `/usr/bin/paprika`, então `paprika mcp --db ~/.local/share/org.paprikaspice.desktop/paprika.db` funciona sem passo extra. No macOS ele fica em `Paprika.app/Contents/MacOS/paprika`, e no Windows ao lado do `Paprika.exe`. O app deve oferecer colocá-lo no `PATH` ou mostrar o caminho absoluto no trecho.
- **Segurança:** a mesma de hoje: sem token no loopback (o passo 1 do ADR 0015 cobre). Um app desktop deixa o servidor sempre ligado enquanto a janela está aberta, então vale considerar um `PAPRIKA_MCP_TOKEN` gerado por instalação e já incluído nos trechos.

## Atualizações e rollout

Como uma atualização chega às pessoas:

1. **Detectar.** A checagem de versão do servidor (opt-in, desligada por padrão) continua sendo a única fonte de "existe versão nova", então nada sai da máquina enquanto ela estiver desligada. Com `install = desktop` (F5), o diálogo diz "Atualizar" em vez de mostrar `compose pull` ou `git pull`.
2. **Baixar e conferir.** O `tauri-plugin-updater` lê um `latest.json` (versão, notas, data e, por plataforma, uma URL e uma **assinatura minisign**), baixa o pacote e confere a assinatura com a chave pública do `tauri.conf.json` antes de instalar. Essa chave é separada da assinatura de código do SO; a metade privada fica só nos secrets do workflow de release.
3. **Instalar.** Windows (NSIS/MSI) e macOS (`.app.tar.gz`) atualizam no lugar; no Linux só o AppImage se atualiza sozinho, e quem usa `.deb` atualiza pelo gerenciador de pacotes ou baixando de novo.

Rollout, do mais simples ao mais controlado:

| Nível | Como | Quando |
| --- | --- | --- |
| Canais | Dois manifestos: `stable/latest.json` (só tags estáveis) e `beta/latest.json` (pré-releases também). O shell escolhe o endpoint em tempo de execução (`updater_builder().endpoints(…)`) a partir de uma preferência "Atualizações beta". | Desde o primeiro release |
| Rollout gradual | O `latest.json` leva um percentual `rollout` (campo extra que o atualizador ignora). O shell transforma um id de instalação aleatório (criado uma vez, guardado na pasta de dados do app, nunca enviado) num balde de 0 a 99 e só oferece a atualização quando o balde está abaixo do percentual. Subir o percentual é um commit no manifesto, sem rebuild. | Quando houver usuários além do mantenedor |
| Pausar | `rollout` em 0, ou o manifesto de volta para a versão anterior. | Release ruim descoberto |
| Voltar atrás | Lançar uma versão de patch maior com a correção ou o revert. Downgrade fica desligado (o atualizador só anda para frente), então um banco migrado pela versão ruim nunca é aberto por um binário mais velho (as migrações do ADR 0014 só sobem). | Sempre |

Os manifestos são arquivos estáticos, então podem ficar no GitHub Pages junto do site (`paprikaspice.org/desktop/stable/latest.json`) ou como assets do release; o site é o lugar melhor porque o campo de rollout muda sem mexer no release. Releases continuam manuais: o workflow roda na tag que o mantenedor envia, grava os manifestos com `rollout: 0`, e o mantenedor sobe o percentual.

## Canais de distribuição

| Canal | SO | Esforço | Notas |
| --- | --- | --- | --- |
| GitHub Releases | Todos | Baixo (o `tauri-action` sobe) | Fonte principal: pacotes, `SHA256SUMS`, assinaturas do atualizador. Todo outro canal aponta para cá. |
| Página de download no paprikaspice.org | Todos | Baixo | Detecta o SO, aponta o asset certo e mostra o checksum. Precisa de uma página em `apps/site` (design first). |
| Cask do Homebrew (tap próprio, `leonardo-moraes360/tap`) | macOS | Baixo | `brew install --cask paprika`; o tap oficial depois, quando houver usuários. Exige builds assinados e notarizados. |
| winget | Windows | Médio | Um PR de manifesto em `microsoft/winget-pkgs` por release (automatizável). Instaladores sem assinatura são aceitos, mas o SmartScreen continua avisando. |
| Bucket do Scoop | Windows | Baixo | Para desenvolvedores; instalação portátil. |
| Flathub | Linux | Médio-alto | O runtime do GNOME traz o WebKitGTK; o sidecar precisa de `--share=network` para o servidor local e, para MCP via stdio, de um `paprika` do lado do host, porque agentes fora da sandbox não executam o de dentro. |
| AUR | Linux | Baixo (comunidade) | Em geral mantido por usuários a partir do `.deb`/AppImage. |
| Mac App Store, Microsoft Store | — | Alto | A sandbox atrapalha um servidor local para agentes de fora e os sidecars. Não recomendado. |
| Imagem Docker | — | Já existe | Continua sendo o canal só de servidor (headless, times, CI). |

Começar com GitHub Releases mais a página de download; adicionar o tap do Homebrew e o winget quando os builds forem assinados.

## Assinatura e notarização

| SO | Necessário | Sem isso | Custo |
| --- | --- | --- | --- |
| macOS | Certificado Developer ID Application + notarização (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` ou chave de API) | O Gatekeeper bloqueia o app (a pessoa precisa liberar nos Ajustes do Sistema) | Apple Developer Program, 99 USD/ano |
| Windows | Authenticode (certificado OV/EV, ou Azure Trusted Signing) | O SmartScreen avisa "editor desconhecido" | Certificado por ano, ou Azure Trusted Signing por mês |
| Linux | Nada obrigatório | — | — |

Os sidecars (`paprika`, `paprika-render`) ficam dentro do pacote e precisam ser assinados junto. O Tauri assina o `externalBin` no macOS como parte do pacote. Tudo isso é decisão de custo e de conta do mantenedor; os primeiros releases podem sair sem assinatura, marcados como tal.

## Cross build: Windows, Linux e macOS

O que precisa ser compilado por alvo, e onde:

| Peça | Ferramenta | Compila em cruz? | Notas |
| --- | --- | --- | --- |
| App web | `pnpm build` | Sim (independe de plataforma) | Uma vez, compartilhado por todos os jobs (artefato). |
| `paprika` | Go, `CGO_ENABLED=0` | Sim, de qualquer runner | O `prepare.mjs` mapeia o triple do Rust para `GOOS`/`GOARCH`; conferido aqui para `linux/amd64`, `windows/amd64` e `darwin/amd64`. |
| `paprika-render`, `paprika-sync` | Cargo | Nativo por runner | wgpu/vello e Iroh puxam crates de plataforma; compilar em cruz não compensa enquanto há runner hospedado para cada SO. |
| Shell + pacote | `tauri-action` | Nativo por runner | O empacotamento usa ferramentas do SO (`dpkg`/`appimagetool`, `hdiutil`/`codesign`/`notarytool`, NSIS/WiX/`signtool`). |

O `release-desktop.yml` existe desde este spike só com a linha de Linux (PR de versão, tag e `workflow_dispatch`; artefato, sem publicar). A matriz completa:

| Runner | Alvo Rust | Pacotes | Assinatura |
| --- | --- | --- | --- |
| `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | `.deb`, `.AppImage`, `.rpm` | Assinatura do atualizador no AppImage; GPG opcional no `SHA256SUMS` |
| `ubuntu-22.04-arm` | `aarch64-unknown-linux-gnu` | idem | idem |
| `macos-latest` | `universal-apple-darwin` (arm64 + x64) | `.dmg`, `.app.tar.gz` (atualizador) | Developer ID + notarização |
| `windows-latest` | `x86_64-pc-windows-msvc` | `.exe` NSIS, `.msi` | Authenticode ou Azure Trusted Signing |

Detalhes que mordem:

- **Base da glibc.** Pacotes Linux só rodam numa glibc pelo menos tão nova quanto a do builder, então compilar no Ubuntu mais antigo suportado (22.04), não no `ubuntu-latest`.
- **macOS universal.** O shell, o `paprika` (dois `go build` + `lipo`) e o `paprika-render` (os dois alvos Rust) precisam ser universais, senão o pacote é recusado numa das arquiteturas. O Tauri assina os sidecars `externalBin` dentro do `.app`; a notarização falha se algum binário estiver sem assinatura ou sem hardened runtime.
- **Nomes no Windows.** Os sidecars precisam se chamar `paprika-x86_64-pc-windows-msvc.exe` e assim por diante. O NSIS não substitui um sidecar de mesma versão ao reinstalar (Tauri #15134): todo build precisa de versão nova.
- **WebView2.** O instalador embute por padrão o bootstrapper da WebView2 (online); um instalador offline soma cerca de 130 MB. O Windows 11 já traz a WebView2, e o Windows 10 quase sempre também.
- **Tempo e cache.** O shell levou 2m26s a frio aqui; com o `paprika-render` e três SOs, conte 15–25 min por release, então `Swatinem/rust-cache` por alvo e o cache de build do Go importam. Pull requests comuns não montam o app (decisão do mantenedor, 2026-12-03): o `release-desktop.yml` só roda no PR de versão e na tag, e o empacotamento local (`pnpm desktop:package`) cobre o meio-tempo.
- **Smoke test por SO.** Depois de empacotar: instalar, subir sem tela (Xvfb no Linux), esperar `canvas:`, chamar `initialize` e `tools/list` do MCP por HTTP, fechar o stdin e esperar saída 0, como conferido à mão neste spike.

## Tamanho

| Item | Tamanho |
| --- | --- |
| Shell Tauri (`paprika-desktop`, release, LTO, sem símbolos) | 3,6 MB |
| Sidecar `paprika` (Go, `-s -w`) | 51,4 MB |
| App web (`apps/web/dist/client`, sem WASM) | 2,5 MB |
| `.deb` (comprimido) | 22,2 MiB |
| AppImage (com WebKitGTK e GStreamer) | 95,3 MiB |

`paprika-render` e o renderizador WASM vão somar a isso; o binário Go é a maior parte e é o mesmo que a imagem Docker leva.

## Testes de performance do app desktop

A suíte `perf` (regra 7) mede o servidor e o canvas no Chromium. O app desktop acrescenta quatro coisas a medir, duas delas novas:

| O quê | Como | Medido neste spike (Linux, Xvfb, GL por software) | Orçamento proposto |
| --- | --- | --- | --- |
| Início até o servidor pronto | Abertura → `[paprika] canvas:` no stderr, cronometrado pelo shell (`PAPRIKA_DESKTOP_TIMINGS=1` imprimindo o tempo) | 187–226 ms em 3 rodadas | ≤ 1 s |
| Início até a visão geral interativa | Abertura → primeiro render da visão geral depois da consulta de workspaces, informado pelo app ao shell (`?perf=1`) | não medido | ≤ 2 s a frio |
| Memória ociosa na visão geral | RSS do shell, dos processos da webview e do `paprika` | shell 128 MiB, WebKitWebProcess 197 MiB, WebKitNetworkProcess 56 MiB, `paprika` 39 MiB (≈ 420 MiB, bibliotecas compartilhadas contadas em cada processo) | só relatório no começo; orçamento depois de uma base com GPU |
| Encerramento | stdin fechado → saída 0 | abaixo dos 5 s de folga em todas as rodadas | ≤ 1 s ocioso, ≤ 5 s com requisição em andamento |
| Tempo de quadro do canvas no WebKit | Os cenários de navegador que já existem em `packages/e2e/test/perf/perf.test.ts` (p95 de pan/zoom com a roda, frame de 200 nós criado por agente) num projeto `webkit` do Playwright | não rodado | os orçamentos do Chromium, `enforce: false` até o WebKit ter uma base |
| Tamanho do pacote | Tamanho de cada pacote no job de release | `.deb` 22,2 MiB, AppImage 95,3 MiB | falhar com +10% sem justificativa |

Como rodar:

- **Início, memória e encerramento** precisam do app de verdade: um script Node pequeno (`apps/desktop/scripts/perf.mjs`) que instala ou roda o shell compilado, no Xvfb no Linux, lê as linhas de tempo do shell, amostra o RSS da árvore de processos com `ps`/`/proc` (Windows: `Get-Process`; macOS: `ps -o rss`) e grava o mesmo relatório `scenario | measured | budget | status` do `pnpm test:perf`.
- **O canvas** precisa de um motor WebKit: o WebKit do Playwright é próximo do WebKitGTK e do WKWebView, mas não é o mesmo build, então pega regressões do motor, não do empacotamento da webview. Para a webview de verdade, o `tauri-driver` dá WebDriver no Linux (WebKitWebDriver) e no Windows (driver do Edge), não no macOS.
- **Onde:** como as outras execuções longas, no GitHub a partir de um branch enviado, à mão ou no dry run do release. Fora do `pnpm check`. Runners hospedados não têm GPU, então os números da CI são o pior caso com renderização por software; os números com GPU vêm da máquina do mantenedor (no estilo do `pnpm test:gpu`).

## Próximos passos

Se o ADR 0017 for aceito, nesta ordem:

1. Embutir `paprika-render` (e `paprika-sync`) (F3).
2. `install = desktop` no aviso de versão, depois `tauri-plugin-updater` com manifestos estável e beta no site (F5, [Atualizações e rollout](#atualizações-e-rollout)).
3. Design first: splash, "Conectar um agente" com a URL real do MCP, menu do desktop, sobre/atualização e a página de download no site (F4). Desenhados no Paprika antes de qualquer código.
4. Reproduzir o F1 num desktop Linux com GPU e reportar ao WebKit; tirar a checagem de software do shell se o `auto` se mostrar seguro ali.
5. Projeto `webkit` do Playwright nas suítes de paridade, E2E e perf do canvas; `apps/desktop/scripts/perf.mjs` para início, memória e encerramento.
6. `release-desktop.yml`: Linux primeiro, depois macOS e Windows quando a decisão de assinatura estiver tomada; tap do Homebrew e winget em seguida.

## Fontes

- [Notas do Tauri 2.13.0](https://v2.tauri.app/release/tauri/v2.13.0/) (2026-11-28)
- [Tauri: binários externos (sidecar)](https://v2.tauri.app/develop/sidecar/)
- [Plugin de atualização do Tauri](https://v2.tauri.app/plugin/updater/)
- [Tauri: assinatura no macOS](https://v2.tauri.app/distribute/sign/macos/), [assinatura no Windows](https://v2.tauri.app/distribute/sign/windows/)
- [tauri-apps/tauri-action](https://github.com/tauri-apps/tauri-action)
- [Issue #6381 do Tauri: WebGPU support?](https://github.com/tauri-apps/tauri/issues/6381)
- [Issue #15134 do Tauri: instalador NSIS não substitui o sidecar `externalBin` ao reinstalar](https://github.com/tauri-apps/tauri/issues/15134)
- [Estado das implementações de WebGPU](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
- [web.dev: WebGPU agora é compatível com os principais navegadores](https://web.dev/blog/webgpu-supported-major-browsers) (2025-11-25)
- [Apple Developer Forums: WebGPU no WKWebView](https://developer.apple.com/forums/thread/770862)
