# Desenvolvimento

Como rodar o Paprika a partir do código, a estrutura do repositório e as verificações antes de um pull request. Voltar ao [README](README.md).

English: [../development.md](../en-US/development.md).

## Rodar sem Docker

Requisitos: Node 22+, pnpm 10+ e Go 1.26+.

```bash
pnpm install
pnpm build                                   # canvas + binário do servidor (server/bin/paprika)
server/bin/paprika import packages/e2e/fixtures/demo.paprika.json --db design.db
server/bin/paprika serve --db design.db
# canvas: http://127.0.0.1:4777   ·   MCP: http://127.0.0.1:4777/mcp
```

Screenshot pelo MCP precisa de um Chromium (o export SVG usa o `layout(doc)` do core e não). O servidor encontra sozinho os navegadores do Playwright; se não houver nenhum, instale um (ou aponte `PAPRIKA_CHROMIUM` para qualquer Chrome):

```bash
pnpm --filter @paprika/e2e exec playwright install chromium
```

## Estrutura

```
packages/core     modelo (zod), applyOps atômico, History, nodeStyle, render/export, lint, outline
server/        o servidor (Go + SQLite): MCP (stdio e HTTP), WebSocket, API HTTP, screenshot, CLI
packages/e2e      suítes black-box contra o binário do servidor: API MCP/HTTP/WS e E2E do canvas (Playwright); fixtures/ guarda os documentos de exemplo (demo gerada via MCP por scripts/seed-demo.mjs)
apps/web          o app web que o servidor serve por padrão (SPA do TanStack Start, build em `apps/web/dist/client`, entrada `_shell.html`): rotas `/` e `/w/$workspaceId` sobre a camada de dados ao vivo (`src/data/`)
apps/site         landing page (desenhada no Paprika) + site de docs, publicados em paprikaspice.org
```

A UI do canvas segue o idioma do navegador na primeira visita (`en` ou `pt-BR`), pode ser trocada na barra superior e lembra a escolha no `localStorage` (`paprika.locale`). Nomes padrão de página ("Page 1" / "Página 1") e workspace em branco seguem esse idioma quando criados pela UI; MCP/HTTP caem no inglês. Mensagens de erro da API HTTP ficam em inglês (como o MCP). As suítes E2E fixam `pt-BR` via `packages/e2e/test/e2e/locale.ts`, salvo quando o teste cobre o inglês.

## Servidor (Go + SQLite)

O servidor fica em `server/` e guarda documentos, tokens e o histórico de undo/redo em SQLite; arquivos `.paprika.json` entram e saem com `paprika import` / `paprika export` (para versionar um design, por exemplo). Comandos, estrutura do banco e testes: [server/README.pt-BR.md](../../server/README.pt-BR.md); registro da decisão: [ADR 0001](adr/0001-servidor-go-sqlite.md). O lint (`cd server && golangci-lint run`) inclui o analisador `modernize` para a CI manter limpas as reescritas no estilo do gopls (`errors.AsType`, `slices.Contains`, …).

## Comandos

```bash
pnpm check        # build + typecheck + fixtures em dia + testes unitários e Go + suítes da API e E2E
pnpm dev          # servidor com o demo (dev.db, recriado ao iniciar); em outro terminal: pnpm --filter @paprika/web dev (faz proxy de /api, /ws, /mcp e /fonts para o servidor; `PAPRIKA_URL` muda o alvo)
pnpm test:api     # suíte black-box MCP/HTTP/WS contra server/bin/paprika
pnpm test:e2e     # E2E do canvas (Playwright) contra server/bin/paprika
pnpm test:gpu     # paridade DOM × WASM numa GPU real (Chrome com janela; manual, antes de uma release); PAPRIKA_GPU_HEADLESS=1 roda headless no SwiftShader, como a CI
pnpm --filter @paprika/e2e test:team  # modo time em dois navegadores (precisa de `cargo build` em crates/sync ou PAPRIKA_SYNC)
pnpm test:render  # renderizador Rust (crates/render): testes nativos com vello_cpu, depois o sidecar paprika-render contra o cliente Go
```

