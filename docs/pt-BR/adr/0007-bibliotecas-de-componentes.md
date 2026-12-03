[🇺🇸 English](../../en-US/adr/0007-component-libraries.md) | 🇧🇷 Português

# ADR 0007: Bibliotecas de componentes (entidade própria, carregada nos workspaces, somente leitura neles)

- **Status:** Aceito (decisões do mantenedor de 2026-11-25 e 2026-12-03, ver Decisões)
- **Data:** 2026-12-03 (proposta de 2026-11-25, reescrita depois da decisão do mantenedor)
- **Backlog:** PAP-A-145 (este ADR), PAP-A-146 (criar e publicar), PAP-A-147 (carregar e atualizar), PAP-A-148 (UI), PAP-A-149 (modo time), seção AI
- **Código hoje:** `server/internal/core/component.go`, `component_props.go` (componentes, instâncias, props, overrides), `server/internal/server/store.go` e `migrations/` (documentos no SQLite, goose, ADR 0014), `apps/web/src/overview/` (overview e a barra lateral), `apps/web/src/lib/node-link.ts` (link para um nó, PAP-A-125)
- **Relacionados:** [ADR 0019](0019-design-system-no-workspace.md) (design system de um workspace), [ADR 0018](0018-papeis-no-time.md) (papéis)

## Contexto

Um componente só existe dentro de um documento: um frame com `component: true`, e instâncias são frames com `instanceOf: "<id local>"`, filhos copiados com `sourceId` e `overrides` por id de origem. O `create_instance` só encontra componente no mesmo documento.

O desenho da nova interface do app, em novembro, mostrou o custo: 39 componentes e cerca de 1.000 instâncias em 28 pranchas foram copiados do guia da marca por script; nada ligava a cópia à origem, rodar o script de novo trocava os ids das instâncias, dependências aninhadas foram resolvidas à mão e redesenhar uma página do guia apagou 14 componentes, porque não existe upsert.

## Decisões

1. **2026-11-25, cópia vinculada.** O workspace que usa um componente de biblioteca guarda uma cópia somente leitura dele, e as instâncias mantêm `instanceOf` local. Render, export, histórico, sync do time e WASM não mudam, e o `.paprika.json` exportado continua autossuficiente.
2. **2026-12-03, a biblioteca é uma entidade própria** (palavras do mantenedor, resumidas):
   - As bibliotecas aparecem na barra lateral do overview como **Bibliotecas**. Uma biblioteca se comporta como um workspace (abre no canvas, tem páginas, histórico, agentes), mas o foco dela são componentes compartilháveis.
   - Um workspace comum pode **carregar** uma ou mais bibliotecas e usar os componentes delas.
   - Um componente só pode ser alterado na biblioteca de origem. Nos workspaces que o usam, ele é **somente leitura**.
   - Para diminuir o atrito, o componente de biblioteca tem um **link** que leva direto a ele na biblioteca, e um jeito de **voltar** de onde se veio.
