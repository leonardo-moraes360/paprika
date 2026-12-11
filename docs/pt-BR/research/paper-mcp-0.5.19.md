# Estudo de MCP de agente: Paper Desktop 0.5.19

Este estudo examina a superfície de agente de uma ferramenta fechada de design como insumo para o MCP do Paprika e para o ciclo de desenho das [folhas de design](../folhas-de-design.md). O mantenedor guarda um runbook de operação completo (61 KB, com o detalhe chamada a chamada) em `paper-mcp-runbook-guia.md`.

## O que foi estudado

O binário analisado foi `paper-desktop-0.5.19x86_64.AppImage` (sha256 `60a65462…`, Electron 44.9.3, `app.asar` sha256 `ceadcb0d…`), sem assinatura.

O trabalho combinou desmontagem estática do pacote com uma sessão real em 2026-11-24 usando uma conta autenticada. O MCP local do Paper (`http://127.0.0.1:29979/mcp`) foi usado para construir telas reais: uma folha de sistema de design, uma landing page e uma tela de login, somando 604 nós e 27 tokens. Todos os números e citações vêm diretamente daquela sessão, salvo a exceção de cota descrita na seção de limites.

## O que eles fazem bem e o Paprika deveria copiar

| # | Observação no Paper | Por que importa | Paprika hoje |
|---|---------------------|-----------------|--------------|
| 1 | Todas as 41 ferramentas MCP têm anotações: 20 usam `destructiveHint`, e as demais usam `readOnlyHint` ou `consequentialHint`. | Clientes usam essas flags para pedir aprovação. Sem elas, o agente precisa adivinhar o que é seguro. | 21 de 63 ferramentas têm anotações (16 `readOnlyHint`, 2 `destructiveHint`, 1 `idempotentHint`). Outras 42 não têm nenhuma, incluindo `create_nodes`, `update_nodes`, `import_document` e `undo`. |
| 2 | As instruções do `initialize` embutem o fluxo inteiro: ler o guia, ver o resumo do documento, pedir o brief, consultar fontes, escrever um grupo visual por chamada e tirar screenshot depois de cada seção. | A orientação viaja com o servidor, então qualquer cliente MCP se comporta igual. | `get_design_guide` existe, mas o ciclo de desenho está em `AGENTS.md` e na documentação humana, sem ir nas instruções do servidor. |
| 3 | As descrições dizem "escreva incrementalmente, o usuário vê você escrever em tempo real" e nomeiam seis critérios de revisão: espaçamento, tipografia, contraste, alinhamento, ajuste ao frame e repetição. | Transforma um pedido genérico de "revise seu trabalho" em verificações concretas que o modelo consegue executar. | `lint_design` e a verificação visual cobrem a parte mecânica; a revisão pelos seis critérios ainda não está escrita. |
| 4 | Todo resultado de mutação devolve um `contentHash` por domínio (tokens, nós e outros) para que o cliente evite reenviar blocos inalterados. | Mantém sessões longas dentro do orçamento de contexto. | `get_document_outline` devolve a versão do documento, sem token de mudança por domínio. |
| 5 | As respostas dividem metadados e payload em dois content blocks, e a documentação do Paper deixa isso explícito. | Clientes do Paper erram esse formato com frequência; documentar o formato da resposta evita esse erro. | O Paprika devolve um único bloco de conteúdo. Vale manter o formato simples e documentá-lo. |
| 6 | A cota aparece como erro na própria resposta (`Weekly MCP limit reached. It resets in 3 days.`) e contabiliza screenshots, exportação e leitura de código, além de escritas. | Um agente que não controla o número de chamadas pode ficar sem cota no meio de uma tela. | O Paprika não tem cota hoje. Se uma cota for criada no futuro, documente quais ferramentas contam. |
| 7 | Nós assíncronos expõem estado (`imageGeneration.status`: `processing` para `ready` ou `error`) com aviso explícito de que screenshot e exportação não esperam a conclusão. | Evita relatos de bug do tipo "o render saiu em branco". | `import_image` e `place_reference` são síncronos hoje. Mantenha esse comportamento e registre isso na documentação. |
| 8 | A criação de tokens segue regras de ordem: tokens semânticos antes das paletas e valores menores primeiro nos tipos numéricos. | Gera sistemas consistentes e evita cores avulsas. | `set_tokens` aceita tokens em qualquer ordem. O guia de design pode recomendar essa mesma ordenação. |

