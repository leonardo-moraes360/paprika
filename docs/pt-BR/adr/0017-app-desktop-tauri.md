[🇺🇸 English](../../en-US/adr/0017-desktop-app-tauri.md) | 🇧🇷 Português

# ADR 0017: App desktop com shell Tauri e servidor Go como sidecar

- Status: Aceito (2026-12-05, PAP-A-135)
- Data: 2026-12-03
- Spike: [app desktop com Tauri](../research/desktop-tauri.md)
- Código hoje: `apps/desktop/` (protótipo), `server/cmd/paprika/main.go` (`webRoot`), `server/internal/render/render.go` (acha o `paprika-render`), `server/internal/server/updatecheck.go` (`detectInstall`)

## Contexto

Hoje o Paprika roda como o binário `paprika` (Go, SQLite, MCP por HTTP e stdio) servindo o app web, ou como imagem Docker. Nos dois casos, a pessoa precisa subir o servidor e abrir um navegador. Um app desktop dá instalação com dois cliques, janela própria e um endereço de MCP sempre conhecido para agentes locais.

### Restrições

- Uma só implementação de servidor (ADR 0001): o app desktop não pode criar um fork dele.
- O canvas renderiza no DOM ou com o renderizador WASM na WebGPU ou na CPU (ADR 0002), com paridade testada no Chromium.
- Releases continuam manuais e dependem do ok explícito do mantenedor.

## Opções

| Opção | Runtime e servidor | Webview e implicações |
| --- | --- | --- |
| 1. Shell Tauri 2 + `paprika` como sidecar | Shell Rust pequeno que inicia o binário Go `paprika` como processo filho | Usa a webview do sistema |
| 2. Electron + `paprika` como processo filho | Shell Electron que inicia `paprika` como processo filho | Embute o Chromium (WebGPU e o mesmo motor dos testes), somando ~110 a 150 MiB por instalação |
| 3. Wails | Shell em Go com o servidor no mesmo processo | Usa as mesmas webviews do sistema que o Tauri |
| 4. Sem shell | Manter `paprika serve` com o navegador | No máximo um PWA instalável |

## Decisão

Adotar a opção 1: um shell Tauri 2 que roda o `paprika` como sidecar. Docker e o binário puro continuam como estão.

### Sidecar e ciclo de vida

- O shell inicia `paprika serve` com o banco na pasta de dados do app, porta 4777 quando livre (senão outra porta livre) e o app web embutido.
- A janela carrega direto a URL do servidor. Não há IPC; o app web só lê a flag `?transition=`.
- `paprika-render` (e `paprika-sync` para o modo time) vão como sidecars extras ao lado do `paprika`, onde o servidor já os procura.
- O servidor encerra quando o shell morre (`paprika serve --exit-on-stdin-close`), e o shell pede uma saída limpa fechando o stdin. Os dois mecanismos existem desde o spike.

### Atualizações e distribuição

- As atualizações usam o `tauri-plugin-updater` com chave de assinatura própria, manifestos estável e beta e um percentual de rollout gradual, hospedados como arquivos estáticos no site.
- O aviso de versão do servidor (opt-in) informa `install = desktop` e repassa a atualização para o updater do Tauri.
- A distribuição começa com GitHub Releases e uma página de download. Homebrew e winget vêm quando os builds forem assinados. Lojas de apps ficam de fora.

## Consequências

### Webview e paridade no WebKit

O WebKitGTK no Linux não tem WebGPU, e o WKWebView só passa a ter a partir do macOS 26. Sem WebGPU, o canvas cai para a CPU ou para o DOM. O WebKit vira alvo das suítes de paridade e E2E num projeto `webkit` do Playwright.

Um crash na webview derruba o app inteiro. O spike encontrou um crash no WebKitGTK com View Transitions (F1), hoje evitado pela flag da transição de abertura (`auto`/`view`/`simple`). O app web precisa checar recursos em caminhos do WebKit que o Chromium nunca exercita.

Se a paridade no WebKit ficar cara demais, mudar para a opção 2 (Electron) mantém todo o resto desta decisão: o sidecar, a pasta de dados, o fluxo de atualização e a matriz de CI.

### Assinatura e CI

A notarização no macOS exige uma conta Apple Developer (99 USD/ano). No Windows, builds sem Authenticode disparam um aviso do SmartScreen. Builds iniciais sem assinatura são possíveis, desde que deixem isso claro.

Um workflow `release-desktop.yml` disparado por tag monta uma matriz com Linux x64 e arm64, macOS universal e Windows x64. O Go faz compilação cruzada, enquanto as partes em Rust compilam nativamente em cada runner e levam a maior parte do tempo de CI.

### Performance e tamanho do pacote

Início, memória, encerramento e tamanho do pacote ganham um script de perf próprio para desktop. O tempo de quadro do canvas roda num projeto `webkit` do Playwright.

O tamanho fica em cerca de 22 MiB para `.deb` e cerca de 95 MiB para AppImage. Quase todo esse volume vem do binário Go e, no AppImage, também do WebKitGTK.
