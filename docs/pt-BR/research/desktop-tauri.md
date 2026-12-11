[🇺🇸 English](../../en-US/research/desktop-tauri.md) | 🇧🇷 Português

# Spike: app desktop do Paprika com Tauri

Pedido do mantenedor em 2026-12-03: avaliar um app desktop do Paprika construído com [Tauri 2](https://v2.tauri.app/). Este spike compara formas de empacotar o servidor Go, testa cada webview do sistema contra o canvas (DOM, WASM na CPU e WASM na WebGPU), analisa o acesso MCP para agentes locais, atualizações, assinatura de código, tamanho dos pacotes e builds multiplataforma na CI, e traz um protótipo mínimo em `apps/desktop/`.

A decisão proposta está registrada no [ADR 0017](../adr/0017-app-desktop-tauri.md) (Aceito).

Base: `main` em `78b712d`, Tauri CLI 2.13.0 (lançado em 2026-11-28), WebKitGTK 2.52.6 no Ubuntu 24.04.

## Resumo

Um shell Rust de 3,6 MB inicia o binário `paprika` como sidecar, espera a linha `canvas:` no stderr e aponta a janela para `http://127.0.0.1:<porta>`. O app web, o WebSocket e o MCP por HTTP funcionam sem alterações. O `.deb` de Linux tem 22,2 MiB, enquanto o AppImage tem 95,3 MiB porque carrega o WebKitGTK e o GStreamer.

As webviews do sistema são a principal limitação técnica:

- A WebView2 no Windows usa Chromium, então a WebGPU funciona.
- O WKWebView no macOS passa a suportar WebGPU a partir do macOS 26 (Tahoe).
- O WebKitGTK no Linux não tem WebGPU, então o canvas cai para o renderizador WASM na CPU ou para o DOM.

O fallback de renderizador já existente cobre essas diferenças, embora a paridade hoje seja testada apenas no Chromium. Adotar o Tauri transforma o WebKit em um novo alvo para a suíte de testes visuais.

O protótipo revelou dois bloqueios, ambos corrigidos no mesmo PR: o WebKitGTK derrubava o app inteiro durante a View Transition entre a visão geral e o canvas (agora trocada por uma transição sem GPU quando não há GPU disponível), e o sidecar continuava rodando depois de um crash no shell (agora tratado com `paprika serve --exit-on-stdin-close` e encerramento limpo).

Recomendação: seguir com o Tauri e o binário Go como sidecar, na ordem descrita em [Próximos passos](#próximos-passos). Docker e o binário avulso continuam como estão. O Electron segue como alternativa caso manter a paridade no WebKit fique caro demais.

## O que o protótipo faz

O protótipo fica em `apps/desktop/` sem `package.json`, permanecendo fora do workspace pnpm. O empacotamento local roda via `pnpm desktop:package`, e a CI só gera pacotes em releases.

| Peça | Papel |
| --- | --- |
| `scripts/prepare.mjs` | Compila `server/cmd/paprika` em cruz (`CGO_ENABLED=0`, `-s -w`, `-trimpath`) para `src-tauri/binaries/paprika-<target-triple>`, seguindo o nome esperado pelo `externalBin` do Tauri. O Go gera todos os SOs e arquiteturas numa máquina só porque o SQLite é Go puro (`ncruces/go-sqlite3`). |
| `src-tauri/tauri.conf.json` | Define uma única janela, declara `externalBin: binaries/paprika`, embute `apps/web/dist/client` como recurso `web/`, abre em `splash/index.html` e empacota `.deb` e AppImage. |
| `src-tauri/src/main.rs` | Gerencia a escolha da porta do servidor, o início do sidecar, a detecção de renderização por software, a navegação e o encerramento. |

O shell não usa IPC nem plugins do Tauri. Ele inicia o servidor com `std::process::Command` em vez de `tauri-plugin-shell`, evitando regras extras de capabilities e uma API JS que o app não utiliza. Duas mudanças pequenas fora de `apps/desktop/` vieram dos achados: a flag de modo de transição em `apps/web` (F1) e o encerramento limpo em `server` (F2).

### Ciclo de vida do shell (`src-tauri/src/main.rs`)

1. Escolhe a porta `4777` quando livre, ou `0` caso contrário.
2. Executa `paprika serve --exit-on-stdin-close --db <dados do app>/paprika.db --port … --web <recursos>/web` com um pipe aberto no stdin.
3. Lê o stderr até encontrar `[paprika] canvas: <url>` e grava a URL em `<dados do app>/mcp-url.txt`.
4. Navega a janela até essa URL, adicionando `?transition=simple` quando detecta renderização por software (Linux sem nó `/dev/dri/renderD*`, ou `LIBGL_ALWAYS_SOFTWARE=1`) e `?transition=auto` nos demais casos. Definir `PAPRIKA_DESKTOP_PATH=/w/<id>` abre um workspace direto.
5. Na saída, fecha o pipe de stdin, aguarda até 7 s e só mata o sidecar se ele ainda estiver rodando.

### Como foi conferido (Linux, no container da nuvem)

```sh
pnpm build                                           # app web + Go
node apps/desktop/scripts/prepare.mjs                # sidecar
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
dpkg -i target/release/bundle/deb/Paprika_0.0.1_amd64.deb
DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 paprika-desktop   # no Xvfb
```

- A árvore de processos foi `paprika-desktop` com os processos filhos `WebKitWebProcess`, `WebKitNetworkProcess` e `paprika serve --db ~/.local/share/org.paprikaspice.desktop/paprika.db --port 4777 …`.
- No MCP por HTTP, `initialize` respondeu com `serverInfo.version = 0.0.0-desktop`, e `tools/list` devolveu 79 ferramentas.
- Chamar `import_html` via `curl` criou um frame. Ao abrir com `PAPRIKA_DESKTOP_PATH=/w/<id>`, o canvas exibiu o frame no renderizador DOM.
- O renderizador WASM não foi compilado nessa rodada (sem `wasm-bindgen-cli`), então WASM no WebKitGTK não foi testado.

## Achados

### F1. O WebKitGTK cai na transição de abertura (bloqueio no Linux)

Clicar no card de um workspace na visão geral derrubava o app inteiro com saída 139 (`SIGSEGV` em `libwebkit2gtk-4.1.so.0`, disparado por um timer do JavaScriptCore na thread de UI). Abrir `/w/<id>` direto funcionava, e remover `document.startViewTransition` via script injetado fazia o mesmo clique funcionar. Isso isolou a falha no caminho de View Transitions do WebKitGTK ([PR #288](https://github.com/paprikaoss/paprika/pull/288)).

O problema ocorreu no Xvfb com GL por software (`llvmpipe`, sem DRI3), e `WEBKIT_DISABLE_COMPOSITING_MODE=1` não impediu a queda. Ainda é preciso reproduzi-lo num desktop Linux com GPU antes de abrir um relato no WebKit. De qualquer forma, uma queda na webview encerra o app desktop inteiro, diferente de uma aba isolada no navegador.

#### Correção neste PR

A transição da visão geral para o canvas recebeu uma flag de modo em `apps/web/src/overview/open-transition-mode.ts`:

| Flag | Comportamento |
| --- | --- |
| `view` | Mantém as View Transitions atuais (do card para o canvas, com o padrão crescendo a partir do card). |
| `simple` | Sem View Transitions. Um documento carregado em até 300 ms abre na hora; carregamentos mais lentos mostram o mesmo padrão da marca (animação de opacidade em CSS, sem snapshots) até a rota assumir. Nada novo é desenhado, então não há passo de design. |
| `auto` (padrão) | Usa `view` com aceleração gráfica e `simple` sem ela. Aceleração gráfica significa WebGPU, ou um contexto WebGL sem `failIfMajorPerformanceCaveat` cujo renderizador não seja um rasterizador por software conhecido (como `llvmpipe` ou `SwiftShader`). |

Passar `?transition=auto|view|simple` define o modo e o salva no armazenamento local (`paprika.open-transition`), de modo que o shell precisa enviá-lo apenas uma vez.

O WebKit mascara o nome do renderizador WebGL: o WebKitGTK rodando em `llvmpipe` informa `Apple GPU` sem aviso de performance, impedindo a página de detectar renderização por software. No Linux, o shell desktop faz essa verificação e passa `?transition=simple` quando não existe nó de render DRM ou quando `LIBGL_ALWAYS_SOFTWARE=1`. No Xvfb, o clique que antes derrubava o app passou a abrir o canvas, tanto com `auto` vindo do shell quanto com `?transition=simple`.

### F2. O sidecar sobrevive a um shell que caiu (bloqueio)

Depois da queda do F1, o `paprika serve` continuava rodando sob o PID 1 e segurando a porta 4777. A abertura seguinte do app caía numa porta aleatória usando o mesmo banco, porque o handler `RunEvent::Exit` do Tauri só executa em encerramentos limpos.

#### Correção neste PR

- `paprika serve --exit-on-stdin-close` encerra o servidor quando o stdin fecha. O SO fecha esse pipe em qualquer término do processo pai, incluindo `SIGKILL`, no Linux, macOS e Windows. O shell mantém o pipe aberto durante o uso normal e, ao sair, fecha o pipe e aguarda até 7 s antes de matar o processo.
- O encerramento limpo passou a valer para toda execução do `serve`, com ou sem a flag. `SIGINT`, `SIGTERM` ou EOF no stdin param de aceitar conexões novas, dão até 5 s para requisições HTTP abertas (como uma chamada MCP em andamento) via `http.Server.Shutdown` e depois fecham o sidecar de time, o `paprika-render` e o SQLite (fazendo checkpoint do WAL). Um segundo sinal mata na hora. O servidor registra `encerrando…` e `encerrado`.
- Os testes revelaram uma armadilha de pipe: quando o pai morre, o stderr do servidor também vira um pipe quebrado, e o Go mata o processo com `SIGPIPE` na primeira escrita em um fd 2 quebrado (justamente a linha `encerrando…`). Com `--exit-on-stdin-close`, o servidor ignora `SIGPIPE`, a escrita falha silenciosamente e o encerramento conclui. `TestServeExitsCleanlyWhenParentPipesClose` reproduz o caso e falha com `signal: broken pipe` sem a correção.
- Verificado no app: tanto `kill -9` quanto `kill -TERM` no shell não deixaram nenhum processo `paprika` rodando nem arquivo `paprika.db-wal`, confirmando o checkpoint do WAL.

### F3. Screenshots precisam do `paprika-render` embutido

O protótipo embute apenas o `paprika`, então `render_screenshot` e as exportações raster retornaram `screenshot unavailable`. Como o servidor já procura o `paprika-render` ao lado do próprio binário (ADR 0012), a solução é adicionar um segundo `externalBin` (`binaries/paprika-render`), compilado nativamente por alvo com `cargo build --release --features server --bin paprika-render`. O modo time precisa do `paprika-sync` empacotado da mesma forma.

### F4. Porta 4777 e a instalação em Docker

A instalação atual do mantenedor roda em Docker na porta 4777. Quando essa porta está ocupada, o app desktop escolhe uma porta aleatória e usa um banco próprio, deixando dois Paprikas lado a lado enquanto agentes configurados para `:4777` seguem falando com o Docker. O protótipo grava a URL ativa em `<dados do app>/mcp-url.txt`, e o app final precisa expor essa informação na interface (veja [MCP para agentes](#mcp-para-agentes)).

### F5. Tipo de instalação no aviso de versão

Hoje, `detectInstall` informa `source` para o app desktop. O aviso de versão precisa de um tipo `desktop` para que o diálogo aponte para o atualizador do próprio app em vez de sugerir `git pull` ou `compose pull`. O shell já define `PAPRIKA_INSTALL=desktop`, mas o servidor ainda ignora a variável.

## Opções de shell

| | Tauri 2 + sidecar Go (protótipo) | Electron + processo filho Go | Wails (Go) | Sem shell: `paprika serve` + navegador |
| --- | --- | --- | --- | --- |
| Motor | Webview do sistema | Chromium embutido | Webview do sistema | Navegador da pessoa |
| WebGPU | Windows sim; macOS 26+; Linux não | Sim, onde o Chromium tiver | Igual ao Tauri | Depende do navegador |
| Paridade com os testes de hoje | Alvo novo (WebKit) | Mesmo motor do Playwright | Alvo novo (WebKit) | Já testado no Chromium |
| Tamanho da instalação (Linux) | `.deb` 22 MiB, AppImage 95 MiB | ~110 a 150 MiB a mais (Chromium) | Parecido com o Tauri | 0 (só o binário) |
| Linguagem do shell | Rust (já está no repo: `crates/render`, `crates/sync`) | JS/TS | Go (o servidor poderia rodar no mesmo processo) | — |
| Atualizador | `tauri-plugin-updater` (assinado, `latest.json`) | `electron-updater` | Próprio | Aviso que já existe |
| Menus nativos, bandeja, deep links, associação de arquivos | Plugins | Nativo | Parcial | Não |

O Tauri também tem um runtime Chromium (CEF) em desenvolvimento. Ele fecharia as lacunas de WebGPU e paridade mantendo o mesmo shell, mas ainda não é estável e não foi avaliado aqui.

### Por que o binário Go continua como sidecar

Manter o `paprika` como sidecar em vez de linká-lo no shell Rust evita duplicar a infraestrutura. Ele continua sendo o mesmo binário usado no Docker e na CLI, já encontra a raiz do app web e o `paprika-render` ao seu lado e permite que `paprika mcp` (stdio) rode como segundo processo no mesmo banco.

Linkar Go dentro do Rust via `c-archive` exigiria cgo, uma toolchain C por alvo e um segundo caminho de release para o mesmo código do servidor. O Wails poderia hospedá-lo no mesmo processo, mas usa as mesmas webviews do sistema que o Tauri com um ecossistema mais jovem.

## Webviews e o canvas

| SO | Webview | WebGPU | Canvas no app |
| --- | --- | --- | --- |
| Windows 10/11 | WebView2 (Chromium, evergreen) | Sim (Chromium 113+; ARM64 atrás de flag) | WASM na WebGPU, como no Chrome |
| macOS 26+ | WKWebView | Sim, ligada por padrão | WASM na WebGPU; paridade Safari/WebKit não testada |
| macOS ≤ 15 | WKWebView | Não (a flag do Safari não chega ao WKWebView) | WASM na CPU ou DOM |
| Linux | WebKitGTK 4.1 | Não (docs do Tauri: "not supported directly … for webkitgtk") | WASM na CPU ou DOM |

Consequências para o canvas:

- O seletor de renderizador já faz fallback de `gpu` para `cpu` e para `dom` quando um backend falha, então o app abre em qualquer plataforma. O padrão no WebKit deve ser `dom` ou `cpu`, escolhido com base na suíte de paridade da regra 3.
- `wasm.e2e.test.ts` e os testes visuais rodam só no Chromium hoje. O Playwright traz um build do WebKit, então adicionar um projeto `webkit` às suítes de paridade e E2E é o caminho mais barato para testar o WebKit antes de um release.
- WebKitGTK e WKWebView diferem do Chromium em fontes e métricas de texto. Textos dimensionados com `hug` usam as métricas do core, enquanto o DOM desenha com as fontes do motor.

## MCP para agentes

### HTTP

O servidor ocupa `127.0.0.1:4777` sempre que a porta está livre. O app deve exibir a URL ativa do MCP com um botão de copiar (aproveitando o status "MCP at /mcp" que já existe) e incluir uma tela "Conectar um agente" com os trechos de `docs/pt-BR/conectar-agente.md`, preenchidos com a porta real.

### stdio

No Linux, o `.deb` instala o sidecar em `/usr/bin/paprika`, então `paprika mcp --db ~/.local/share/org.paprikaspice.desktop/paprika.db` funciona sem passos extras. No macOS o binário fica em `Paprika.app/Contents/MacOS/paprika`, e no Windows ao lado do `Paprika.exe`. O app deve permitir colocá-lo no `PATH` ou exibir o caminho absoluto no trecho de configuração.

### Segurança

A autenticação segue o comportamento atual do servidor: sem token em loopback (coberto pelo passo 1 do ADR 0015). Como o app desktop mantém o servidor ligado o tempo todo enquanto a janela estiver aberta, vale avaliar a geração de um `PAPRIKA_MCP_TOKEN` padrão por instalação, já incluído nos trechos de configuração.

## Atualizações e rollout

### Fluxo de atualização

1. Detecção: a checagem de versão do servidor (opt-in, desligada por padrão) continua sendo a única fonte para verificar versões novas, mantendo a máquina silenciosa enquanto estiver desligada. Com `install = desktop` (F5), o diálogo mostra a ação "Atualizar" em vez de `compose pull` ou `git pull`.
2. Download e verificação: o `tauri-plugin-updater` lê o `latest.json` (versão, notas, data e, por plataforma, uma URL e uma assinatura minisign), baixa o pacote e verifica a assinatura com a chave pública em `tauri.conf.json` antes de instalar. Essa chave é separada da assinatura de código do SO; a metade privada fica apenas nos secrets do workflow de release.
3. Instalação: Windows (NSIS/MSI) e macOS (`.app.tar.gz`) atualizam no lugar. No Linux, apenas o AppImage se atualiza sozinho; quem usa `.deb` atualiza pelo gerenciador de pacotes ou baixando o pacote novo.

### Controle de rollout

| Nível | Mecanismo | Quando usar |
| --- | --- | --- |
| Canais | Dois manifestos: `stable/latest.json` (só tags estáveis) e `beta/latest.json` (inclui pré-releases). O shell escolhe o endpoint em tempo de execução (`updater_builder().endpoints(…)`) a partir da preferência "Atualizações beta". | Desde o primeiro release |
| Rollout gradual | O `latest.json` traz um percentual `rollout` (campo extra ignorado pelo atualizador). O shell transforma um ID de instalação aleatório (criado uma vez, salvo na pasta de dados do app e nunca enviado) num balde de 0 a 99 e só libera a atualização quando o balde fica abaixo do percentual. Subir o percentual exige apenas um commit no manifesto, sem recompilar o app. | Quando houver usuários além do mantenedor |
| Pausar | Definir `rollout` como `0`, ou apontar o manifesto de volta para a versão anterior. | Quando um release ruim for encontrado |
| Voltar atrás | Publicar uma versão de patch maior com a correção ou o revert. Downgrades permanecem desabilitados (o atualizador só avança), para que um binário antigo nunca abra um banco migrado pela versão com defeito (as migrações do ADR 0014 só sobem). | Sempre |

Como os manifestos são arquivos estáticos, eles podem ficar no GitHub Pages junto ao site (`paprikaspice.org/desktop/stable/latest.json`) ou como assets do release. Hospedá-los no site é melhor porque alterar `rollout` não exige mexer no release. Os releases seguem manuais: o workflow roda na tag enviada pelo mantenedor, grava os manifestos com `rollout: 0` e o mantenedor sobe o percentual depois.

## Canais de distribuição

| Canal | SO | Esforço | Notas |
| --- | --- | --- | --- |
| GitHub Releases | Todos | Baixo (o `tauri-action` sobe) | Fonte principal: pacotes, `SHA256SUMS`, assinaturas do atualizador. Todo outro canal aponta para cá. |
| Página de download no paprikaspice.org | Todos | Baixo | Detecta o SO, aponta o asset certo e mostra o checksum. Precisa de uma página em `apps/site` (design first). |
| Cask do Homebrew (tap próprio, `leonardo-moraes360/tap`) | macOS | Baixo | `brew install --cask paprika`; migrar para o tap oficial depois, quando houver usuários. Exige builds assinados e notarizados. |
| winget | Windows | Médio | Um PR de manifesto em `microsoft/winget-pkgs` por release (automatizável). Instaladores sem assinatura são aceitos, mas o SmartScreen continua avisando. |
| Bucket do Scoop | Windows | Baixo | Para desenvolvedores; instalação portátil. |
| Flathub | Linux | Médio-alto | O runtime do GNOME traz o WebKitGTK; o sidecar precisa de `--share=network` para o servidor local e, para MCP via stdio, de um `paprika` do lado do host, porque agentes fora da sandbox não executam o de dentro. |
| AUR | Linux | Baixo (comunidade) | Em geral mantido por usuários a partir do `.deb` ou AppImage. |
| Mac App Store, Microsoft Store | — | Alto | A sandbox entra em conflito com rodar um servidor local para agentes externos e empacotar sidecars. Não recomendado. |
| Imagem Docker | — | Já existe | Continua sendo o canal só de servidor (headless, times, CI). |

Comece com GitHub Releases e a página de download. Adicione o tap do Homebrew e o winget quando os builds estiverem assinados.

## Assinatura e notarização

| SO | Necessário | Sem isso | Custo |
| --- | --- | --- | --- |
| macOS | Certificado Developer ID Application + notarização (`APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` ou chave de API) | O Gatekeeper bloqueia o app (a pessoa precisa liberar nos Ajustes do Sistema) | Apple Developer Program, 99 USD/ano |
| Windows | Authenticode (certificado OV/EV, ou Azure Trusted Signing) | O SmartScreen avisa "editor desconhecido" | Certificado por ano, ou Azure Trusted Signing por mês |
| Linux | Nada obrigatório | — | — |

Os sidecars (`paprika`, `paprika-render`) ficam dentro do pacote e precisam ser assinados junto com ele. O Tauri assina o `externalBin` no macOS como parte do bundle. Como tudo isso envolve custo e criação de contas pelo mantenedor, os primeiros releases podem sair sem assinatura, sinalizados dessa forma.

## Cross build: Windows, Linux e macOS

### Componentes do build

| Peça | Ferramenta | Compila em cruz? | Notas |
| --- | --- | --- | --- |
| App web | `pnpm build` | Sim (independe de plataforma) | Compilado uma vez e compartilhado entre todos os jobs como artefato. |
| `paprika` | Go, `CGO_ENABLED=0` | Sim, de qualquer runner | O `prepare.mjs` mapeia o triple do Rust para `GOOS`/`GOARCH`; conferido aqui para `linux/amd64`, `windows/amd64` e `darwin/amd64`. |
| `paprika-render`, `paprika-sync` | Cargo | Nativo por runner | wgpu/vello e Iroh puxam crates de plataforma; compilar em cruz não compensa enquanto existem runners hospedados para cada SO. |
| Shell + pacote | `tauri-action` | Nativo por runner | O empacotamento usa ferramentas do SO (`dpkg`/`appimagetool`, `hdiutil`/`codesign`/`notarytool`, NSIS/WiX/`signtool`). |

### Matriz de CI

Este spike adicionou o `release-desktop.yml` apenas com a linha de Linux (disparado em PR de versão, tag e `workflow_dispatch`; gera artefato sem publicar). A matriz completa de release é:

| Runner | Alvo Rust | Pacotes | Assinatura |
| --- | --- | --- | --- |
| `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | `.deb`, `.AppImage`, `.rpm` | Assinatura do atualizador no AppImage; GPG opcional no `SHA256SUMS` |
| `ubuntu-22.04-arm` | `aarch64-unknown-linux-gnu` | idem | idem |
| `macos-latest` | `universal-apple-darwin` (arm64 + x64) | `.dmg`, `.app.tar.gz` (atualizador) | Developer ID + notarização |
| `windows-latest` | `x86_64-pc-windows-msvc` | `.exe` NSIS, `.msi` | Authenticode ou Azure Trusted Signing |

### Cuidados por plataforma e na CI

- Pacotes Linux só rodam em uma glibc pelo menos tão recente quanto a do builder, então a CI precisa compilar no Ubuntu mais antigo suportado (`22.04`) em vez de `ubuntu-latest`.
- Em pacotes universais do macOS, o shell, o `paprika` (dois `go build` unidos com `lipo`) e o `paprika-render` (os dois alvos Rust) precisam ser universais, caso contrário o pacote falha em uma das arquiteturas. O Tauri assina os sidecars `externalBin` dentro do `.app`; a notarização falha se algum binário estiver sem assinatura ou sem hardened runtime.
- Sidecars no Windows precisam do sufixo `.exe` (como `paprika-x86_64-pc-windows-msvc.exe`). O NSIS não substitui um sidecar cuja versão não mudou ao reinstalar (Tauri #15134), então cada build precisa incrementar a versão.
- O instalador do Windows embute por padrão o bootstrapper online da WebView2; um instalador offline adiciona cerca de 130 MB. O Windows 11 já traz a WebView2, e a maioria das máquinas com Windows 10 também.
- O shell levou 2m26s num build a frio. Com `paprika-render` e três SOs, conte com 15 a 25 min por release, o que torna importantes o `Swatinem/rust-cache` por alvo e o cache de build do Go. Pull requests comuns não montam o app desktop (decisão do mantenedor em 2026-12-03): o `release-desktop.yml` roda apenas no PR de versão e na tag, enquanto o `pnpm desktop:package` cobre o empacotamento local no dia a dia.
- Cada job por SO deve executar um smoke test após empacotar: instalar o pacote, iniciar sem tela (Xvfb no Linux), esperar `canvas:`, chamar `initialize` e `tools/list` do MCP por HTTP, fechar o stdin e conferir código de saída 0 (repetindo a checagem manual deste spike).

## Tamanho

| Item | Tamanho |
| --- | --- |
| Shell Tauri (`paprika-desktop`, release, LTO, sem símbolos) | 3,6 MB |
| Sidecar `paprika` (Go, `-s -w`) | 51,4 MB |
| App web (`apps/web/dist/client`, sem WASM) | 2,5 MB |
| `.deb` (comprimido) | 22,2 MiB |
| AppImage (com WebKitGTK e GStreamer) | 95,3 MiB |

O `paprika-render` e o renderizador WASM vão somar a esses valores. O binário Go responde pela maior parte do tamanho e é o mesmo distribuído na imagem Docker.

## Testes de performance do app desktop

A suíte `perf` existente (regra 7) mede o servidor e o canvas no Chromium. O app desktop acrescenta seis medições para acompanhar:

| O quê | Como | Medido neste spike (Linux, Xvfb, GL por software) | Orçamento proposto |
| --- | --- | --- | --- |
| Início até o servidor pronto | Da abertura até `[paprika] canvas:` no stderr, cronometrado pelo shell (`PAPRIKA_DESKTOP_TIMINGS=1` imprime o tempo) | 187 a 226 ms em 3 rodadas | ≤ 1 s |
| Início até a visão geral interativa | Da abertura até o primeiro render da visão geral depois da consulta de workspaces, informado pelo app ao shell (`?perf=1`) | não medido | ≤ 2 s a frio |
| Memória ociosa na visão geral | RSS do shell, dos processos da webview e do `paprika` | shell 128 MiB, WebKitWebProcess 197 MiB, WebKitNetworkProcess 56 MiB, `paprika` 39 MiB (≈ 420 MiB, bibliotecas compartilhadas contadas em cada processo) | só relatório no começo; definir orçamento depois de uma base com GPU |
| Encerramento | Do stdin fechado até saída 0 | abaixo dos 5 s de folga em todas as rodadas | ≤ 1 s ocioso, ≤ 5 s com requisição em andamento |
| Tempo de quadro do canvas no WebKit | Cenários de navegador já existentes em `packages/e2e/test/perf/perf.test.ts` (p95 de pan/zoom com a roda, frame de 200 nós criado por agente) num projeto `webkit` do Playwright | não rodado | orçamentos do Chromium, `enforce: false` até o WebKit ter uma base |
| Tamanho do pacote | Tamanho de cada pacote no job de release | `.deb` 22,2 MiB, AppImage 95,3 MiB | falhar com +10% sem justificativa |

### Como rodar

Início, memória e encerramento exigem o app real. Um script Node pequeno (`apps/desktop/scripts/perf.mjs`) pode instalar ou subir o shell compilado (no Xvfb no Linux), ler as linhas de tempo do shell, amostrar o RSS da árvore de processos com `ps`/`/proc` (Windows: `Get-Process`; macOS: `ps -o rss`) e gerar o mesmo relatório `scenario | measured | budget | status` do `pnpm test:perf`.

Os benchmarks do canvas precisam de um motor WebKit. O WebKit do Playwright se aproxima do WebKitGTK e do WKWebView, mas é um build diferente: ele pega regressões do motor, enquanto problemas de empacotamento da webview exigem a webview real. Para a webview real, o `tauri-driver` fornece WebDriver no Linux (`WebKitWebDriver`) e no Windows (driver do Edge), mas não no macOS.

Como nas outras suítes longas, esses testes rodam no GitHub a partir de um branch enviado, manualmente ou no dry run do release, fora do `pnpm check`. Runners hospedados não têm GPU, então os números da CI refletem o pior caso com renderização por software; medições com GPU vêm da máquina do mantenedor (no estilo do `pnpm test:gpu`).

## Próximos passos

Ordem planejada sob o ADR 0017:

1. Embutir `paprika-render` (e `paprika-sync`) (F3).
2. Adicionar `install = desktop` ao aviso de versão e configurar `tauri-plugin-updater` com manifestos estável e beta no site (F5, [Atualizações e rollout](#atualizações-e-rollout)).
3. Design first (desenhado no Paprika antes de escrever código): splash, "Conectar um agente" com a URL real do MCP, menu do desktop, diálogo de sobre/atualização e a página de download no site (F4).
4. Reproduzir o F1 num desktop Linux com GPU e abrir relato no WebKit; remover a checagem de software do shell se o `auto` se mostrar seguro ali.
5. Adicionar um projeto `webkit` do Playwright às suítes de paridade, E2E e perf do canvas, além do `apps/desktop/scripts/perf.mjs` para início, memória e encerramento.
6. Expandir o `release-desktop.yml`: Linux primeiro, depois macOS e Windows quando a decisão de assinatura estiver tomada, seguido pelo tap do Homebrew e winget.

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
