[🇺🇸 English](../../en-US/research/desktop-tauri.md) | 🇧🇷 Português

# Spike: app desktop do Paprika com Tauri

Pedido do mantenedor em 2026-12-03: avaliar um app desktop do Paprika feito com [Tauri 2](https://v2.tauri.app/).
Este spike compara as formas de empacotar o servidor Go, confere cada webview do sistema contra o canvas (DOM, WASM na CPU, WASM na WebGPU), olha o MCP para agentes locais, atualizações, assinatura, tamanho e o build multiplataforma na CI, e traz um protótipo mínimo em `apps/desktop/`.
A decisão proposta está no [ADR 0017](../adr/0017-app-desktop-tauri.md) (Proposto).

Base: `main` em 78b712d, Tauri CLI 2.13.0 (lançado em 2026-11-28), WebKitGTK 2.52.6 no Ubuntu 24.04.

## Resumo

- **Funciona.** Um shell Rust de 3,6 MB inicia o binário `paprika`, sem mudança, como sidecar, espera a linha `canvas:` no stderr e aponta a janela para `http://127.0.0.1:<porta>`. O app web, o WebSocket e o MCP por HTTP não mudam. O `.deb` de Linux tem 22,2 MiB; o AppImage tem 95,3 MiB porque leva o WebKitGTK e o GStreamer.
- **O ponto fraco é a webview, não o Tauri.** A WebView2 (Windows) é Chromium, então a WebGPU funciona. O WKWebView (macOS) só tem WebGPU a partir do macOS 26 (Tahoe). O WebKitGTK (Linux) não tem WebGPU, então o canvas cai para o renderizador WASM na CPU ou para o DOM. O fallback de renderizador que já existe cobre isso; a paridade só é testada no Chromium, então o WebKit vira um alvo novo dos testes visuais.
- **Dois bloqueios achados no protótipo** (detalhes abaixo): o WebKitGTK derrubou o app inteiro na View Transition da visão geral → canvas, e o sidecar sobrevive ao shell quando o shell é morto.
- **Recomendação:** seguir com Tauri mais o binário Go como sidecar, depois das correções em [Próximos passos](#próximos-passos). Docker e o binário puro ficam como estão. O Electron fica como alternativa se a paridade no WebKit sair cara demais.

## O que o protótipo faz

`apps/desktop/` (sem `package.json`, então fica fora do workspace pnpm e da CI):

| Peça | O que faz |
| --- | --- |
| `scripts/prepare.mjs` | Compila `server/cmd/paprika` em cruz (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) para `src-tauri/binaries/paprika-<target-triple>`, o nome que o `externalBin` do Tauri espera. O Go gera todos os SO/arquiteturas numa máquina só porque o SQLite é Go puro (modernc). |
| `src-tauri/tauri.conf.json` | Uma janela; `externalBin: binaries/paprika`; `apps/web/dist/client` embutido como recurso `web/`; alvos `.deb` e AppImage. A janela começa em `splash/index.html`. |
| `src-tauri/src/main.rs` | Escolhe a porta 4777 quando livre, senão `0`; roda `paprika serve --db <dados do app>/paprika.db --port … --web <recursos>/web`; lê o stderr até `[paprika] canvas: <url>`; grava `<dados do app>/mcp-url.txt`; navega a janela até lá; mata o servidor na saída. `PAPRIKA_DESKTOP_PATH=/w/<id>` abre um workspace direto. |

Sem IPC, sem plugin do Tauri e sem mudança em `server/` ou `apps/web/`. O shell usa `std::process::Command` em vez do `tauri-plugin-shell`, que traria capabilities e uma API JS de que o app não precisa.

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

Ressalva: foi visto no Xvfb com GL por software (`llvmpipe`, sem DRI3), e `WEBKIT_DISABLE_COMPOSITING_MODE=1` não resolveu. Precisa ser reproduzido num desktop Linux com GPU antes de reportar ao WebKit. De todo modo, um crash na webview derruba o app inteiro, o que uma aba de navegador nunca faz. O app deve pular View Transitions no WebKitGTK até isso ser esclarecido (uma checagem em `open-transition.ts`).

### F2. O sidecar sobrevive a um shell que caiu (bloqueio)

Depois do crash do F1, o `paprika serve` continuou rodando com o PID 1 como pai e segurando a porta 4777. A próxima abertura do app caiu numa porta aleatória, no mesmo banco. O handler de `RunEvent::Exit` só roda numa saída limpa.

Correção (multiplataforma, pequena): uma flag (ou env) `paprika serve --exit-with-stdin` que encerra quando o stdin fecha, com o shell segurando o pipe. O SO fecha o pipe em qualquer morte do pai, `SIGKILL` inclusive, no Linux, macOS e Windows. O shell também deve fechar o stdin para pedir uma saída limpa em vez de `kill()` (que é `SIGKILL` no Unix: o SQLite em modo WAL aguenta, mas pula o checkpoint do WAL e o encerramento limpo do sidecar de time).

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

## Atualizações

- O atualizador do Tauri consulta um `latest.json` estático (ou um endpoint), baixa, confere uma **assinatura minisign** com a chave pública do `tauri.conf.json` e instala. Essa chave é separada da assinatura de código do SO. No Linux ele atualiza só AppImages; quem usa `.deb` atualiza pelo gerenciador de pacotes.
- O `tauri-action` pode gerar o `latest.json` e anexá-lo ao release do GitHub.
- O aviso de versão do servidor (opt-in, desligado por padrão) continua sendo a fonte de "existe versão nova". Com `install = desktop`, o diálogo diz "Atualizar" e o shell roda o atualizador. Nenhuma chamada de rede nova enquanto a checagem estiver desligada.
- Releases continuam manuais: o workflow roda na tag que o mantenedor envia, como o `release-image.yml`.

## Assinatura e notarização

| SO | Necessário | Sem isso | Custo |
| --- | --- | --- | --- |
| macOS | Certificado Developer ID Application + notarização (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` ou chave de API) | O Gatekeeper bloqueia o app (a pessoa precisa liberar nos Ajustes do Sistema) | Apple Developer Program, 99 USD/ano |
| Windows | Authenticode (certificado OV/EV, ou Azure Trusted Signing) | O SmartScreen avisa "editor desconhecido" | Certificado por ano, ou Azure Trusted Signing por mês |
| Linux | Nada obrigatório | — | — |

Os sidecars (`paprika`, `paprika-render`) ficam dentro do pacote e precisam ser assinados junto. O Tauri assina o `externalBin` no macOS como parte do pacote. Tudo isso é decisão de custo e de conta do mantenedor; os primeiros releases podem sair sem assinatura, marcados como tal.

## Build na CI

Um `release-desktop.yml` no envio de tag (release manual, como hoje), com matriz:

| Runner | Alvos | Notas |
| --- | --- | --- |
| `ubuntu-22.04` | `.deb`, `.AppImage` (x64) | Compilar na glibc mais antiga suportada; `libwebkit2gtk-4.1-dev` e afins pelo apt |
| `macos-latest` | `.dmg`/`.app` (arm64; `universal-apple-darwin` se quiser Intel) | O `paprika-render` precisa das duas arquiteturas para o universal |
| `windows-latest` | `.msi` / `.exe` NSIS (x64) | Bootstrapper da WebView2 por padrão |

Cada job: `pnpm build` (app web), `prepare.mjs` (sidecar Go do alvo), `cargo build` do `paprika-render` e depois `tauri-apps/tauri-action`. O Go compila em cruz em segundos; as partes Rust são as lentas (o shell levou 2m26s a frio aqui; o `paprika-render` é mais pesado). Em pull requests, só o pacote Linux deve ser montado, e só quando `apps/desktop/**` mudar, como os outros jobs selecionados pelo `ci-plan.mjs`.

## Tamanho

| Item | Tamanho |
| --- | --- |
| Shell Tauri (`paprika-desktop`, release, LTO, sem símbolos) | 3,6 MB |
| Sidecar `paprika` (Go, `-s -w`) | 51,4 MB |
| App web (`apps/web/dist/client`, sem WASM) | 2,5 MB |
| `.deb` (comprimido) | 22,2 MiB |
| AppImage (com WebKitGTK e GStreamer) | 95,3 MiB |

`paprika-render` e o renderizador WASM vão somar a isso; o binário Go é a maior parte e é o mesmo que a imagem Docker leva.

## Próximos passos

Se o ADR 0017 for aceito, nesta ordem:

1. `paprika serve --exit-with-stdin` e saída limpa pelo shell (F2).
2. Pular View Transitions no WebKitGTK; reproduzir o F1 numa GPU real e reportar ao WebKit (F1).
3. Embutir `paprika-render` (e `paprika-sync`) (F3).
4. `install = desktop` no aviso de versão, depois `tauri-plugin-updater` (F5).
5. Design first: splash, "Conectar um agente" com a URL real do MCP, menu do desktop e sobre/atualização (F4). Desenhados no Paprika antes de qualquer código.
6. Projeto `webkit` do Playwright nas suítes de paridade e E2E.
7. `release-desktop.yml` com Linux primeiro, depois macOS e Windows quando a decisão de assinatura estiver tomada.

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
