[🇺🇸 English](../../ROADMAP.md) | 🇧🇷 Português

# Roadmap

Para onde o Paprika vai, em três horizontes. Esta página é a versão curta: cada linha aponta para o [backlog](backlog.md), que tem o escopo, as fatias e o status. As releases são feitas à mão, só com o ok do mantenedor, por isso não há datas aqui. Revisto em 2026-12-03, depois da v0.4.0. Os mesmos itens estão no [projeto Paprika roadmap](https://github.com/users/leonardo-moraes360/projects/1), com uma vista Roadmap.

## Agora

- **Conectar seu agente:** um painel com configurações prontas para cada cliente MCP ([backlog, I](backlog.md#i-camada-de-agentes-mcp-e-cli)).
- **Design system no canvas:** uma página por workspace com tokens, componentes, receitas e regras, e `get_design_system` para os agentes (PAP-A-142, PAP-A-143).
- **Bibliotecas de componentes entre workspaces:** publicar uma biblioteca com versões uma vez e reutilizá-la como cópia vinculada em qualquer workspace (PAP-A-145..147).

## Próximo

- **Verificação visual adversarial:** provar com números que cada tela do app bate com a prancha aprovada, no claro e no escuro (PAP-A-150..152).
- **Fontes nos exports:** fontes como asset do workspace, `@font-face` nos exports de código, subsets embutidos no SVG e no PDF (PAP-A-154..156).
- **Chat no canvas:** um canal do workspace para pessoas e para os agentes conectados pelo MCP; sem modelo nem chave de API dentro do Paprika (PAP-A-157..159).
- **Paridade de render e custo de escrita:** DOM × vello em zoom fracionário (PAP-A-105) e o que sobra do custo de escrita no servidor (PAP-A-060).

## Depois

- **App desktop e atualizações:** decidir o ADR 0017, depois o app Tauri com atualização assinada e volta à versão anterior ([seção AH](backlog.md#ah-app-desktop-com-tauri-2026-12-03), PAP-A-161).
- **Movimento:** tokens de movimento e animações na interface do app, respeitando o movimento reduzido (PAP-A-162..164).
- **Modo time para as novidades:** bibliotecas e chat pelo sync do time (PAP-A-149, PAP-A-160).
- **Comunidade e federação:** compartilhar bibliotecas além da sua instância: segui-las pelo ActivityPub e achá-las no Explorar por gossip P2P, cada versão um pacote assinado ([ADR 0020](adr/0020-comunidade-e-federacao.md), proposto; [seção AJ](backlog.md#aj-comunidade-e-federação-2026-12-04), PAP-A-165..176).
- **Todo o resto marcado P3** no [backlog](backlog.md): pendências do overview, ergonomia do MCP, desempenho, estilo, tipografia e continuações da pixel art.

## Como esta página muda

A ordem vem da [ordem de prioridade do backlog](backlog.md#ordem-de-prioridade-revista-em-2026-12-03). Quando o backlog é repriorizado, esta página muda no mesmo pull request, e os itens do projeto são atualizados junto. Ideias e bugs entram pelas [issues](https://github.com/leonardo-moraes360/paprika/issues/new/choose).
