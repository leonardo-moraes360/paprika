[🇺🇸 English](../../en-US/adr/0019-design-system.md) | 🇧🇷 Português

# ADR 0019: Um design system por workspace (regras, página virtual e `get_design_system`)

| Campo | Valor |
| --- | --- |
| Status | Aceito (decisão do mantenedor, 2026-12-03: opção A) |
| Data | 2026-12-03 |
| Backlog | PAP-A-142 (modelo e `get_design_system`), PAP-A-143 (página no canvas, UI), PAP-A-144 (lint), seção AI |

Código relevante na `main`:

- `server/internal/core/schema.go` (`DocumentSchema`: `tokens`, `modes`, `tokenMeta`, `assets`)
- `server/internal/core/component.go` e `component_props.go` (componentes e instâncias)
- `server/internal/core/lint.go` (`raw-color`, `unknown-token`)
- `server/internal/server/mcp.go` (`get_design_guide` com `topic: "styles"`)
- `packages/core` (o mesmo modelo em TypeScript)

## Contexto

A leva 4 decidiu em 2026-11-22 que o design system seria "uma página especial mais `get_design_system`", e o trabalho parou junto com o PAP-B-053..060. Ele voltou em 2026-12-03 como P1.

Um workspace na `main` já reúne várias peças de um design system, mas nenhuma dá ao agente a visão completa:

| Peça | Onde | O que um agente lê hoje |
| --- | --- | --- |
| Tokens com tipo e modos | `tokens`, `modes`, `tokenMeta` no documento | Valores pelo `get_document_outline`; `set_tokens` grava |
| Componentes, props, variantes, slots | Frames com `component: true`, instâncias com `instanceOf` | `find_nodes` e `get_nodes`; não há lista de componentes com suas props |
| Receitas de estilo | Guia do servidor (`get_design_guide {topic: "styles"}`), PAP-A-099 | O mesmo texto para todo workspace |
| Regras do workspace | Em lugar nenhum | Nada: o agente só descobre que "o botão primário usa `$accent`" por uma pessoa ou lendo as pranchas |

Desde 2026-12-03, o mantenedor mantém um único workspace chamado "Paprika" com 42 páginas (guia da marca, app, site e outras pranchas). O guia da marca é um conjunto de páginas dentro desse workspace, ao lado do app e do site.

Os workspaces já guardam tokens e componentes. O que falta é uma única chamada que diga ao agente o que existe no sistema daquele workspace, um lugar onde as pessoas possam consultá-lo e regras escritas para o lint cobrar.

## Opções

### A. Regras no documento, página virtual desenhada pelo app (escolhida)

O documento ganha um campo opcional, `designSystem`, para o que não está em nenhum outro lugar: regras escritas, ordem e agrupamento dos componentes e quais páginas guardam o sistema (caso do guia dentro do workspace "Paprika").

Quando o workspace tem tokens ou componentes, a lista de páginas mostra a entrada **Design system**. Essa entrada não tem um nó `page` no documento. O app a desenha diretamente a partir de `tokens`, `modes`, `tokenMeta`, dos componentes e de `designSystem`, então ela nunca fica desatualizada e não gera ruído no histórico nem no sync. O export do workspace leva `designSystem` como qualquer outro campo do documento.

O `get_design_system` devolve exatamente o que a página mostra.

### B. Uma página com nós gerados

O servidor mantém uma página real e regenera seus nós a cada mudança de token ou componente. Ela pode ser exportada como prancha como qualquer outra página, mas cada alteração de token reescreve centenas de nós. Isso cria ruído no histórico, no desfazer por autor, no sync do time e nos deltas do WebSocket, além de convidar pessoas a editar nós que a próxima regeneração descarta.

### C. Só uma aba no painel

Uma aba **Design system** fica ao lado de **Camadas** e **Páginas**, sem página dedicada. Exige menos trabalho, mas o sistema fica fora de vista enquanto se desenha, e uma aba estreita não tem espaço para prévias de componentes em tamanho útil.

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

Toda regra precisa ter `text`, para pessoas e agentes. O campo `check` é opcional; sem ele, a regra vale apenas como orientação escrita.

