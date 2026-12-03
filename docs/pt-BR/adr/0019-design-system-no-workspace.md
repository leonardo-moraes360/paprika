[🇺🇸 English](../../en-US/adr/0019-design-system.md) | 🇧🇷 Português

# ADR 0019: Um design system por workspace (regras, página virtual e `get_design_system`)

- **Status:** Aceito (decisão do mantenedor, 2026-12-03: opção A)
- **Data:** 2026-12-03
- **Backlog:** PAP-A-142 (modelo e `get_design_system`), PAP-A-143 (página no canvas, UI), PAP-A-144 (lint), seção AI
- **Código hoje:** `server/internal/core/schema.go` (`DocumentSchema`: `tokens`, `modes`, `tokenMeta`, `assets`), `server/internal/core/component.go` e `component_props.go` (componentes e instâncias), `server/internal/core/lint.go` (`raw-color`, `unknown-token`), `server/internal/server/mcp.go` (`get_design_guide` com `topic: "styles"`), `packages/core` (o mesmo modelo em TypeScript)

## Contexto

A leva 4 decidiu (2026-11-22) que o design system é "uma página especial mais `get_design_system`", e o trabalho parou junto com o PAP-B-053..060. Voltou em 2026-12-03 como P1.

O que um workspace já tem, na `main`:

| Peça | Onde | O que um agente lê hoje |
| --- | --- | --- |
| Tokens com tipo e modos | `tokens`, `modes`, `tokenMeta` no documento | valores pelo `get_document_outline`; `set_tokens` grava |
| Componentes, props, variantes, slots | frames com `component: true`, instâncias com `instanceOf` | `find_nodes`, `get_nodes`; não há lista de componentes com suas props |
| Receitas de estilo | o guia do servidor (`get_design_guide {topic: "styles"}`), PAP-A-099 | o mesmo texto para todo workspace |
| Regras do workspace | em lugar nenhum | nada: o agente só sabe que "o botão primário usa `$accent`" por uma pessoa ou pelas pranchas |

Desde 2026-12-03 o mantenedor usa um workspace só, "Paprika", com 42 páginas (guia da marca, app, site e outros). O guia da marca é um conjunto de páginas, não um workspace próprio.

Então o que falta não é guardar tokens ou componentes: é **uma chamada que diz ao agente qual é o sistema deste workspace**, um lugar onde as pessoas o vejam e regras escritas para o lint cobrar.

## Opções

### A. Regras no documento, página virtual desenhada pelo app (escolhida)

- O documento ganha um campo opcional, `designSystem`, com o que não está em nenhum outro lugar: regras escritas, a ordem e os grupos dos componentes e quais páginas guardam o sistema (para o guia dentro do workspace "Paprika").
- A lista de páginas mostra uma entrada **Design system** quando o workspace tem tokens ou componentes. Ela não é um nó `page`: o app a desenha a partir de `tokens`, `modes`, `tokenMeta`, dos componentes e de `designSystem`. Nunca fica desatualizada, não custa nada no histórico nem no sync, e o export do workspace leva o campo como qualquer outro.
- `get_design_system` lê exatamente o que a página mostra.

### B. Uma página com nós gerados

O servidor mantém uma página real e regenera os nós dela a cada mudança de token ou componente. Dá para exportar como prancha, mas cada mudança de token reescreve centenas de nós: ruído no histórico, no desfazer por autor, no sync do time e no delta do WebSocket. E convida as pessoas a editar nós que a próxima regeneração joga fora.

### C. Só uma aba no painel

Uma aba **Design system** ao lado de Camadas e Páginas, sem página. É o menor trabalho, mas o sistema fica fora de vista enquanto se desenha, e a aba não tem espaço para prévias de componentes num tamanho útil.

## Desenho da opção A

### Documento