3. **2026-12-03, versões publicadas.** Uma mudança na biblioteca só chega aos workspaces que a carregaram por uma versão publicada que cada workspace aceita (ver [Propagação](#propagação-versões-publicadas)).

## Modelo

- **Biblioteca:** um documento com `kind = "library"`. Mesmo armazenamento, canvas, páginas, histórico, desfazer por autor e sync do time de um workspace. Aparece em **Bibliotecas** na barra lateral do overview, e não entre os workspaces. Todo `component: true` dela é compartilhado, menos os marcados `libraryHidden: true` (rascunhos, peças internas). Uma biblioteca pode carregar outras (uma biblioteca de ícones dentro da biblioteca da marca).
- **Chave do componente:** o id do nó do componente na biblioteca. É estável, então renomear ou mover mantém todos os vínculos.
- **Carregar:** o workspace guarda quais bibliotecas carregou. Carregar é explícito (**Carregar biblioteca…** no workspace) ou acontece no primeiro uso pelo MCP. Descarregar destaca as instâncias (viram frames comuns), com confirmação em dois passos, como excluir um workspace.
- **Cópia vinculada:** quando um workspace usa um componente, ele e todo componente de que depende são copiados para uma página de sistema "Bibliotecas" desse workspace (fora da lista de páginas), com `libraryRef: {libraryId, key, version}`. As instâncias apontam para a cópia com `instanceOf` local, então props, variantes, slots, overrides e instâncias aninhadas funcionam como hoje.
- **Somente leitura:** editar uma cópia vinculada, pelo canvas ou pelo MCP, é recusado com "edite em <biblioteca>" e o link. As instâncias continuam com o que instâncias já permitem: valores de props, overrides, slots, destacar.
- **Tokens:** os tokens que os componentes usam vêm junto como tokens vinculados (`tokenMeta.library`), somente leitura. Um nome igual com outro valor aparece ao carregar; a pessoa ou o agente escolhe `prefix` (`marca/color.accent`) ou `keep-local`.
- **Removido na origem:** um componente apagado da biblioteca fica em cada consumidor marcado "removido da biblioteca"; nenhuma instância quebra.
- **Converter o que existe:** o guia da marca hoje são páginas do workspace "Paprika". **Mover para uma biblioteca nova** leva os componentes das páginas escolhidas para uma biblioteca nova e transforma os originais em instâncias dela, mantendo os ids das instâncias que já apontam para eles.

## Ir para a biblioteca e voltar

- Todo componente de biblioteca e toda instância de um mostram a origem: uma linha **De: <biblioteca>** em Propriedades, com **Abrir na biblioteca** nessa linha, no menu de contexto do canvas e no menu das camadas.
- **Abrir na biblioteca** abre a biblioteca no componente, com o link do PAP-A-125 (`/w/<biblioteca>?page=<página>&node=<chave>`) mais `from=`, que leva de onde se veio: workspace, página, seleção e vista. Abrir um link não troca o workspace ativo do servidor (PAP-A-005).
- Enquanto há um `from`, o canvas da biblioteca mostra uma barra **Voltar para <workspace>**. Voltar restaura a página, a seleção e a vista. A barra também entra no histórico do navegador, então o Voltar do navegador funciona igual.
- Os agentes recebem o mesmo link no `get_component` e numa edição recusada, e o `open_workspace` aceita esse link.

## Armazenamento

Uma migração goose (ADR 0014) cria `documents.kind` (`workspace` por padrão, ou `library`), `library_loads` (workspace, biblioteca, versão carregada, versão pulada), `library_versions` (snapshot imutável e resumo da mudança por versão), `library_components` (por versão, com índice FTS5 para busca; o FTS5 existe no `modernc.org/sqlite` v1.63.0, testado) e `library_thumbs`. As cópias vinculadas são linhas comuns em `nodes`. Excluir uma biblioteca carregada em algum lugar devolve 409 com a lista; arquivar continua permitido.

## MCP

| Ferramenta | Entrada | Devolve |
| --- | --- | --- |
| `create_library` (nova) | `name`, `description`, `fromWorkspace?` + `pages?` | uma biblioteca nova; com `fromWorkspace` move para ela os componentes dessas páginas |
| `list_libraries` (nova) | `query?` | bibliotecas, nº de componentes, versão, quais estão carregadas no workspace atual |
| `load_library` / `unload_library` (novas) | `libraryId`, `workspaceId?`, `onConflict?` | o que foi carregado; descarregar pede a confirmação em dois passos |
| `search_components` (nova) | `query`, `libraryIds?`, `includeLocal` (padrão true), `props?`, `limit` | componentes por relevância: biblioteca, chave, nome, descrição, props e variantes, tamanho, miniatura, se está carregado aqui, nº de instâncias |
| `get_component` (nova) | `libraryId`, `key` | especificação completa: árvore resumida, props, slots, tokens usados, dependências, notas de uso, miniatura, o link para ele |
| `create_instance` (estendida) | `libraryId` + `key` no lugar de `componentId` | igual a hoje; carrega a biblioteca e traz a cópia se faltarem |
| `create_component` (estendida) | `libraryId`, `key?` | cria o componente na biblioteca sem trocar o workspace ativo; com uma `key` que já existe, atualiza no lugar (upsert), mantendo ids e instâncias |

Mais as ferramentas de versão: `publish_library {libraryId, notes, dryRun?}` (versão e resumo; `dryRun` também lista frames com nome de componente que não são componentes), `get_library_updates {workspaceId?}` (por biblioteca carregada: versão atual e nova, resumo, instâncias afetadas) e `update_library {libraryId, version? | skip: true}` (o que foi trocado, overrides perdidos com motivo, o passo de histórico). O guia ganha três regras: buscar antes de desenhar um controle, criar o que falta na biblioteca e avisar a pessoa, nunca copiar a árvore de um componente de biblioteca. O `lint_design` ganha `library-duplicate`.

## Interface (PAP-A-148)

Desenhada antes no Paprika local com os componentes do guia; os frames de 2026-11-25 são redesenhados para este modelo:

1. Barra lateral do overview com **Bibliotecas** e os cards de biblioteca (nº de componentes, quantos workspaces a carregam).
2. Uma biblioteca aberta no canvas: o mesmo editor, com um selo "Biblioteca" e os componentes compartilhados marcados.
3. **Carregar biblioteca…** num workspace e o painel Bibliotecas com busca e arrastar para o canvas.
4. A linha **De: <biblioteca>** de uma instância com **Abrir na biblioteca**, e o aviso de somente leitura numa cópia vinculada.
5. A barra **Voltar para <workspace>** na biblioteca.
6. **Publicar versão** na biblioteca (o que mudou desde a última versão, notas) e **Atualização disponível** no consumidor (antes e depois por componente, instâncias afetadas, Atualizar ou Pular esta versão).

## Propagação: versões publicadas

- Editar uma biblioteca muda só a biblioteca. O consumidor fica na versão que carregou.
- **Publicar versão** cria uma versão imutável: número crescente, notas, resumo (componentes adicionados, alterados, removidos; tokens alterados) e um snapshot dos componentes, das dependências, dos tokens e modos que usam e das fontes.
- Cada consumidor vê **Atualização disponível** com o resumo e quantas instâncias cada mudança afeta. **Atualizar** troca as cópias vinculadas num passo de desfazer, mantendo os ids das instâncias e todo override cujo alvo ainda existe; os overrides perdidos são listados com o motivo. **Pular esta versão** fica guardado; a próxima versão volta a avisar.
- O `lint_design` ganha `library-outdated` quando uma biblioteca carregada tem versão mais nova.
- Consideradas e não escolhidas: **ao vivo** (toda mudança salva chega na hora a todo consumidor; pode quebrar instâncias em workspaces que ninguém está olhando, sem nada para desfazer neles) e **ao vivo com opção de fixar**.

## Fora deste ADR

Bibliotecas entre peers do time (PAP-A-149: só admins e editores alteram uma biblioteca, versões como envelopes assinados), bibliotecas de outro servidor por URL e componentes de código do repositório do usuário.

## Emenda (2026-12-03): o design system viaja com a biblioteca

A biblioteca também guarda o seu design system ([ADR 0019](0019-design-system-no-workspace.md), emenda): as regras são publicadas com os componentes e tokens em cada versão, os consumidores as veem somente leitura na página Design system ao lado das regras locais, e o `get_design_system` marca a origem de cada item.

## Consequências

- Os agentes buscam e reutilizam em vez de copiar árvores; um script que redesenha uma página do guia deixa de destruir componentes (upsert por chave).
- A biblioteca é um documento como qualquer outro, então canvas, histórico, sync do time e MCP funcionam nela sem editor novo.
- `documents.kind` mexe no overview, no `list_workspaces` (bibliotecas listadas à parte) e na lógica do workspace ativo.
- A página de sistema "Bibliotecas" de cada consumidor é uma página fora da lista de páginas (como a página virtual do design system, ADR 0019); a lista de páginas e o snapshot por página precisam conhecer as duas.
