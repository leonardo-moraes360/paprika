[🇺🇸 English](../../en-US/adr/0007-component-libraries.md) | 🇧🇷 Português

# ADR 0007: Bibliotecas de componentes entre workspaces (versões publicadas, cópias vinculadas)

- **Status:** Proposto. O modelo de cópia vinculada foi decidido pelo mantenedor em 2026-11-25; de onde sai a biblioteca está em aberto (ver Opções).
- **Data:** 2026-12-03 (proposta de 2026-11-25, revista contra a `main` depois da união dos workspaces)
- **Backlog:** PAP-A-145 (este ADR), PAP-A-146 (publicar e buscar), PAP-A-147 (usar e atualizar), PAP-A-148 (UI), PAP-A-149 (modo time), seção AI
- **Código hoje:** `server/internal/core/component.go`, `component_props.go` (componentes, instâncias, props, overrides), `server/internal/server/store.go` (nós por documento no SQLite), `server/internal/server/migrations/` (goose, ADR 0014)
- **Relacionados:** [ADR 0019](0019-design-system-no-workspace.md) (design system de um workspace), [ADR 0018](0018-papeis-no-time.md) (papéis)

## Contexto

Um componente só existe dentro de um documento: um frame com `component: true`, e instâncias são frames com `instanceOf: "<id local>"`, filhos copiados com `sourceId` e `overrides` por id de origem. O `create_instance` só encontra componente no mesmo documento; não há tabela de biblioteca, versão ou vínculo.

O desenho da nova interface do app, em novembro, mostrou o custo: 39 componentes e cerca de 1.000 instâncias em 28 pranchas foram copiados do guia da marca por script; nada ligava a cópia à origem, rodar o script de novo trocava os ids das instâncias, dependências aninhadas (Botão dentro de Tecla) foram resolvidas à mão e redesenhar uma página do guia apagou 14 componentes, porque não existe upsert.

Duas decisões já valem:

1. **2026-11-25, cópia vinculada.** O consumidor guarda uma cópia somente leitura de cada componente usado e as instâncias mantêm `instanceOf` local, no lugar do `instanceOf` remoto `{library, version, componentId}` de 2026-11-22. Render, export, histórico, sync do time e WASM não mudam, e o `.paprika.json` exportado continua autossuficiente.
2. **2026-12-03, um workspace só.** O mantenedor juntou os oito workspaces num só, "Paprika" (42 páginas). O guia da marca agora é um conjunto de páginas dentro dele.

O segundo fato reabre a pergunta que a proposta de 2026-11-25 deixou sem resposta: de onde uma biblioteca é publicada.

## Opções para a origem da biblioteca

### A. Páginas escolhidas de um workspace (recomendada)

A biblioteca é uma entidade com nome e origem: um workspace mais as páginas que guardam os componentes dela. Todo `component: true` dessas páginas entra, menos os marcados `libraryHidden: true`. O guia da marca vira a biblioteca "Marca Paprika" sem separar o workspace "Paprika", e os rascunhos das outras páginas ficam de fora. Um workspace pode ser origem de mais de uma biblioteca (marca, ícones).

### B. Um workspace de origem próprio (a recomendação de 2026-11-25)

Uma biblioteca por workspace, e tudo nele com `component: true` é publicado. Simples de explicar, mas o guia teria que voltar a ser um workspace separado, desfazendo a união de hoje.

### C. Cada workspace publica a si mesmo

Sem entidade de biblioteca: qualquer workspace pode ser vinculado a outro e expõe todos os seus componentes. Não pede configuração, mas rascunhos e peças internas vazam para todo consumidor, e o workspace "Paprika" publicaria o trabalho em andamento do app ao lado dos componentes da marca.

## Modelo (com A)

