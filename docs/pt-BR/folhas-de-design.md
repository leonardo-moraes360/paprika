[🇺🇸 English](../en-US/design-boards.md) | 🇧🇷 Português

# Folhas de design

Pela regra 6 do `AGENTS.md`, toda mudança que mexe em interface é desenhada antes de ir para o código. O agente cria um frame por estado em um documento Paprika pelo MCP, confere o resultado com `lint_design` e anexa ao PR os PNGs gerados por `render_screenshot`.

Esse fluxo gera dois artefatos:

- Os PNGs em `docs/en-US/assets/boards/<TICKET>/`, commitados com a mudança para que revisores e mantenedores avaliem o visual no PR.
- O documento Paprika, que guarda os frames editáveis, os tokens e os overrides de modo no banco do servidor Paprika. Como o banco do servidor pode mudar de lugar ou ser zerado, o documento também é exportado para o git.

## O ciclo de desenho

As sessões de desenho seguem seis passos para que a folha continue revisável enquanto é construída:

1. Leia o estado atual primeiro: chame `get_document_outline`, use `find_nodes` para localizar o que já existe e busque só os IDs necessários com `get_nodes`. Nunca despeje a árvore inteira.
2. Defina o sistema antes de desenhar: configure os tokens do tema, a escala de espaçamento e a escada tipográfica com `set_tokens`.
3. Crie um grupo visual por chamada de `create_nodes` (um cabeçalho, uma linha ou um card). Assim, quem acompanha vê a tela tomar forma aos poucos e qualquer erro fica restrito a esse grupo.
4. Valide cada grupo na hora: rode `render_screenshot`, depois `lint_design`, e registre um veredito de uma linha sobre espaçamento, tipografia, contraste, alinhamento, ajuste ao frame e repetição. Corrija os problemas antes de seguir.
5. Reaproveite o que já existe: use `duplicate_nodes` para elementos repetidos, componentes e instâncias para estados e `align_nodes`/`distribute_nodes` em vez de posicionar coordenadas na mão.
6. Feche o trabalho: nomeie os frames, exporte o documento (abaixo) e salve os PNGs em `docs/en-US/assets/boards/<TICKET>/` sempre que a mudança mexer em uma interface que o usuário vai julgar.

Esses passos vêm de operar de ponta a ponta o MCP de agente de um concorrente. Veja a comparação e o que o Paprika deveria adotar no [estudo de MCP de agente](research/paper-mcp-0.5.19.md).

## Guardar o documento no repositório

Exporte o documento das folhas para `docs/en-US/design/boards.paprika.json`, do mesmo jeito que a landing page guarda `apps/site/design/landing.paprika.json`:

```bash
# depois de desenhar as folhas (o servidor as tem em <db>)
server/bin/paprika export --db <db> -o docs/en-US/design/boards.paprika.json

# depois de um reset: traz de volta para um servidor limpo e refaz os screenshots a partir dele
server/bin/paprika import docs/en-US/design/boards.paprika.json --db <db> --replace
```

Commite o arquivo exportado na mesma mudança que desenhou as folhas ou em um commit `chore:` logo depois. Faça um commit por atualização para que o `git log` registre a evolução de cada tela, como uma pilha de desfazer.

## Por que isso existe

Em 2026-11-22, o servidor em `127.0.0.1:4777` saiu do `paprika serve` rodando no host e passou para a pilha do compose com um volume novo. O documento com a página `Interfaces` (que reunia a folha de componentes do PAP-B-030, a folha do painel de time do PAP-B-034 e uma folha do PAP-B-026 desenhada minutos antes) sumiu do `list_workspaces`, e as folhas precisaram ser redesenhadas pelos scripts de desenho. Os PNGs ficaram salvos, mas a fonte editável se perdeu.

O JSON commitado é uma cópia de recuperação; os agentes continuam desenhando no servidor Paprika que o ticket apontar. Com a exportação, perder esse servidor custa apenas recarregar o arquivo em vez de redesenhar as folhas. Hoje o repositório guarda a folha de ações destrutivas do PAP-B-026, que foi a única ainda disponível. As folhas perdidas ficam registradas nos PNGs e nos ADRs que saíram delas.
