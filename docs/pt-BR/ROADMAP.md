[🇺🇸 English](../../ROADMAP.md) | 🇧🇷 Português

# Roadmap

Para onde o Paprika vai, em três horizontes. Esta página é a versão curta: cada linha aponta para o [backlog](backlog.md), que tem o escopo, as fatias e o status. As releases são feitas à mão, só com o ok do mantenedor, por isso não há datas aqui. Revisto em 2026-12-11. Os mesmos itens estão no [projeto Paprika roadmap](https://github.com/users/leonardo-moraes360/projects/1), com uma vista Roadmap.

## Agora: estabilização 1.0.x (sem breaking change)

A `v1.0.0` saiu em 2026-12-11 depois de fechar o [portão da 1.0](backlog.md#ordem-de-prioridade-portão-da-10-2026-12-09) (veja o [changelog](CHANGELOG.md)). O trabalho segue em fatias compatíveis com 1.x na [ordem de prioridade pós-1.0](backlog.md#ordem-de-prioridade-pós-10-2026-12-11), começando por um lote curto de estabilização antes das trilhas maiores do **Próximo**:

- **Continuações de paridade WASM:** bordas pontilhadas e tracejadas com raio seguindo o Chrome (PAP-A-201), e alinhamento da linha de base do texto WASM no zoom (PAP-A-202).
- **Rotação da chave de publicador com login:** `paprika lib rotate-key` pelo servidor rodando quando o chaveiro está ativo (PAP-A-212).
- **Painel "Conectar seu agente":** configurações prontas para copiar por cliente direto no app ([backlog, I](backlog.md#i-camada-de-agentes-mcp-e-cli)).

## Próximo (1.x)

- **Verificação visual adversarial:** provar com números que cada tela do app bate com a prancha aprovada, no claro e no escuro (PAP-A-150..152).
- **Fontes nos exports:** fontes como asset do workspace, `@font-face` nos exports de código, subsets embutidos no SVG e no PDF (PAP-A-154..156).
- **Chat no canvas:** um canal do workspace para pessoas e para os agentes conectados pelo MCP; sem modelo nem chave de API dentro do Paprika (PAP-A-157..159).
- **Custo de escrita:** o que sobra do custo de escrita no servidor dentro da compatibilidade 1.x (PAP-A-060).

## Depois

- **App desktop e atualizações:** o app Tauri (ADR 0017, aceito) com sidecars embutidos, atualização assinada e volta à versão anterior ([seção AH](backlog.md#ah-app-desktop-com-tauri-2026-12-03), PAP-A-161).
- **Movimento:** tokens de movimento e animações na interface do app, respeitando o movimento reduzido (PAP-A-162..164).
- **Modo time para as novidades:** chat pelo sync do time (PAP-A-160; bibliotecas já entraram no PAP-A-149).
- **Todo o resto marcado P3** no [backlog](backlog.md): pendências do overview, ergonomia do MCP, desempenho, estilo, tipografia e continuações da pixel art.

## Como esta página muda

A ordem vem da [ordem de prioridade do backlog](backlog.md#ordem-de-prioridade-pós-10-2026-12-11). Quando o backlog é repriorizado, esta página muda no mesmo pull request, e os itens do projeto são atualizados junto. Ideias e bugs entram pelas [issues](https://github.com/paprikaoss/paprika/issues/new/choose).
