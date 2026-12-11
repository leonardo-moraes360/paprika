[🇺🇸 English](../../en-US/adr/0008-page-snapshots.md) | 🇧🇷 Português

# ADR 0008: Abrir o workspace uma página por vez

> Nota (2026-11): o `apps/web` substituiu o `web-legacy`, que foi removido da árvore. Os caminhos para o `web-legacy` abaixo são históricos e não existem mais.

- Status: Aceito (implementado em 2026-11-28, PAP-A-071; reabrir do cache em 2026-11-30, PAP-A-073)
- Data: 2026-11-26
- Código: `server/internal/server` (`serveWS`, outbox, delta), `web-legacy/src/useDocument.ts` e quem lê `doc.nodes`
- Backlog: PAP-A-071 (este ADR), PAP-A-070 (compressão, feito), PAP-A-072 (abertura fria no servidor)

## Contexto

Quando uma aba abre `/w/<id>`, ela envia `{"type":"view"}` e o servidor responde com uma única mensagem `{"type":"doc"}` com o workspace inteiro: todas as páginas, nós, tokens e assets. Depois desse carregamento inicial, só trafegam deltas (PAP-A-057). Como a primeira mensagem manda tudo, o tempo de abertura cresce com o workspace inteiro mesmo quando a pessoa está vendo só uma página.

Medido em 2026-11-26 (main 994e913, Chromium headless, renderizador DOM):

| Workspace | Nós | JSON do snapshot | No fio com deflate (PAP-A-070) | Até pronto, local |
|---|---|---|---|---|
| Workspace real do mantenedor | 17.139 | 8,4 MB | 1,25 MB | 1,1 s |
| Cópia 3× | 51.417 | 25,3 MB | 3,8 MB | 2,5 s |
| Cópia 6× | 102.834 | 50,7 MB | 7,6 MB | 5,0 s |

O deflate reduz bastante o tamanho transferido, mas o payload continua crescendo com o documento inteiro. O tempo de parse e renderização na aba cresce da mesma forma. Com a CPU 4× mais lenta, o workspace real leva 3,1 s até aparecer, e só 0,6 s disso é transferência.

A página aberta representa uma parcela pequena do documento. Contando os nós dela, os másters de componentes referenciados por suas instâncias (`sourceId` e `instanceOf`, de forma recursiva) e os ancestrais desses másters, os números no workspace real são estes:

| Página do workspace real | Nós enviados | De outras páginas | JSON | Com deflate |
|---|---|---|---|---|
| 2 · Editor (maior) | 4.532 | 1.025 | 2,72 MB (33%) | 0,51 MB |
| 3 · Overview e estados | 3.616 | 579 | 1,70 MB (20%) | 0,29 MB |
| 6 · Correções do canvas | 2.592 | 405 | 1,19 MB (14%) | 0,18 MB |
| Capa | 91 | 0 | 0,04 MB (0%) | 0,01 MB |

### Alternativas descartadas

| Opção | Resultado |
|---|---|
| Fatiar a mesma mensagem | Envia os mesmos bytes e não antecipa o render, porque a aba precisa do JSON inteiro para fazer o parse. Só viabiliza uma barra de progresso. |
| Formato binário (MessagePack, CBOR) | Cerca de 20% menor bruto e quase igual depois do deflate. O parse em JS é mais lento que o `JSON.parse` nativo, e exigiria mudanças em todos os consumidores. |
| Omitir valores padrão no fio | 16% menor bruto e 10% menor depois do deflate. |

## Decisão

### 1. O snapshot de abertura leva a página aberta e o que ela usa

A aba anuncia o suporte no `hello` com `"pages": true` e indica a página no `view` (`{"type":"view","workspaceId":…,"pageId":…}`). Se `pageId` não for enviado, o servidor escolhe a primeira página. A resposta usa a mesma mensagem `doc` com um campo `partial`:

```json
{"type":"doc","doc":{…},"version":812,"partial":{"loaded":["<pageId>"]}, …}
```

`doc` mantém o formato (`format`, `id`, `name`, `tokens`, `modes`, `tokenMeta`, `rootIds`, `nodes`), mas `nodes` traz só:

1. Todos os nós de página como stubs com a lista `children`, para manter completa a lista de páginas e sua ordem.
2. A subárvore de cada página carregada.
3. O fecho de dependências dessa subárvore: o máster de cada instância (`sourceId`, `instanceOf`), de forma recursiva, com a subárvore do máster e seus ancestrais até a página dele.

Tokens, modos e metadados de tokens vão sempre inteiros porque são pequenos e toda página precisa deles. Assets (imagens inline) acompanham os nós que os referenciam.

### 2. As outras páginas carregam sob demanda

