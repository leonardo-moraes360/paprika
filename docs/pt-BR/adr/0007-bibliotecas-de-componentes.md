[🇺🇸 English](../../en-US/adr/0007-component-libraries.md) | 🇧🇷 Português

# ADR 0007: Bibliotecas de componentes

| Campo | Detalhes |
| --- | --- |
| Status | Aceito (decisões do mantenedor de 2026-11-25 e 2026-12-03; ver Decisões) |
| Data | 2026-12-03 (proposta de 2026-11-25, reescrita depois da decisão do mantenedor) |
| Backlog | PAP-A-145 (este ADR), PAP-A-146 (criar e publicar), PAP-A-147 (carregar e atualizar), PAP-A-148 (UI), PAP-A-149 (modo time), seção AI |
| Relacionados | [ADR 0019](0019-design-system-no-workspace.md) (design system de um workspace), [ADR 0018](0018-papeis-no-time.md) (papéis) |

Código atual relacionado:

- `server/internal/core/component.go` e `component_props.go` (componentes, instâncias, props, overrides)
- `server/internal/server/store.go` e `migrations/` (documentos no SQLite, goose, ADR 0014)
- `apps/web/src/overview/` (overview e barra lateral)
- `apps/web/src/lib/node-link.ts` (link para um nó, PAP-A-125)

## Contexto

Hoje, um componente só existe dentro de um único documento: é um frame com `component: true`. As instâncias são frames com `instanceOf: "<id local>"`, filhos copiados com `sourceId` e `overrides` indexados pelo id de origem. O `create_instance` só encontra componentes no mesmo documento.

Desenhar a nova interface do app em novembro deixou esse custo claro. Um script copiou 39 componentes e cerca de 1.000 instâncias em 28 pranchas a partir do guia da marca, o que gerou vários problemas:

- Nada ligava a cópia ao componente de origem.
- Rodar o script de novo trocava os ids das instâncias.
- Dependências aninhadas precisaram ser resolvidas à mão.
- Redesenhar uma página do guia apagou 14 componentes, porque não existe upsert.

## Decisões

### Cópias vinculadas (2026-11-25)

O workspace que usa um componente de biblioteca guarda uma cópia local somente leitura dele, e as instâncias mantêm `instanceOf` local. Render, export, histórico, sync do time e WASM não mudam, e o `.paprika.json` exportado continua autossuficiente.

### Bibliotecas como entidades próprias (2026-12-03)

Resumo da decisão do mantenedor:

- As bibliotecas aparecem na barra lateral do overview em **Bibliotecas**. Uma biblioteca funciona como um workspace (abre no canvas e tem páginas, histórico e agentes), com foco em componentes compartilháveis.
- Um workspace comum pode carregar uma ou mais bibliotecas e usar os componentes delas.
- Um componente só pode ser alterado na biblioteca de origem. Nos workspaces que o usam, ele é somente leitura.
- Para diminuir o atrito, cada componente de biblioteca tem um link que leva direto a ele na biblioteca, além de um jeito de voltar de onde se veio.

### Versões publicadas (2026-12-03)