```jsonc
"designSystem": {
  "version": 7,                       // sobe a cada escrita em tokens, componentes ou neste campo
  "pages": ["pg_guide_01", "pg_guide_07"],  // opcional: páginas que guardam os componentes do sistema
  "groups": [{ "name": "Botões", "components": ["btn-primary", "btn-ghost"] }],
  "rules": [
    {
      "id": "r1",
      "text": "Ações primárias usam o Botão primário; um por tela.",
      "check": { "kind": "prefer-component", "component": "btn-primary", "match": "button" }
    },
    { "id": "r2", "text": "Cores vêm dos tokens.", "check": { "kind": "token-only", "props": ["fill", "stroke", "color"] } }
  ]
}
```

- `text` sempre existe, para pessoas e agentes. `check` é opcional; sem ele a regra é só orientação.
- Tipos de checagem no primeiro corte: `token-only` (as props listadas precisam ser `$token`), `scale` (uma prop de comprimento precisa ser de um grupo de tokens, como espaçamento), `font` (famílias limitadas aos tokens listados), `prefer-component` (um frame cujo nome ou papel bate é uma cópia feita à mão de um componente).
- Os dois cores validam o campo (`DocumentSchema` em Go e TypeScript, goldens compartilhados como hoje).

### MCP

- `get_design_system {workspaceId?, include?}` devolve numa chamada: tokens por tipo e coleção com o valor de cada modo, componentes com chave, nome, grupo, props, variantes, slots e tamanho, as regras, as receitas que se aplicam e `designSystem.version`. `include` corta a resposta (por exemplo, só `components`).
- `set_design_rules` adiciona, edita ou remove regras num passo de desfazer, com escritas parciais como o resto do MCP.
- As instruções do servidor dizem: chame `get_design_system` antes de desenhar num workspace que tem um, e de novo quando `changes.tokens` ou um componente mudar (os tokens de mudança por domínio do PAP-A-027).

### Página (UI, PAP-A-143)

Desenhada antes no Paprika local com os componentes do guia. Três seções: tokens (amostras, escalas, tipografia), componentes (prévias vivas dos másters, agrupadas), regras (texto, com selo quando há checagem e a contagem de avisos atuais do lint). As regras são editadas no lugar; tokens e componentes abrem onde moram. A prancha vai ao mantenedor antes de qualquer código.

### Lint (PAP-A-144)

O `check` de cada regra vira um aviso do lint que nomeia a regra e o token ou componente certo. O `raw-color` continua; quando uma regra `token-only` cobre cor, o aviso dele traz o texto da regra.

## O que este ADR não decide

- Compartilhar um sistema entre workspaces: isso são as [bibliotecas](0007-bibliotecas-de-componentes.md). Uma biblioteca publica os componentes e tokens que este ADR organiza; o design system não depende de bibliotecas.
- Componentes de código do repositório do usuário (linha P3 em H).

## Emenda (2026-12-03): o design system mora na biblioteca

Decidido pelo mantenedor depois que o [ADR 0007](0007-bibliotecas-de-componentes.md) fez da biblioteca uma entidade própria: **o design system mora na biblioteca, com extras locais em cada workspace.**

- A biblioteca é um documento, então leva o campo `designSystem` e mostra a página virtual como qualquer workspace. Regras, tokens e componentes são publicados juntos em cada versão da biblioteca.
- Um workspace que carrega bibliotecas mostra, na página Design system, o que herdou de cada biblioteca (somente leitura, com nome e versão da biblioteca e **Abrir na biblioteca**) e, separado, o que é só dele: tokens, componentes e regras locais.
- O `get_design_system` devolve a soma, com `source: {libraryId, version}` ou `"local"` em cada token, componente e regra. O `set_design_rules` grava só regras locais num workspace; as herdadas mudam na biblioteca.
- O lint aplica as regras herdadas e as locais do mesmo jeito, e os avisos dizem de onde a regra vem.
- Um workspace que não carrega biblioteca continua com um design system próprio, como descrito acima.
- A prancha (PAP-A-143) ganha uma seção "Herdado de <biblioteca> vN"; o resto continua.