## Onde o Paprika já está à frente

A mesma sessão esbarrou em limites do Paper que o Paprika não tem:

| Recurso | Paper Desktop 0.5.19 | Paprika |
|---------|----------------------|---------|
| Componentes e instâncias | Nenhuma das 41 ferramentas MCP cobre símbolos, variantes ou bibliotecas. O reuso depende de tokens e clonagem (`duplicate_nodes`, `<x-paper-clone>`), e estados como hover viram frames separados. | Tem `create_component`, `create_instance`, `detach_instance` e `detach_tokens` com overrides por instância, documentados em `docs/en-US/mcp.md`. |
| Desfazer e refazer | Sem ferramentas de undo ou redo no MCP. | Expõe `undo`, `redo` e `get_history`, e cada ferramenta de mutação vira um passo no histórico. |
| Importação de documento | Aceita apenas HTML como formato de entrada. | Tem `import_html`, `import_document` (`.paprika.json`), `import_svg` e `import_image`. |
| Controle vetorial e de layout | Sem ferramentas equivalentes de edição de caminhos ou alinhamento de layout nesta comparação. | Tem `path_info`, `edit_path`, `combine_paths`, `convert_to_path`, `round_path_corners`, `create_shape_path`, `align_nodes`, `distribute_nodes`, `wrap_nodes` e `layout.wrap`. |
| Passagem de bastão no canvas entre humano e agente | Sem fluxo de pinos ou revisão no canvas. | Tem pinos com `claim_pin`, `reply_pin`, `resolve_pin` e `wait_for_pins`. |
| Cotas de uso | Impõe uma cota semanal de MCP que cobre escritas, screenshots, exportação e leitura de código. | Sem cota de uso em servidor próprio; screenshots e exportações são gratuitos. |

## Propostas para o backlog

1. Anotar as 42 ferramentas restantes em `server/contract/mcp.json` e adicionar a coluna de anotações às duas tabelas de ferramentas MCP. Marcar `delete_*`, `archive_workspace`, `move_workspace` e `import_document` com `destructiveHint`, e marcar `show_all`, `unlock_all` e `open_workspace` com `idempotentHint` (`readOnlyHint` já está correto nas ferramentas de leitura).
2. Enviar o ciclo de desenho nas instruções do servidor retornadas pelo `initialize` (ou dentro de `get_design_guide`) para que ele não fique apenas em `AGENTS.md`: um grupo visual por chamada de `create_nodes`, um screenshot por tela, os seis critérios nomeados de revisão e a leitura mais estreita primeiro.
3. Devolver um token de mudança por domínio (`tokens`, `nodes`, `pages`) junto da versão do documento, para que o agente saiba o que mudou desde a última chamada.
4. Documentar em `docs/en-US/mcp.md` a escada de leitura estreita (`get_document_outline`, depois `find_nodes`, depois `get_nodes` apenas para os IDs necessários e depois `get_bounds`), que manteve as sessões do Paper dentro do limite de contexto.

## Limites deste estudo

Este estudo documenta uma única versão de um binário de terceiro, testada a partir de uma conta autenticada. A cota semanal de MCP dessa conta acabou antes que as últimas telas fossem construídas, portanto os números dessas telas são orçamentos planejados de design e não foram medidos diretamente. Nenhuma das observações foi revalidada em versões posteriores do Paper.