Os dois cores validam `designSystem` por meio do `DocumentSchema` em Go e TypeScript, com goldens compartilhados como hoje.

#### Tipos de checagem iniciais

| Tipo | O que valida |
| --- | --- |
| `token-only` | As props listadas precisam usar um `$token` |
| `scale` | Uma prop de comprimento precisa pertencer a um grupo de tokens, como espaçamento |
| `font` | Famílias de fonte limitadas aos tokens listados |
| `prefer-component` | Sinaliza um frame cujo nome ou papel coincide como cópia feita à mão de um componente |

### MCP

`get_design_system {workspaceId?, include?}` devolve o design system do workspace em uma única chamada:

- Tokens agrupados por tipo e coleção, com o valor de cada modo
- Componentes com chave, nome, grupo, props, variantes, slots e tamanho
- Regras
- Receitas de estilo aplicáveis
- `designSystem.version`

O parâmetro opcional `include` recorta a resposta para seções específicas (por exemplo, só `components`).

`set_design_rules` adiciona, edita ou remove regras em um único passo de desfazer, usando escritas parciais no estilo de `update_nodes`, como o resto do MCP.

As instruções do servidor orientam os agentes a chamar `get_design_system` antes de desenhar em um workspace que tenha design system, e a chamá-lo de novo sempre que `changes.tokens` ou um componente mudar (os tokens de mudança por domínio do PAP-A-027).

### Página (UI, PAP-A-143)

A página é desenhada primeiro no Paprika local com os componentes do guia da marca, e a prancha vai ao mantenedor antes do início da implementação.

Ela tem três seções:

- Tokens: amostras, escalas e tipografia.
- Componentes: prévias vivas dos másters, organizadas por grupo.
- Regras: texto da regra, um selo quando há `check` ativo e a contagem de avisos atuais do lint.

As regras são editadas no próprio lugar. Clicar em um token ou componente abre o item onde ele mora.

### Lint (PAP-A-144)

O `check` de cada regra gera um aviso do lint que nomeia a regra e o token ou componente esperado. A checagem `raw-color` continua; quando uma regra `token-only` cobre cor, o aviso dela traz o texto da regra.

## O que este ADR não decide

- Compartilhar um design system entre workspaces é papel das [bibliotecas](0007-bibliotecas-de-componentes.md). Uma biblioteca publica os componentes e tokens que este ADR organiza, e o design system não depende de bibliotecas.
- Componentes de código do repositório do usuário (linha P3 em H).

## Emenda (2026-12-03): o design system mora na biblioteca

Depois que o [ADR 0007](0007-bibliotecas-de-componentes.md) transformou a biblioteca em uma entidade própria, o mantenedor decidiu que o design system mora na biblioteca, com extras locais permitidos em cada workspace.

- Como a biblioteca é um documento, ela carrega o campo `designSystem` e exibe a página virtual como qualquer workspace. Regras, tokens e componentes são publicados juntos em cada versão da biblioteca.
- Na página **Design system** de um workspace que carrega bibliotecas, os itens herdados aparecem em modo somente leitura sob o nome e a versão de cada biblioteca, com a ação **Abrir na biblioteca**. Tokens locais, componentes locais e regras locais aparecem em seções separadas.
- O `get_design_system` devolve a soma, marcando cada token, componente e regra com `source: {libraryId, version}` ou `"local"`.
- O `set_design_rules` grava apenas regras locais em um workspace; regras herdadas mudam na biblioteca.
- O lint aplica regras herdadas e locais do mesmo jeito, e cada aviso indica de onde a regra vem.
- Um workspace que não carrega bibliotecas mantém seu próprio design system independente, como descrito acima.
- A prancha (PAP-A-143) ganha uma seção "Herdado de <biblioteca> vN", e o resto continua igual.

## Notas de implementação (PAP-A-142, 2026-12-03)

O código difere do esboço inicial acima em alguns pontos:

- O `get_design_system` calcula `version` como um hash de conteúdo de tudo o que devolve (incluindo as bibliotecas carregadas), sem guardar um contador no documento. O hash muda exatamente quando a resposta muda, sem precisar de escrita extra para mantê-lo atualizado.
- Como o servidor guarda campos de nível de documento em colunas de `documents`, o `designSystem` fica em uma nova coluna `documents.design_system` (migração Go 4), diferente do `tokenMeta` (que usa uma tabela de mapa). Bancos antigos recebem a coluna vazia, e documentos sem o campo funcionam como antes.
- `groups` e checagens `prefer-component` identificam componentes pelo id do nó; não existe uma chave de componente separada.
- As atualizações passam pela op `set_design_system` (o campo inteiro, ou `null` para remover). Assim, desfazer, histórico, desfazer por autor e delta do WebSocket (`designSystem` na mensagem de delta) funcionam como em qualquer outra op. O `set_design_rules` lê o campo atual, mescla as regras por id e grava o resultado com `set_design_system`.
- O token de mudança `tokens` cobre `designSystem` apenas quando o campo existe, para que o hash de um workspace sem design system continue igual.
- As regras herdadas vêm de `(*Store).LoadedLibraries(docID)`, método adicionado pelo trabalho das bibliotecas (PAP-A-146..147); o `get_design_system` usa esse método quando disponível. Componentes com `libraryRef` e tokens com `tokenMeta.library` levam essa biblioteca como `source`.
- O sync do time ainda não leva `designSystem` (assim como hoje não leva `tokenMeta`). Ele entra no modo time junto com as bibliotecas no PAP-A-149.

## Notas de implementação (PAP-A-143 e PAP-A-144, 2026-12-03)

### Regra de lint e avisos

O lint usa uma única regra, `design-rule`, em vez dos três códigos citados inicialmente no backlog (`off-token-color`, `off-scale-spacing`, `off-system-font`). Cada aviso carrega o `check` e o `ruleId` da regra, no formato da prancha (`ruleId`, `check`, `prop`, `value`, `source`, `text`, `suggest`). A severidade é `warning`, e tanto `lintIgnore: ["design-rule"]` quanto `ignoreRules` silenciam o aviso.

### O que passa em cada checagem

| Checagem | Valores aceitos |
| --- | --- |
| `token-only` | Qualquer `$token` e valores neutros (0, transparent, none, auto, normal) |
| `scale` | Um token da escala ou um literal igual a um dos valores dela |
| `font` | Compara a primeira família da pilha (`Inter, system-ui` passa com `font.sans = Inter`) |
| `prefer-component` | Ignora o próprio componente, suas instâncias e tudo o que estiver dentro delas |

Cópias de instância (`sourceId`) e nós de biblioteca (`libraryRef`) não são checados, para que o aviso fique no próprio componente.

### Sugestões

Ao sugerir uma substituição, o lint escolhe o token mais próximo no conjunto permitido cujo `tokenMeta.type` combina com a prop (tokens sem tipo combinam com qualquer prop):

- Cores: distância RGB
- Números: diferença absoluta
- Fontes: mesma primeira família

### Onde aparece no app e seções herdadas

O app mostra os avisos do lint em **Revisão** (painel de propriedades do documento), onde o lint já mora, em vez de no campo do próprio nó como a prancha desenhou. A página **Design system** conta os avisos locais por regra.

As partes herdadas da página **Design system** ficam vazias até o trabalho das bibliotecas carregar bibliotecas no app, embora o `lint_design` já cobre as regras herdadas no servidor.

## Consequências

- O agente faz uma única chamada em vez de ler o outline, procurar nós e adivinhar as regras do workspace.
- Os dois cores ganham um novo campo opcional no documento, e documentos sem ele funcionam como hoje. (O desenho inicial assumia que não haveria migração no SQLite, como no `tokenMeta`; o PAP-A-142 acabou adicionando a migração Go 4, como descrito acima.)
- A página virtual introduz uma vista sem nós em um app onde toda outra página é um nó. A lista de páginas, os links (PAP-A-125) e o snapshot por página (ADR 0008) precisam tratá-la dessa forma.
- Se a opção B fosse escolhida, o custo iria para o ruído no histórico e no sync, e o lint precisaria ignorar a página gerada.