Quando a pessoa abre outra página, a aba envia `{"type":"page","pageId":…,"reqId":…}`. O servidor responde com `{"type":"nodes","id":<workspaceId>,"version":<head>,"pageId":…,"nodes":{…}}` com a subárvore e o fecho da página, e adiciona essa página ao conjunto carregado da conexão.

Se a aba estiver atrás de `version`, ela aplica primeiro os deltas que já tem na fila. Se estiver à frente ou tiver perdido um delta, pede resync como antes.

Enquanto a resposta não chega, a lista de páginas marca a página como carregando. Opcionalmente, depois que a página aberta renderizou e a aba está ociosa, o cliente pode pré-carregar as demais páginas uma por vez.

### 3. O servidor filtra os deltas por conexão

Cada conexão WebSocket mantém o conjunto de páginas carregadas. Ao enviar um delta para uma conexão parcial, o servidor inclui apenas os nós das páginas carregadas e qualquer nó que a alteração puxe para o fecho (por exemplo, uma instância criada numa página carregada cujo máster está numa página não carregada).

Remoções sempre seguem para o cliente, porque apagar um id que a aba não tem não faz nada. Filtrar no servidor mantém a regra do fecho num só lugar, ao lado do core que já conhece `sourceId` e `instanceOf`.

### 4. Snapshot inteiro continua sendo o padrão

Qualquer cliente que não anuncia `"pages": true` recebe o documento inteiro. Isso cobre abas antigas, o harness de e2e, scripts e outros consumidores do `/ws`.

As interfaces do servidor continuam trabalhando com o documento inteiro: MCP (`/mcp`), `/api/document`, `/api/export` e o sync de time (entre o servidor e o `paprika-sync`). Agentes não são afetados.

### 5. Recursos da aba que leem o documento inteiro

Estes recursos leem todo o `doc.nodes` e precisam de uma decisão individual:

| Recurso | Onde | Proposta |
|---|---|---|
| Índice de render, camadas, seleção | `renderIndex.ts`, `Layers.tsx`, `Canvas.tsx` | Já são por página; trabalham com os nós carregados |
| Lint | `lintRunner.ts`, `docLint.ts` | Lint das páginas carregadas; o lint completo continua no MCP (`lint_design`) |
| Nomes padrão ("Retângulo 12") | `Canvas.tsx` | Numerados dentro dos nós carregados, ou atribuídos pelo servidor no create |
| Fontes em uso | `FontPicker.tsx` | Páginas carregadas, mais uma lista que o servidor manda com o snapshot |
| Pular para um nó de outra página (pinos, atividade de agentes, histórico) | `App.tsx` `pageOfNodes` | O servidor manda um `pageOf` para os ids que menciona; a aba carrega a página e depois pula |
| Biblioteca de componentes (inserir instância) | inspector e painel de componentes | Stubs de todos os másters (id, nome, página, tamanho) com o snapshot |
| Busca entre páginas | ainda não existe | Feita pelo servidor quando existir |

## Consequências

- O primeiro carregamento para de crescer com o número de páginas e passa a custar apenas a página aberta e o que ela usa. No workspace real, isso reduz o envio inicial para 0% a 33% do documento.
- `doc` deixa de significar "o documento inteiro" para clientes parciais. Todo recurso novo da aba que leia `doc.nodes` precisa definir se precisa de uma página ou de todas.
- O servidor guarda estado por conexão (páginas carregadas) e calcula um fecho a cada delta distribuído. Esse custo precisa caber nos orçamentos de escrita atuais (`serverWriteMs` e `wsBytesPerWrite`).
- Novos orçamentos de desempenho entram em vigor: no pior caso, os bytes no fio e o tempo até pronto no primeiro carregamento escalam com o tamanho da página aberta, e trocar para uma página ainda não carregada mostra o conteúdo em menos de 1 s localmente.
- A interface ganha estados de carregamento na lista de páginas e no canvas. Esses estados são desenhados primeiro num Paprika local via MCP (regra 6 do AGENTS) antes de qualquer código.
- A implantação acontece em etapas: primeiro servidor e contrato atrás da capacidade no `hello`, depois a aba recurso por recurso, e por fim a aba anuncia `"pages": true` por padrão.

## Implementação (2026-11-28)

### Servidor

`server/internal/server/pageview.go` cuida do fecho, do snapshot parcial, das requisições `page` e do filtro de delta por conexão, ligado em `serveWS` e `wsoutbox.go`. Além de `instanceOf` e de cada id de `sourceId`, o fecho também segue `slots` e pontas de conector. No `hello`, `renderer` passou a ser opcional para a aba poder anunciar `pages` antes de saber o renderizador.

### Aba