Uma mudança na biblioteca só chega aos workspaces que a carregaram por meio de uma versão publicada que cada workspace aceita (ver [Propagação](#propagação-versões-publicadas)).

## Modelo

### Documentos de biblioteca e chaves de componente

Uma biblioteca é um documento com `kind = "library"`. Ela usa o mesmo armazenamento, canvas, páginas, histórico, desfazer por autor e sync do time que um workspace comum. Na barra lateral do overview, aparece em **Bibliotecas** e fica fora da lista de workspaces.

Todo nó com `component: true` na biblioteca é compartilhado, exceto os marcados com `libraryHidden: true` (rascunhos ou peças internas). Uma biblioteca também pode carregar outras, como uma biblioteca de ícones dentro da biblioteca da marca.

A chave do componente é o id do nó dele na biblioteca. Como esse id é estável, renomear ou mover o componente preserva todos os vínculos.

### Carregamento, cópias vinculadas e edições somente leitura

Cada workspace registra quais bibliotecas carregou. O carregamento é explícito por **Carregar biblioteca…** no workspace, ou automático no primeiro uso pelo MCP. Descarregar destaca as instâncias (que viram frames comuns) e exige confirmação em dois passos, como excluir um workspace.

Quando um workspace usa um componente de biblioteca, o Paprika copia esse componente e todos os componentes de que ele depende para uma página de sistema "Bibliotecas" desse workspace (fora da lista de páginas). Cada cópia recebe `libraryRef: {libraryId, key, version}`. As instâncias apontam para essa cópia com `instanceOf` local, então props, variantes, slots, overrides e instâncias aninhadas funcionam como hoje.

Qualquer tentativa de editar uma cópia vinculada, pelo canvas ou pelo MCP, é recusada com "edite em <biblioteca>" e o link de origem. As instâncias continuam aceitando tudo o que já permitem hoje: valores de props, overrides, slots e destacar.

### Tokens e componentes removidos

Os tokens usados pelos componentes vêm junto como tokens vinculados (`tokenMeta.library`), somente leitura. Quando há um token com o mesmo nome e outro valor no workspace, o conflito aparece ao carregar; a pessoa ou o agente escolhe `prefix` (como `marca/color.accent`) ou `keep-local`.

Se um componente for apagado na biblioteca de origem, a cópia fica em cada consumidor marcada como "removido da biblioteca", sem quebrar nenhuma instância.

### Converter workspaces existentes

Hoje, o guia da marca vive como páginas do workspace "Paprika". **Mover para uma biblioteca nova** leva os componentes das páginas escolhidas para uma biblioteca nova e transforma os originais em instâncias dela, mantendo os ids das instâncias que já apontam para eles.

## Ir para a biblioteca e voltar

Todo componente de biblioteca e toda instância mostram a origem numa linha **De: <biblioteca>** em Propriedades. A ação **Abrir na biblioteca** aparece nessa linha, no menu de contexto do canvas e no menu das camadas.

**Abrir na biblioteca** abre a biblioteca direto no componente com o link do PAP-A-125 (`/w/<biblioteca>?page=<página>&node=<chave>`) mais o parâmetro `from=`, que guarda de onde se veio: workspace, página, seleção e vista. Abrir um link não troca o workspace ativo do servidor (PAP-A-005).

Enquanto há um `from`, o canvas da biblioteca mostra uma barra **Voltar para <workspace>** que restaura a página, a seleção e a vista anteriores. Essa navegação também entra no histórico do navegador, então o botão Voltar do navegador funciona da mesma forma.

Os agentes recebem o mesmo link no `get_component` e numa edição recusada, e o `open_workspace` aceita esse link.

## Propagação: versões publicadas

Editar uma biblioteca muda só a própria biblioteca. Cada consumidor permanece na versão que carregou até aceitar uma atualização.

**Publicar versão** cria uma versão imutável com número crescente, notas, resumo da mudança (componentes adicionados, alterados ou removidos; tokens alterados) e um snapshot dos componentes, das dependências, dos tokens e modos usados e das fontes.

Cada consumidor vê **Atualização disponível** com o resumo e quantas instâncias cada mudança afeta. **Atualizar** troca as cópias vinculadas num único passo de desfazer, mantendo os ids das instâncias e todo override cujo alvo ainda exista; os overrides perdidos são listados com o motivo. **Pular esta versão** guarda essa escolha até a próxima versão publicada avisar de novo.

O `lint_design` ganha a checagem `library-outdated` quando uma biblioteca carregada tem versão mais nova.

Duas alternativas foram consideradas e descartadas: propagação ao vivo (toda mudança salva chega na hora a todo consumidor, o que pode quebrar instâncias em workspaces que ninguém está olhando, sem nada para desfazer neles) e propagação ao vivo com opção de fixar.

## Interface (PAP-A-148)

A interface é desenhada antes no Paprika local com os componentes do guia, redesenhando os frames de 2026-11-25 para este modelo:

1. Barra lateral do overview com **Bibliotecas** e os cards de biblioteca (nº de componentes e quantos workspaces carregam cada uma).
2. Uma biblioteca aberta no canvas: o mesmo editor, com um selo "Biblioteca" e os componentes compartilhados marcados.
3. **Carregar biblioteca…** num workspace e o painel **Bibliotecas** com busca e arrastar para o canvas.
4. A linha **De: <biblioteca>** de uma instância com **Abrir na biblioteca**, e o aviso de somente leitura numa cópia vinculada.
5. A barra **Voltar para <workspace>** na biblioteca.
6. **Publicar versão** na biblioteca (o que mudou desde a última versão e notas) e **Atualização disponível** no consumidor (antes e depois por componente, instâncias afetadas e as ações **Atualizar** ou **Pular esta versão**).

## MCP

### Ferramentas

| Ferramenta | Entrada | Devolve |
| --- | --- | --- |
| `create_library` (nova) | `name`, `description`, `fromWorkspace?` + `pages?` | Uma biblioteca nova; com `fromWorkspace`, move para ela os componentes dessas páginas |
| `list_libraries` (nova) | `query?` | Bibliotecas com nº de componentes, versão e quais estão carregadas no workspace atual |
| `load_library` / `unload_library` (novas) | `libraryId`, `workspaceId?`, `onConflict?` | O que foi carregado; descarregar pede a confirmação em dois passos |
| `search_components` (nova) | `query`, `libraryIds?`, `includeLocal` (padrão `true`), `props?`, `limit` | Componentes por relevância: biblioteca, chave, nome, descrição, props e variantes, tamanho, miniatura, se está carregado aqui e nº de instâncias |
| `get_component` (nova) | `libraryId`, `key` | Especificação completa: árvore resumida, props, slots, tokens usados, dependências, notas de uso, miniatura e o link para ele |
| `create_instance` (estendida) | `libraryId` + `key` no lugar de `componentId` | Igual a hoje; carrega a biblioteca e traz a cópia se faltarem |
| `create_component` (estendida) | `libraryId`, `key?` | Cria o componente na biblioteca sem trocar o workspace ativo; com uma `key` que já existe, atualiza no lugar (upsert), mantendo ids e instâncias |
| `publish_library` (nova) | `libraryId`, `notes`, `dryRun?` | Versão e resumo da mudança; `dryRun` também lista frames com nome de componente que não são componentes |
| `get_library_updates` (nova) | `workspaceId?` | Por biblioteca carregada: versão atual e nova, resumo e instâncias afetadas |
| `update_library` (nova) | `libraryId`, `version?` ou `skip: true` | O que foi trocado, overrides perdidos com motivo e o passo de histórico |

### Guia de design e lint

O guia de design ganha três regras para agentes:

- Buscar antes de desenhar um controle.
- Criar o que falta na biblioteca e avisar a pessoa.
- Nunca copiar a árvore de um componente de biblioteca.

O `lint_design` também ganha a regra `library-duplicate`.

## Armazenamento

Uma migração goose (ADR 0014) estende o esquema:

| Tabela ou coluna | Finalidade |
| --- | --- |
| `documents.kind` | Tipo do documento: `workspace` por padrão, ou `library` |
| `library_loads` | Workspace, biblioteca, versão carregada e versão pulada |
| `library_versions` | Snapshot imutável e resumo da mudança por versão |
| `library_components` | Componentes por versão, com índice FTS5 para busca (o FTS5 existe e foi testado no `modernc.org/sqlite` v1.63.0) |
| `library_thumbs` | Miniaturas dos componentes |

As cópias vinculadas ficam como linhas comuns em `nodes`. Excluir uma biblioteca carregada em algum workspace devolve `409` com a lista de workspaces; arquivar continua permitido.

## Fora deste ADR

- Bibliotecas entre peers do time (PAP-A-149: só admins e editores alteram uma biblioteca, com versões ou alterações como envelopes assinados).
- Bibliotecas de outro servidor por URL.
- Componentes de código do repositório do usuário.

## Emenda (2026-12-03): o design system viaja com a biblioteca

A biblioteca também guarda o seu design system ([ADR 0019](0019-design-system-no-workspace.md), emenda). As regras são publicadas com os componentes e tokens em cada versão, aparecem somente leitura na página Design system de cada consumidor ao lado das regras locais, e o `get_design_system` marca a origem de cada item.

## Consequências

- Os agentes buscam e reutilizam componentes em vez de copiar árvores, e um script que redesenha uma página do guia deixa de destruir componentes com o upsert por chave.
- Como a biblioteca é um documento como qualquer outro, canvas, histórico, sync do time e MCP funcionam nela sem precisar de um editor novo.
- `documents.kind` mexe no overview, no `list_workspaces` (bibliotecas listadas à parte) e na lógica do workspace ativo.
- A página de sistema "Bibliotecas" de cada consumidor fica fora da lista de páginas, como a página virtual do design system do ADR 0019; a lista de páginas e o snapshot por página precisam conhecer as duas.
