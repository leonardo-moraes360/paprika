[🇺🇸 English](../../en-US/adr/0001-go-server-sqlite.md) | 🇧🇷 Português

# ADR 0001: servidor em Go com armazenamento em SQLite

> Nota (2026-11): o `web-legacy`, app descrito neste registro, foi substituído pelo `apps/web` e removido do repositório. Os caminhos para ele abaixo são históricos e não existem mais.

- Status: aceita (2026-11-21); emendada em 2026-11-21 (veja [Desdobramento](#desdobramento-servidor-typescript-removido))
- Escopo: `server/` (novo). O servidor TypeScript (`packages/server`) e o core (`packages/core`) continuam como estão.

## Contexto

O dono do projeto pediu para reimplementar o servidor do Paprika em Go mantendo o mesmo contrato: ferramentas MCP, formato `.paprika.json`, operações atômicas com undo/redo compartilhado, sync ao vivo do canvas via WebSocket, lint e export.

Durante o trabalho, perguntou onde os dados ficavam (na época, só no arquivo JSON) e escolheu SQLite. Quando perguntado sobre o papel do SQLite, escolheu "Só SQLite, JSON por import/export".

## Decisão

### Binário CLI

Um único binário Go (`server/cmd/paprika`) reúne `serve`, `mcp` (stdio), `import`, `export` e `list`.

### Armazenamento em SQLite

O SQLite é o único armazenamento do servidor Go, usando o driver em Go puro `modernc.org/sqlite` (sem cgo). Um banco guarda vários documentos, e cada processo do servidor atende um deles por `--doc` (padrão: o atualizado mais recentemente).

O banco tem cinco tabelas:

- `documents`
- `tokens`
- `nodes` (uma linha por nó, com o JSON validado e as colunas `type`/`name`/`parent_id` para consultas SQL simples)
- `history` (pilhas de desfazer e refazer)
- `meta`

### Importação e exportação em JSON

O `.paprika.json` só entra e sai do banco por `paprika import`, `paprika export` e `GET /api/export`. Não há espelho automático em JSON nem observação de arquivos em disco.

A saída do `paprika export` é idêntica byte a byte ao arquivo do servidor TypeScript (`JSON.stringify(doc, null, 2)` + quebra de linha), então os documentos continuam versionáveis no git.

### Transações, histórico e sync entre processos

- As pilhas de desfazer e refazer são gravadas na mesma transação SQLite da mudança no documento, então o undo/redo sobrevive a reinícios.
- Toda escrita é gravada no SQLite antes de o servidor confirmá-la (ferramentas MCP, `POST /api/ops` e `ack` do WebSocket). Se a gravação falhar, o estado em memória volta ao anterior.
- Dois processos no mesmo banco (por exemplo, `paprika serve` e `paprika mcp` via stdio) enxergam as gravações um do outro: cada processo consulta `PRAGMA data_version` e recarrega o documento e o histórico quando outra conexão grava. Isso substitui o watcher de arquivo do servidor TypeScript.

### Paridade com o core TypeScript

O `packages/core` continua sendo a referência. O `server/internal/core` é um port de `@paprika/core` (schema, `applyOps`, `History`, `nodeStyle`, render/export, lint, outline e path), e as mensagens de validação vêm de um port pequeno do zod v4 (`internal/zod`) para que os agentes recebam exatamente os mesmos erros.

A paridade fica travada por fixtures golden geradas a partir do core TypeScript (`server/scripts/gen-golden.mjs`), e os testes Go precisam reproduzir cada saída byte a byte:

- 72 casos de operações
- 23 documentos (outline, lint, HTML, React e CSS por nó)
- 21 paths
- Cores
- 25 execuções aleatórias com semente (500 passos de transações, undo e redo)

### Contrato MCP compartilhado

O `server/scripts/gen-contract.mjs` extrai `tools/list`, as instruções e o server info do servidor TypeScript para `server/contract/mcp.json`. O binário Go embute esse arquivo e o serve sem alterações.

## Consequências

- O canvas (`web-legacy`) não muda e continua usando o `nodeStyle` TypeScript; o servidor Go serve o build dele.
- Qualquer mudança em `packages/core` ou nas ferramentas MCP exige rodar `pnpm go:golden` e manter `pnpm go:test` passando. O `pnpm check:go` falha se as fixtures estiverem desatualizadas.
- As mesmas suítes black-box rodam contra os dois servidores: `packages/server/test/external/parity.test.ts` e o E2E do canvas (`PAPRIKA_SERVER_BIN=…`).
- Screenshots usam Chromium headless via CDP (`chromedp`), encontrado por `PAPRIKA_CHROMIUM`, pelo cache de navegadores do Playwright ou no sistema.

### Diferenças em relação ao servidor TypeScript

- O armazenamento usa SQLite em vez do arquivo JSON.
- `/api/health` informa o caminho do banco em `file`, além de `storage` e `docId`.
- `GET /api/export` entra como endpoint adicional.
- `GET /mcp` responde 405 porque o servidor não mantém estado nem stream SSE avulso.
- O histórico mantém a entrada quando um undo falha em vez de descartá-la.

## Alternativas consideradas

| Alternativa | Prós e contras |
| --- | --- |
| SQLite como fonte com o JSON espelhado a cada mudança (recomendada no início) | Mantém o fluxo com git automático, mas duas fontes de verdade exigiriam tratar conflitos. Não foi a escolha do dono. |
| JSON como fonte e SQLite só para o histórico | Menor mudança, mas não atende a "guardar os dados num banco". |
| Rodar o core TypeScript dentro do Go (goja/V8) para evitar o port | Evita lógica duplicada, mas é pesado, mais lento e difícil de depurar. As fixtures golden dão a mesma garantia. |

## Desdobramento: servidor TypeScript removido

Em 2026-11-21, o dono decidiu manter só o servidor Go.

- O `packages/server` foi apagado. As suítes black-box foram para `packages/e2e` e rodam só contra o binário Go (`test:api`, a antiga suíte de paridade, e `test:e2e`). A CI roda cada suíte uma vez em vez de uma vez por servidor.
- O contrato MCP mudou: sem servidor TypeScript de onde extrair o contrato, `server/contract/mcp.json` e `guide.pt-BR.md` passam a ser o próprio contrato, editados à mão e conferidos por `packages/e2e/test/api.test.ts`. O `scripts/gen-contract.mjs` virou `scripts/gen-measure.mjs`, que só copia o script de medida do `@paprika/core`.
- A paridade com o core TypeScript continua como decidido: o `packages/core` segue como referência (o canvas roda ele) e as fixtures golden continuam travando o port Go nele.