## Notas de implementação (PAP-A-142, 2026-12-03)

Onde o código difere do esboço acima, e por quê:

- **`version` é um hash do conteúdo, não um contador.** O `get_design_system` devolve um hash de tudo o que devolve (e das bibliotecas carregadas), então ele muda exatamente quando a resposta muda, sem escrita para mantê-lo. O documento não guarda versão.
- **O armazenamento precisa de uma migração.** O servidor guarda os campos de nível de documento em colunas de `documents`, então o `designSystem` mora numa coluna nova `documents.design_system` (migração Go 4), e não numa tabela de mapa como o `tokenMeta`. Bancos antigos ganham a coluna vazia; documento sem o campo funciona como antes.
- **Componentes são nomeados pelo id do nó** em `groups` e nas checagens `prefer-component`; não há uma chave de componente separada.
- **A op é `set_design_system`** (o campo inteiro, `null` remove), então desfazer, histórico, delta do WebSocket (`designSystem` na mensagem de delta) e desfazer por autor funcionam como em qualquer outra op. O `set_design_rules` lê o campo atual, mescla as regras por id e grava com essa op.
- **O token de mudança `tokens` também cobre o `designSystem`** (só quando o campo existe, para o hash de um workspace sem ele não mudar).
- **Regras herdadas** vêm de `(*Store).LoadedLibraries(docID)`, o método que o trabalho das bibliotecas (PAP-A-146..147) adiciona; o `get_design_system` usa quando ele existe. Componentes com `libraryRef` e tokens com `tokenMeta.library` levam essa biblioteca como `source`.
- **Ainda não:** o sync do time não leva o `designSystem` (como hoje não leva o `tokenMeta`); ele entra no modo time junto com as bibliotecas (PAP-A-149).

## Notas de implementação (PAP-A-143 e PAP-A-144, 2026-12-03)

- **Uma regra de lint, `design-rule`,** em vez dos códigos `off-token-color`, `off-scale-spacing` e `off-system-font` que o backlog citava: o aviso leva o `check` e o `ruleId` da regra, então um código cobre todas as checagens e o formato é o da prancha (`ruleId`, `check`, `prop`, `value`, `source`, `text`, `suggest`). Severidade `warning`; `lintIgnore: ["design-rule"]` e `ignoreRules` silenciam.
- **O que passa:** `token-only` aceita um `$token` e valores neutros (0, transparent, none, auto, normal); `scale` aceita um token da escala ou um literal igual a um dos valores dela; `font` compara a primeira família da pilha (`Inter, system-ui` passa com `font.sans = Inter`); `prefer-component` ignora o componente, as instâncias dele e o que estiver dentro delas. Cópias de instância (`sourceId`) e nós de biblioteca (`libraryRef`) não são checados: o aviso fica no componente.
- **A sugestão** é o token mais próximo do conjunto permitido cujo `tokenMeta.type` combina com a prop (token sem tipo combina com qualquer uma): distância RGB para cores, diferença absoluta para números, mesma primeira família para fontes.
- **Onde o app mostra:** na Revisão (painel de propriedades do documento), não no campo do próprio nó como a prancha desenhou, porque a Revisão é onde o lint já mora; a página Design system conta os avisos locais por regra.
- **As partes herdadas da página** ficam vazias até as bibliotecas serem carregadas no app; o `lint_design` já cobra as regras herdadas no servidor.

## Consequências

- O agente ganha uma chamada no lugar de ler o outline, procurar nós e adivinhar as regras.
- Um campo opcional novo no documento, nos dois cores; documentos sem ele funcionam como hoje. Sem migração do SQLite: o campo viaja no documento como o `tokenMeta`.
- A página virtual é nova no app (toda outra página é um nó). A lista de páginas, os links (PAP-A-125) e o snapshot por página (ADR 0008) precisam tratá-la como uma vista sem nós.
- Se a escolha for B, o custo vai para o ruído no histórico e no sync, e o lint precisa ignorar a página gerada.
