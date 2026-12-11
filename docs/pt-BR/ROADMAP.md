[🇺🇸 English](../../ROADMAP.md) | 🇧🇷 Português

# Roadmap

Para onde o Paprika vai, em três horizontes. Esta página é a versão curta: cada linha aponta para o [backlog](backlog.md), que tem o escopo, as fatias e o status. As releases são feitas à mão, só com o ok do mantenedor, por isso não há datas aqui. Revisto em 2026-12-11. Os mesmos itens estão no [projeto Paprika roadmap](https://github.com/users/leonardo-moraes360/projects/1), com uma vista Roadmap.

## Agora: lançar a 1.0

As features pararam em 2026-12-09 até a 1.0 (decisão do mantenedor). O [portão da 1.0](backlog.md#ordem-de-prioridade-portão-da-10-2026-12-09) fechou em 2026-12-11, com todos os itens abaixo feitos; o que mudou está no [changelog](CHANGELOG.md). As features voltam pelo **Próximo** quando a 1.0 sair. O portão era:

- **Paridade de renderização:** os canvas acelerados batem com a referência em CPU numa GPU real (PAP-A-196), e DOM × vello batem em zoom fracionário (PAP-A-105).
- **Bugs que doem hoje:** a primeira configuração do login pela imagem Docker (PAP-A-197) e os passos do histórico que sobram depois de reimportar (PAP-A-056).
- **O contrato do MCP, de uma vez:** as limpezas guardadas para a próxima versão incompatível entram antes da 1.0, com uma política de estabilidade para a 1.x (PAP-A-204..209, [backlog, Q](backlog.md#q-do-log-de-feedback-dos-agentes-2026-11-22)).
- **CI confiável:** os E2E instáveis corrigidos (PAP-A-198, PAP-A-092).
- **Decisões no papel:** ADR 0021 aceito (PAP-A-177), e a falha que ele achou: a chave de publicador no keystore e no backup (PAP-A-211).
- **Alcance:** dá para desligar os atalhos de uma letra (WCAG 2.1.4, PAP-A-199), e uma imagem arm64 (PAP-A-200).

## Próximo (depois da 1.0)

- **Verificação visual adversarial:** provar com números que cada tela do app bate com a prancha aprovada, no claro e no escuro (PAP-A-150..152).
- **Fontes nos exports:** fontes como asset do workspace, `@font-face` nos exports de código, subsets embutidos no SVG e no PDF (PAP-A-154..156).
- **Chat no canvas:** um canal do workspace para pessoas e para os agentes conectados pelo MCP; sem modelo nem chave de API dentro do Paprika (PAP-A-157..159).
- **Custo de escrita:** o que sobra do custo de escrita no servidor (PAP-A-060).

## Depois

- **App desktop e atualizações:** o app Tauri (ADR 0017, aceito) com atualização assinada e volta à versão anterior ([seção AH](backlog.md#ah-app-desktop-com-tauri-2026-12-03), PAP-A-161).
- **Movimento:** tokens de movimento e animações na interface do app, respeitando o movimento reduzido (PAP-A-162..164).
- **Modo time para as novidades:** bibliotecas e chat pelo sync do time (PAP-A-149, PAP-A-160).
- **Todo o resto marcado P3** no [backlog](backlog.md): pendências do overview, ergonomia do MCP, desempenho, estilo, tipografia e continuações da pixel art.

## Como esta página muda

A ordem vem da [ordem de prioridade do backlog](backlog.md#ordem-de-prioridade-portão-da-10-2026-12-09). Quando o backlog é repriorizado, esta página muda no mesmo pull request, e os itens do projeto são atualizados junto. Ideias e bugs entram pelas [issues](https://github.com/leonardo-moraes360/paprika/issues/new/choose).