Corridas de E2E que só aparecem num runner de CI ocupado aparecem localmente com `PAPRIKA_E2E_CPU_THROTTLE=4` (deixa a CPU da página quatro vezes mais lenta via CDP) e duas suítes em paralelo; `CI=1` roda dois workers, como a CI. Todo `expect.poll` em `packages/e2e` espera até 8 s (o timeout de ação do Playwright), e não o 1 s do Vitest, e o `canvas.e2e` volta ao workspace demo depois de um teste que falhou, para uma falha não derrubar o resto do arquivo.

O sidecar de renderização (`paprika-render`, [ADR 0012](adr/0012-render-no-servidor-sem-chromium.md)) fala gRPC por um socket Unix. O contrato é `proto/render/v1/render.proto`: o Rust gera o lado dele no build (`protox`, sem `protoc`), e o lado Go em `server/internal/render/renderv1` fica versionado. Depois de editar o `.proto`, compile as ferramentas fixadas (`go -C proto/tools build -o <dir>/ github.com/bufbuild/buf/cmd/buf google.golang.org/protobuf/cmd/protoc-gen-go google.golang.org/grpc/cmd/protoc-gen-go-grpc`; versões e checksums em `proto/tools/go.mod`), coloque `<dir>` no `PATH` e rode `buf lint && buf generate` em `proto/`; a CI falha quando o código Go versionado está desatualizado.

O texto é medido por tabelas dos arquivos da Inter embutidos (avanços e kerning). Elas são geradas, não editadas: depois de trocar uma fonte em `server/internal/export/fonts`, rode `python3 -m venv /tmp/paprika-fonts && /tmp/paprika-fonts/bin/pip install -r scripts/fonts/requirements.txt && /tmp/paprika-fonts/bin/python scripts/fonts/gen-metrics.py`, que reescreve `packages/core/src/fontMetrics.ts` e `server/internal/core/fontmetrics_data.go`, e depois `pnpm go:golden`.

O CI roda só em pull requests e escolhe os jobs pelos arquivos que a PR altera: veja [docs/pt-BR/ci.md](ci.md).

Este repositório usa o [toolbelt](https://github.com/leonardo-moraes360/toolbelt) (`tb`) como harness: invariantes em `.toolbelt/invariants.yaml` (`tb mem list`) e `tb verify run` / `tb stack verify guard` antes de concluir. Sessões do Claude Code na nuvem instalam o `tb` fixado ao iniciar ([docs/pt-BR/sessoes-agentes.md](sessoes-agentes.md)).

## CLI

O binário `paprika` usa [Cobra](https://cobra.dev/): um comando por subcomando (`serve`, `mcp`, `import`, `export`, `list`, `backup`, `restore`, `key-file`, `lib`, `version`), cada um com suas flags e `paprika <comando> --help`.

```bash
server/bin/paprika --help
server/bin/paprika export --help
source <(server/bin/paprika completion bash)    # também zsh e fish
```

`server/cmd/paprika/cli_test.go` trava a superfície: saída golden do `--help` e tabela de flags (`server/cmd/paprika/testdata/`, atualize com `cd server && go test ./cmd/paprika -update` quando mudar uma flag de propósito), as invocações que `Dockerfile`, `compose.team.yaml`, `package.json` e `packages/e2e/test/harness.ts` usam e os códigos de saída (2 para comando desconhecido, 1 para flag inválida ou erro em execução).

## Segurança

- Escuta em `127.0.0.1` por padrão; Host e Origin são validados (bloqueia DNS rebinding e CSRF de páginas abertas no navegador).
- `--host` fora do loopback precisa de `PAPRIKA_TOKEN` (ou `--insecure-no-auth`, que deixa o documento aberto na rede); com o token, toda superfície o exige ([mcp](mcp.md#conectar-um-agente)). Login com senha vem com o PAP-A-182.
- A imagem Docker escuta em `0.0.0.0` dentro do contêiner; publique no loopback do host (`-p 127.0.0.1:4777:4777`, como faz o `compose.yaml`) e defina `PAPRIKA_TOKEN` antes de publicar em outro lugar ([docker.md](docker.md)).
- Imagens `https://` são baixadas pelo Chromium ao tirar screenshots.

Para reportar uma vulnerabilidade, veja o [docs/pt-BR/SECURITY.md](SECURITY.md).
