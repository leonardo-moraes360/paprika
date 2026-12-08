[🇺🇸 English](../../ROADMAP.md) | 🇧🇷 Português

# Roadmap

Para onde o Paprika vai, em três horizontes. Esta página é a versão curta: cada linha aponta para o [backlog](backlog.md), que tem o escopo, as fatias e o status. As releases são feitas à mão, só com o ok do mantenedor, por isso não há datas aqui. Revisto em 2026-12-04. Os mesmos itens estão no [projeto Paprika roadmap](https://github.com/users/leonardo-moraes360/projects/1), com uma vista Roadmap.

## Agora

- **Conectar seu agente:** um painel com configurações prontas para cada cliente MCP ([backlog, I](backlog.md#i-camada-de-agentes-mcp-e-cli)).
- **Design system no canvas:** uma página por workspace com tokens, componentes, receitas e regras, e `get_design_system` para os agentes (PAP-A-142, PAP-A-143).
- **Bibliotecas de componentes entre workspaces:** publicar uma biblioteca com versões uma vez e reutilizá-la como cópia vinculada em qualquer workspace (PAP-A-145..147).
- **Fechar a brecha de acesso:** uma credencial em toda superfície HTTP, não só no `/mcp`, e nenhuma porta exposta sem ela ([ADR 0021](adr/0021-conta-chaves-backups.md), proposto; [seção AK](backlog.md#ak-conta-acesso-criptografia-e-backups-2026-12-04), PAP-A-178).

## Próximo

- **Verificação visual adversarial:** provar com números que cada tela do app bate com a prancha aprovada, no claro e no escuro (PAP-A-150..152).
- **Fontes nos exports:** fontes como asset do workspace, `@font-face` nos exports de código, subsets embutidos no SVG e no PDF (PAP-A-154..156).
- **Chat no canvas:** um canal do workspace para pessoas e para os agentes conectados pelo MCP; sem modelo nem chave de API dentro do Paprika (PAP-A-157..159).
- **Paridade de render e custo de escrita:** DOM × vello em zoom fracionário (PAP-A-105) e o que sobra do custo de escrita no servidor (PAP-A-060).
- **Backups cifrados, perfil e login:** `paprika backup` e `restore` com age para uma pasta ou S3, restaurados com a sua senha ou um código de recuperação; a troca do driver do SQLite; um perfil com login, códigos de recuperação, tokens por agente e um painel de configurações (PAP-A-179..185).

## Depois

- **App desktop e atualizações:** decidir o ADR 0017, depois o app Tauri com atualização assinada e volta à versão anterior ([seção AH](backlog.md#ah-app-desktop-com-tauri-2026-12-03), PAP-A-161).
- **Movimento:** tokens de movimento e animações na interface do app, respeitando o movimento reduzido (PAP-A-162..164).
- **Modo time para as novidades:** bibliotecas e chat pelo sync do time (PAP-A-149, PAP-A-160).
- **Comunidade e federação, as telas:** pacotes, federação, Explorar e suas ferramentas MCP saem na 0.7.0 pela CLI, opt-in ([ADR 0020](adr/0020-comunidade-e-federacao.md), aceito; [seção AJ](backlog.md#aj-comunidade-e-federação-2026-12-04)); faltam as telas de federação e do Explorar no app (com o consentimento) e a política de conteúdo (PAP-A-173, PAP-A-174, PAP-A-176).
- **Criptografia em repouso:** banco e pasta do time cifrados, a migração das imagens antigas, TOTP opt-in e "Lembrar neste computador" no app desktop (PAP-A-186..189).
- **Todo o resto marcado P3** no [backlog](backlog.md): pendências do overview, ergonomia do MCP, desempenho, estilo, tipografia e continuações da pixel art.

## Como esta página muda

A ordem vem da [ordem de prioridade do backlog](backlog.md#ordem-de-prioridade-revista-em-2026-12-03). Quando o backlog é repriorizado, esta página muda no mesmo pull request, e os itens do projeto são atualizados junto. Ideias e bugs entram pelas [issues](https://github.com/leonardo-moraes360/paprika/issues/new/choose).