- **Biblioteca:** `id`, nome, descrição, workspace de origem, páginas de origem.
- **Chave do componente:** o id do nó na origem. É estável entre versões, então renomear ou mover o componente mantém o vínculo.
- **Versão:** inteiro crescente, imutável, com notas e um resumo (componentes adicionados, alterados, removidos; tokens alterados). Guarda um snapshot: as subárvores dos componentes, todo componente de que eles dependem, os tokens e modos que usam e as fontes. Publicar não muda nada nos consumidores.
- **Vínculo:** um workspace ligado a uma biblioteca numa versão. Criado no primeiro uso de um componente dela, ou à mão.
- **Cópia vinculada:** no consumidor, os componentes usados moram numa página de sistema "Bibliotecas" (fora da lista normal de páginas) com `libraryRef: {libraryId, key, version}`. Somente leitura: editar devolve "edite em <biblioteca> (<workspace>)". As instâncias apontam para ela com `instanceOf` local, então props, variantes, slots, overrides e instâncias aninhadas funcionam como hoje. As dependências vêm junto sozinhas.
- **Atualização:** uma versão nova mostra "atualização disponível" com o resumo e quantas instâncias cada mudança afeta. Aceitar troca as cópias vinculadas num passo de desfazer, mantendo os ids das instâncias e todo override cujo alvo ainda existe; os overrides perdidos são listados com o motivo. Um componente removido na origem fica no consumidor marcado "removido da biblioteca"; nenhuma instância quebra. Pular uma versão fica guardado; a próxima volta a avisar.
- **Tokens:** os tokens que os componentes usam entram no consumidor como tokens vinculados (`tokenMeta.library`), somente leitura. Um nome igual com outro valor faz o vínculo falhar listando os conflitos; o agente escolhe `onConflict: "prefix"` (`marca/color.accent`) ou `"keep-local"`.
- **Desvincular:** remove o vínculo e destaca as instâncias, com confirmação em dois passos, como excluir um workspace.
- **Dentro do mesmo workspace:** uma biblioteca cuja origem é o próprio workspace não precisa de cópia; `create_instance {libraryId, key}` resolve para o máster local. É o caso comum do mantenedor hoje.

## Armazenamento

Uma migração goose (ADR 0014) cria `libraries`, `library_pages`, `library_versions`, `library_components` com índice FTS5 (`library_components_fts`; o FTS5 existe no `modernc.org/sqlite` v1.63.0, testado), `library_thumbs` e `library_links`. Nenhuma coluna existente muda. As cópias vinculadas são linhas comuns em `nodes`, então o export do consumidor continua autossuficiente. Excluir um workspace de origem com consumidores devolve 409 com a lista; arquivar continua permitido.

## MCP

| Ferramenta | Entrada | Devolve |
| --- | --- | --- |
| `search_components` (nova) | `query`, `libraryIds?`, `includeLocal` (padrão true), `props?`, `limit` | componentes por relevância: biblioteca, chave, nome, descrição, props e variantes, tamanho, URL da miniatura, se está vinculado aqui, nº de instâncias |
| `get_component` (nova) | `libraryId`, `key`, `version?` | especificação completa: árvore resumida, props, slots, tokens usados, dependências, notas de uso, miniatura |
| `list_libraries` (nova) | `query?` | bibliotecas, versão mais recente, nº de componentes, origem, vínculo com o workspace atual |
| `create_library` (nova) | `name`, `description`, `workspaceId`, `pages` | a biblioteca, ainda sem versão |
| `publish_library` (nova) | `libraryId`, `notes`, `dryRun?` | versão e resumo; `dryRun` lista frames com nome de componente que não são componentes |
| `get_library_updates` (nova) | `workspaceId?` | por vínculo: versão atual e nova, resumo, instâncias afetadas |
| `update_library` (nova) | `libraryId`, `version?` ou `skip: true`, `onConflict?` | o que foi trocado, overrides perdidos com motivo, o passo de histórico |
| `create_instance` (estendida) | `libraryId` + `key` no lugar de `componentId` | igual a hoje; cria o vínculo e a cópia se faltarem |
| `create_component` (estendida) | `libraryId`, `key?` | cria o componente numa página de origem; com uma `key` que já existe, atualiza no lugar (upsert), mantendo ids e instâncias |

Nenhuma troca o workspace ativo. Desvincular fica no `apply_ops` com confirmação em dois passos. O guia ganha três regras: buscar antes de desenhar um controle, criar o que falta na biblioteca e avisar a pessoa, nunca copiar a árvore de um componente de biblioteca. O `lint_design` ganha `library-duplicate` e `library-outdated`.

## Interface (PAP-A-148)

Seis frames, claro e escuro, foram desenhados em 2026-11-25 (filtro do overview, painel Biblioteca, instância de biblioteca em Propriedades, diálogo de publicar, atualização disponível, gerenciar bibliotecas) e esperam a aprovação do mantenedor. Eles são redesenhados com os componentes do guia onde a opção A os muda (escolher as páginas de origem ao criar uma biblioteca).

## Fora deste ADR

Bibliotecas entre peers do time (PAP-A-149: versões como blobs, assinatura de quem publicou, só admins e editores publicam), bibliotecas de outro servidor por URL e componentes de código do repositório do usuário.

## Consequências

- Os agentes buscam e reutilizam em vez de copiar árvores; um script que redesenha uma página do guia deixa de destruir componentes (upsert por chave).
- Um consumidor só muda quando aceita uma atualização, e toda atualização pode ser desfeita.
- Os snapshots custam algumas centenas de KB por versão para um guia de 40 componentes; se crescer, guardar diferenças entre versões.
- A página de sistema "Bibliotecas" é a segunda página que não é uma página comum (depois da página virtual do design system, ADR 0019); a lista de páginas e o snapshot por página precisam conhecer as duas.
