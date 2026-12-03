[🇺🇸 English](../../en-US/adr/0017-desktop-app-tauri.md) | 🇧🇷 Português

# ADR 0017: App desktop: um shell Tauri em volta do servidor Go como sidecar

- **Status:** Proposto
- **Data:** 2026-12-03
- **Spike:** [app desktop com Tauri](../research/desktop-tauri.md)
- **Código hoje:** `apps/desktop/` (protótipo), `server/cmd/paprika/main.go` (`webRoot`), `server/internal/render/render.go` (acha o `paprika-render`), `server/internal/server/updatecheck.go` (`detectInstall`)

## Contexto

O Paprika roda como o binário `paprika` (Go, SQLite, MCP por HTTP e stdio) servindo o app web, ou como imagem Docker.
Os dois pedem que a pessoa suba um servidor e abra um navegador. Um app desktop daria instalação com dois cliques, uma janela própria e um endereço de MCP sempre conhecido para agentes locais.

Restrições:

- Uma só implementação de servidor (ADR 0001). O app desktop não pode criar um fork dele.
- O canvas desenha no DOM ou com o renderizador WASM na WebGPU ou na CPU (ADR 0002). A paridade é testada no Chromium.
- Releases são manuais, com o ok explícito do mantenedor.

## Opções

1. **Shell Tauri 2 + `paprika` como sidecar.** Webview do sistema, um shell Rust pequeno e o mesmo binário Go iniciado como processo filho.
2. **Electron + `paprika` como processo filho.** Chromium embutido: WebGPU e o mesmo motor dos testes, com ~110–150 MiB a mais por instalação.
3. **Wails.** Shell em Go, servidor no mesmo processo, as mesmas webviews do sistema que o Tauri.
4. **Sem shell.** Manter `paprika serve` mais o navegador; no máximo um PWA instalável.

## Decisão (proposta)

Opção 1.

- O shell inicia `paprika serve` com o banco na pasta de dados do app, porta 4777 quando livre (senão uma porta livre) e o app web embutido. Ele aponta a janela para a URL do servidor. Sem IPC e sem mudança no app web.
- `paprika-render` (e `paprika-sync` para o modo time) vão como sidecars a mais ao lado do `paprika`, onde o servidor já os procura.
- O servidor sai quando o shell morre (stdin fechado), e o shell pede uma saída limpa.
- Atualizações usam o `tauri-plugin-updater` com chave de assinatura própria. O aviso de versão do servidor (opt-in) informa `install = desktop` e repassa para ele.
- Docker e o binário puro continuam como estão.

## Consequências

- **Diferenças de webview.** O WebKitGTK (Linux) não tem WebGPU, e o WKWebView só tem a partir do macOS 26. Nesses casos o canvas cai para a CPU ou para o DOM. O WebKit vira alvo das suítes de paridade e E2E (projeto `webkit` do Playwright).
- **Um crash na webview derruba o app inteiro.** O spike achou um no WebKitGTK com View Transitions (F1). O app web precisa checar recursos em caminhos do WebKit que o Chromium nunca exercitou.
- **Custo de assinatura.** A notarização no macOS exige conta Apple Developer (99 USD/ano); no Windows, sem Authenticode, o SmartScreen avisa. Builds iniciais sem assinatura são possíveis, mas precisam dizer isso.
- **CI.** Uma matriz `release-desktop.yml` disparada por tag (Linux, macOS, Windows). Os builds Rust dominam o tempo.
- **Tamanho.** Cerca de 22 MiB como `.deb` e cerca de 95 MiB como AppImage, quase tudo o binário Go e, no AppImage, o WebKitGTK.
- **Se a paridade no WebKit sair cara demais,** a opção 2 (Electron) mantém todo o resto desta decisão: o sidecar, a pasta de dados, o fluxo de atualização e a matriz de CI.