`apps/web/src/data/live/live-store.ts` anuncia `pages`, informa a página no `view`, pede páginas stub com `page` (`showPage`), mescla os `nodes` recebidos e controla `loadedPages` e `loadingPages`. `loadPageOf(nodeId)` atende o pulo do histórico, e a presença carrega `pages` para o pulo até a atividade de agentes funcionar entre páginas.

### Interface de carregamento

Enquanto uma página carrega, a linha dela na lista mostra um spinner, o canvas exibe uma faixa neutra e o painel de camadas informa que as camadas chegam com a página. Prancha: `docs/en-US/assets/boards/PAP-A-071/` (fonte: `docs/en-US/design/draw-page-loading.mjs`).

### Decisões por recurso (seção 5)

Lint, fontes em uso e nomes padrão trabalham sobre as páginas carregadas. O app ainda não tem painel de biblioteca de componentes, então stubs de másters não foram necessários, e ainda não há busca entre páginas. O prefetch das outras páginas no tempo ocioso ficou de fora.

## Reabrir do cache (PAP-A-073, 2026-11-30)

Reabrir um workspace baixava tudo de novo mesmo quando nada tinha mudado desde a última visita. Em 2026-11-30, o mantenedor escolheu um registro de mudanças por versão em vez de um hash por página: um hash reenviaria páginas inteiras, enquanto um registro envia apenas os nós alterados.

### Registro de mudanças

Cada escrita que gera um delta utilizável também grava uma linha em `doc_changes` (`doc_id`, `version`, `change`). A linha registra quais chaves a escrita definiu ou apagou em cada mapa (nós, tokens, modos, metadados de token, assets) e se `name` ou `rootIds` mudaram, sem guardar os valores. O servidor mantém as últimas 1000 versões de cada workspace.

Algumas operações não gravam linha: escritas cujo delta não serve (como reordenações ou documentos fora do formato simples), importações, escritas externas e sincronização de time. Qualquer tentativa de retomada que atravesse uma dessas lacunas cai no snapshot.

### Contrato de retomada

No `view`, a aba envia `since` (a versão em cache), `epoch` e, em abas parciais, `cachedPages`. O ack de todo `view` agora retorna `workspaceId`, `epoch` (o `created_at` do workspace, para que um workspace apagado e recriado com o mesmo id conte como outro) e `resumed`.

O servidor só retoma quando todas estas quatro condições valem:

- `epoch` confere.
- `since` não passa da versão atual e está no máximo 1000 versões atrás.
- Toda versão depois de `since` tem uma linha em `doc_changes`.
- Os nós tocados não passam de 500, ou de metade do documento.

Quando todas valem, o servidor responde com um único quadro `delta` de `base = since` até a versão atual (com `actor` igual a `server` e `kind` igual a `reload`, para não contar como atividade). O conteúdo depende do tipo de conexão:

- Conexão de documento inteiro: o quadro define o valor atual de cada chave tocada desde `since` e apaga as que sumiram. Quando `since` é igual à versão atual, o servidor manda um delta vazio para sinalizar que nada mudou.
- Conexão parcial (`"pages": true`): o quadro traz os nós tocados que caem no fecho de `cachedPages` na versão atual e tudo o que eles puxam: a subárvore de qualquer nó tocado que não seja página, mais os másters, slots e pontas de conector referenciados, com suas subárvores e ancestrais. Os nós tocados que saíram do fecho são apagados. O quadro carrega `loaded`, e o estado de páginas da conexão passa a ser esse fecho para que os deltas seguintes continuem filtrados como sempre.

Se alguma condição falhar, o servidor envia o snapshot como antes e retorna `resumed: false` no ack.

### Cache na aba

`apps/web/src/data/live/doc-cache.ts` guarda a última versão de até 5 workspaces no IndexedDB. Ele salva depois de 2 s sem mudanças e sempre que a aba fica oculta, e remove o workspace quando ele é apagado.

No `view(id)`, a aba exibe na hora o documento em cache e envia `since`, `epoch` e `cachedPages`. Se um snapshot chegar no lugar, ele sempre substitui o documento em cache, mesmo na mesma versão. Os mesmos campos vão em todo `view` seguinte daquele workspace, então reconexões e ressincronizações após um delta perdido retomam da versão local e evitam baixar o snapshot de novo.

### Medições

Medido no pior caso de 51.111 nós, depois de 10 edições no texto de um componente repetido em 1000 instâncias:

| Escopo | Snapshot | Retomada do cache |
|---|---|---|
| Documento inteiro | 17,4 MB | 1,47 MB |
| Uma página em cache | 1,20 MB | 0,17 MB |

Um workspace sem mudança custa um delta vazio.
