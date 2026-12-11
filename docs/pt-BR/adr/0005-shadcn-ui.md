[🇺🇸 English](../../en-US/adr/0005-shadcn-ui.md) | 🇧🇷 Português

# ADR 0005: componentes shadcn sobre o tema fechado do Paprika

> Nota (2026-11): o `web-legacy`, app descrito neste ADR, foi substituído pelo `apps/web` e removido da árvore. Os caminhos `web-legacy/...` abaixo são históricos e não existem mais.

| Campo | Valor |
|---|---|
| Status | Substituído pelo [ADR 0009](0009-app-web-tanstack-ui-sdk.md) (2026-11-29) |
| Data | 2026-11-22 |
| Emenda | [ADR 0003: Tailwind CSS na interface do app do canvas](0003-tailwind-css.md) (mantém as restrições e define como uma biblioteca de componentes funciona dentro delas) |
| Código | `web-legacy/src/components/ui/` (primitivos), `web-legacy/src/styles.css` (aliases semânticos), `web-legacy/src/lib/cn.ts`, `web-legacy/components.json`, galeria em `/ui` (`web-legacy/src/UiGallery.tsx`) |
| Board | [`docs/en-US/assets/boards/PAP-B-030`](../../en-US/assets/boards/PAP-B-030) (desenhado no Paprika antes de instalar qualquer dependência) |

## Contexto

Em 2026-11-22, o item "migrar para componentes shadcn" do backlog foi antecipado da leva 4 para a leva 3. Nove tickets de UI já estavam na fila, e um ticket único que migrasse tudo entraria em conflito com todos eles. A migração foi dividida em cinco tickets:

- PAP-B-030: fundação (este ADR)
- PAP-B-031: overview e diálogos
- PAP-B-032: inspector
- PAP-B-033: shell, toolbar, camadas e páginas
- PAP-B-034: painel de time e lista de agentes

Os tickets já em andamento continuam usando `src/ui.ts` e migram para os primitivos depois que o PAP-B-030 entrar.

Duas restrições do ADR 0003 impedem uma instalação padrão do shadcn:

- Sem Preflight: os componentes do shadcn presumem o Preflight do Tailwind, que zera margens, aplica `border: 0 solid` em todos os elementos, deixa o fundo de `button` transparente e renderiza `svg` como bloco. O Paprika desativa o Preflight porque o documento sob `.world` precisa renderizar com os padrões do navegador, igual ao export HTML e ao `render_screenshot`.
- Tema fechado: os nomes da marca em `styles.css` já carregam o significado do Paprika. `text-muted` é uma cor de texto (`#a6acc4`) e `bg-accent` é o vermelho da marca, enquanto o shadcn usa `muted` para uma superfície e `accent` para a superfície de hover. Sobrescrever esses nomes repintaria o app inteiro.

## Decisão

### Primitivos copiados e `components.json`

Os componentes são copiados para `web-legacy/src/components/ui/` no modelo de código aberto do shadcn (estilo `new-york`, MIT). Em tempo de execução, apenas as primitivas do Radix vêm de `node_modules`, sem wrapper de biblioteca de componentes nem registry no build. Cada arquivo copiado registra sua origem, e `web-legacy/components.json` guarda o estilo de origem para os componentes futuros.

O `components.json` registra o layout sem alias `@/`. O repositório usa caminhos relativos, e configurar `paths` no TypeScript e um alias no Vite ficou fora do escopo deste ticket. Como `npx shadcn add <nome>` gera imports `@/lib/utils` que não resolvem aqui, futuras adições são cópias manuais com duas reescritas: imports `@/...` viram caminhos relativos e nomes de cor viram `ui-*`.

### Tokens semânticos (namespace `ui-`)

Os nomes semânticos do shadcn (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input` e `ring`) ficam no bloco `@theme static` de `styles.css` como `--color-ui-*`, cada um apontando para um token da marca já existente:

| Nome shadcn | Variável Paprika | Escuro (Estúdio noturno) | Espelho claro (`.ui-light`) |
|---|---|---|---|
| background / foreground | `--color-ui-background` / `-foreground` | `night` #141827 / `fg` #eef0f7 | #f2f3f8 / #141827 |
| card / card-foreground | `--color-ui-card` / `-foreground` | `panel` #1e2336 / `fg` | #ffffff / #141827 |
| popover / popover-foreground | `--color-ui-popover` / `-foreground` | `panel-2` #272d45 / `fg` | #ffffff / #141827 |
| primary / -foreground / -hover | `--color-ui-primary*` | `accent-strong` #c8401f / branco / `accent-dark` #a93220 | igual |
| secondary / -foreground / -hover | `--color-ui-secondary*` | `panel-2` / `fg` / #313a5c | `canvas` #e7e9f0 / #141827 / #d9deea |
| muted / muted-foreground | `--color-ui-muted*` | `panel-2` / `muted` #a6acc4 | `canvas` / #5d6478 |
| accent / accent-foreground | `--color-ui-accent*` | `panel-2` / `fg` | `canvas` / #141827 |
| destructive / -foreground / -hover | `--color-ui-destructive*` | `danger` #cc2f50 / branco / `danger-dark` #a31d3d (matiz própria; ver Cor de perigo abaixo) | mesmo preenchimento e hover; token de texto vira #a8173a |
| destructive como texto | `--color-ui-destructive-text` | `danger-ink` #ff9fb2 (7,01:1 em `panel-2`) | #a8173a (7,37:1 no branco) |
| border / input | `--color-ui-border` / `-input` | `line` #2c3350 | #d3d7e3 / #c6cbd9 |
| ring (foco) / link | `--color-ui-ring` / `-link` | `select` #4cc7d8 | #0b7183 |
| overlay atrás de diálogos | `--color-ui-overlay` | rgb(9 12 22 / .66) | rgb(20 24 39 / .42) |

O prefixo `ui-` preserva o ADR 0003: `text-muted` e `bg-accent` mantêm o significado original e nenhum primitivo os lê.

Um token não tem equivalente no upstream: vermelho como texto precisa de token próprio. O vermelho de preenchimento `#c8401f` sustenta texto branco em 4,99:1, mas como texto sobre `panel-2` alcança só 2,72:1. Itens de menu, mensagens de validação e ícones de alerta leem `--color-ui-destructive-text` (7,97:1 no escuro, 6,28:1 no claro).

### Resets por primitivo sem Preflight

A camada base de `styles.css` mantém exatamente as regras listadas no ADR 0003. Adicionar regras globais como `button { background: transparent }` ou `* { border-color: ... }` para o shadcn repintaria os painéis atuais e vazaria para o canvas.

Cada primitivo define o próprio fundo e a própria cor de borda. Onde o upstream depende do reset do Preflight, o primitivo inclui `m-0` explicitamente. `DialogTitle`, `DialogDescription`, `AlertDialogTitle` e componentes parecidos renderizam como `h2` ou `p`, que mantêm as margens padrão do navegador sem o Preflight.

### Foco, densidade e pontos de quebra

Os primitivos sinalizam foco com `focus-visible:outline-2 focus-visible:outline-offset-2` e `outline-ui-ring`, igual aos demais controles do app. O token `--color-ui-ring` continua no tema para uso futuro, mas os componentes copiados usam outline porque um ring de 1px dentro de um botão vermelho preenchido some no tema escuro.

O dimensionamento segue a fonte raiz de 13px e o `--spacing: 4px` do ADR 0003. As alturas de `Button` são 24/28/32/36px (`xs`/`sm`/`default`/`lg`, mais `icon`) e os campos têm 28px de altura, conforme o board e os painéis atuais. O padrão `h-9` do upstream deixaria o inspector um terço mais alto.

As variantes responsivas `sm:` e `md:` dos arquivos originais foram removidas. O tema fechado define um único ponto de quebra (`wide`, 901px), então variantes desconhecidas geram classes que não compilam para nada.

### Tema escuro padrão e escopo `.ui-light`

Escuro é o tema enviado por padrão, e `.ui-light` é um escopo de tokens que redefine apenas as variáveis `--color-ui-*`. Com o escopo local, um painel claro pode ficar ao lado de um escuro, dando à linha futura "modos de tema (claro/escuro/compacto)" do backlog um ponto único de partida. O app não inclui seletor de tema no PAP-B-030.

O Radix renderiza sobreposições em um portal no `<body>`. A galeria passa a classe de escopo diretamente ao elemento de conteúdo (`<DialogContent className="ui-light">`) para que o tema acompanhe o portal.

### Animações e movimento reduzido

As utilidades de entrada e saída (`animate-in`, `animate-out`, `fade-in-0`, `slide-in-from-top-2`, `animate-collapsible-down`) vêm do `tw-animate-css`. Dialog, popover, menu, tooltip, select e collapsible usam essas utilidades, cobrindo parte da linha "animações na tela com tailwind-animate" do backlog.

A versão 1.4.0 não traz proteção para movimento reduzido, então `styles.css` adiciona uma com escopo `:not(.world, .world *)`, igual às regras de barra de rolagem. Sob `prefers-reduced-motion: reduce`, a animação ainda roda em `0,01ms` para que o Radix, que desmonta sobreposições no `animationend`, continue fechando os elementos.

O recolhível do inspector é a exceção (PAP-B-088). `animate-collapsible-down` e `-up` definem `height` a partir de `--radix-collapsible-content-height`, e essa altura medida pulava e cortava a última linha. `CollapsibleContent` anima `grid-template-rows` entre `0fr` e `1fr` para que nenhum quadro fique mais alto que o corpo assentado. A mesma guarda de `0,01ms` reduz o movimento a um passo e mantém a desmontagem no `animationend`.

### Utilitário `cn()` e dependências fixas

`cn()` em `src/lib/cn.ts` combina `clsx` e `tailwind-merge` configurados para o tema fechado do Paprika. Ele declara `text-2xs/xs/sm/md/lg/xl/tile` como tamanhos de fonte para que `text-md` não seja interpretado como cor, e `shadow-float`/`shadow-tag` como sombras para que `tailwind-merge` substitua `shadow-md`/`shadow-lg` do upstream por elas.

Todas as dependências em `web-legacy/package.json` usam versões exatas, sem faixa:

| Pacote | Versão | Licença | Escopo | Notas |
|---|---|---|---|---|
| `radix-ui` | 1.8.1 | MIT | runtime | Pacote único importado por namespace (`import { Dialog as DialogPrimitive } from "radix-ui"`) |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | runtime | Utilitário de variantes |
| `clsx` | 2.1.1 | MIT | runtime | Composição condicional de classes |
| `tailwind-merge` | 3.7.1 | MIT | runtime | Resolução de conflitos para o tema fechado |
| `tw-animate-css` | 1.4.0 | MIT | devDependency | Ao lado de `tailwindcss`; CSS consumido no build |
| `cmdk` | 1.1.1 | MIT | runtime | Adicionado no PAP-B-047 para o primitivo Command usado no combobox do FontPicker |

### Superfície de prova e galeria `/ui`

Apenas `web-legacy/src/ConnectionStatus.tsx` migra no PAP-B-030. O componente renderiza por `components/ui/status.tsx` (`StatusLiveRegion`, `statusDotVariants`) com `cn()` e tokens `ui-*`, preservando exatamente o mesmo DOM e o mesmo texto para que a asserção de acessibilidade da região viva continue valendo.

O ponto visível na barra superior fica onde está porque `App.tsx` pertence ao PAP-B-033, quando passará a usar `statusDotVariants`. A rota `/ui` renderiza cada primitivo nos dois escopos, sem link no app e carregada sob demanda, evitando que o chunk principal pague pelos primitivos antes da migração das telas.

## O que mudou em relação ao upstream

| Upstream (`new-york`, 2026-11) | Aqui | Por quê |
|---|---|---|
| `bg-primary`, `text-muted-foreground`, `border-input` | `bg-ui-primary`, ... | Os nomes da marca do ADR 0003 já têm outro sentido |
| `focus-visible:ring-1 ring-ring` | `focus-visible:outline-2 outline-offset-2 outline-ui-ring` | Igual ao foco do app; um ring de 1px some num controle preenchido |
| Controles `h-9`, `px-4` | Campos de 28px, botões de 24/28/32/36px | Densidade da escala 13px raiz / 4px de espaçamento, como no board |
| Scrim `bg-black/80` do diálogo | `bg-ui-overlay` | Paleta da marca noturna e mesmo valor usado no board |
| `shadow-md`/`shadow-lg` | `shadow-float` | O tema define duas sombras; o board usa a flutuante |
| `text-destructive` para texto vermelho | `text-ui-destructive-text` | 2,72:1 como texto no escuro contra 7,97:1 com o token ink |
| `AlertDialogAction` é sempre o botão primário | `ConfirmDialog` aplica as classes destrutivas via `className` | Confirmar exclusão precisa se diferenciar da ação principal do app |
| Variantes `sm:`/`md:` | removidas | O tema fechado tem um único ponto de quebra (`wide`) |
| `React.forwardRef` + `displayName` | componentes de função, `ref` como prop (React 19), `data-slot` | Estilo atual do upstream; a suíte E2E também seleciona por `data-slot` |
| `import { X } from "@radix-ui/react-x"` | `import { X as XPrimitive } from "radix-ui"` | Um pacote MIT em vez de treze |
| Rótulo `Close` no diálogo | "Fechar", `aria-label` no botão | A UI do app é pt-BR, e botões só de ícone mantêm o nome acessível |

### Cor de perigo e o padrão de confirmação (PAP-B-026)

O acento do Paprika é vermelho, então mapear `destructive` para `accent-strong` deixava o botão de exclusão igual ao chamado principal. Desenhado antes e incorporado no PR #95, o estado de perigo ganhou uma matiz própria: `--color-danger` (`#cc2f50`), `--color-danger-dark` (`#a31d3d`) no hover e `--color-danger-ink` (`#ff9fb2` no escuro, `#a8173a` em `.ui-light`) como texto. Os aliases `--color-ui-destructive*` apontam para esses tokens. Perigo continua sendo um botão vermelho preenchido, diferenciado do primário pela matiz.

A suíte de acessibilidade mede o contraste nos dois escopos de tema: branco sobre o preenchimento marca 5,13:1 em repouso e 7,50:1 no hover, e o texto ink marca 7,01:1 nas superfícies escuras e 7,37:1 no branco. O teste também verifica que o preenchimento de perigo difere da cor primária.

Uma alternativa desenhada na mesma prancha antes do PR #95 reaproveitava o estilo de aviso do app: o acento como fundo translúcido com texto `accent-ink`. Ela foi descartada por dois motivos. Primeiro, um fundo translúcido do acento parecia um botão primário discreto em vez de perigo. Segundo, no tema claro o alpha do hover precisou ficar limitado a 14% para manter o texto acima de 4,5:1. Com matiz própria, o botão continua preenchido e escurece no hover.

Duas regras definem o que recebe esse tratamento:

1. Perigo marca o que o Ctrl+Z não recupera. Excluir um workspace e remover uma pessoa do time usam essa cor. Apagar um nó, uma página ou uma seleção pode ser desfeito e fica neutro, preservando o significado do vermelho. Trocar a chave desta instância e revogar links de convite também são irreversíveis, mas ficaram inalterados porque o PAP-B-026 restringiu `Team.tsx` ao botão de remover membro.
2. Ações irreversíveis exigem confirmação com o verbo no título, e excluir um workspace também exige digitar o nome do workspace. `ConfirmDialog` (`web-legacy/src/ConfirmDialog.tsx`) envolve o primitivo `AlertDialog` com o verbo no título, o que será perdido na descrição, `Cancelar` primeiro, a ação destrutiva por último e erros exibidos dentro do diálogo (o aviso da página fica atrás da scrim). O Radix abre o `AlertDialog` com foco em Cancelar como padrão seguro.

Ainda falta no backlog um aviso (toast) no canvas indicando o que um agente apagou ou para qual workspace mudou. Ele lerá o resumo retornado por `delete_workspace` do PAP-B-015 (PR #97); o aviso em si ainda não tem ticket.

## Verificação

### Suítes automatizadas

- `pnpm check`: executa o build com o renderizador WASM, typecheck, fixtures, testes de TS e Go e as suítes de API e E2E contra o servidor em Go.
- `packages/e2e/test/e2e/a11y.e2e.test.ts` (PAP-B-026): verifica que a confirmação de exclusão de workspace é um `alertdialog` com os botões na ordem `Cancelar` e `Excluir`, classes destrutivas na ação, foco inicial dentro do diálogo retornando ao gatilho no Esc e Esc mantendo o workspace na lista. Mede o botão destrutivo em 4,5:1 ou mais nos dois escopos de tema, em repouso e no hover (compondo fundos translúcidos sobre o painel atrás deles antes de medir).
- `packages/e2e/test/e2e/canvas.e2e.test.ts`: atualiza o fluxo do overview para ler a confirmação pelo papel `alertdialog` em vez de `dialog` e digitar o nome do workspace onde antes clicava direto. As asserções comportamentais permanecem iguais: Cancelar mantém o workspace, Excluir remove e apagar o workspace ativo move o canvas e os agentes.
- `packages/e2e/test/e2e/a11y.e2e.test.ts` (bloco "galeria de primitivas (/ui)"):
  - O diálogo prende o foco (oito Tab continuam dentro) e Esc devolve o foco ao gatilho.
  - O AlertDialog abre com o foco dentro e leva o escopo `.ui-light` pelo portal.
  - A tooltip abre pelo teclado e pelo hover.
  - O menu abre com Enter, nomeia os itens (`menuitem`, incluindo o destrutivo), navega pelas setas e fecha no Esc.
  - O botão primário passa de 4,5:1 nos dois escopos de tema.
  - Sob `prefers-reduced-motion: reduce`, as animações do chrome são neutralizadas enquanto um nó dentro de `.world` mantém `transition-duration: 0s` e o container `.world` mantém `line-height: normal`.

### Isolamento do canvas

A suíte E2E do canvas e a suíte WASM (comparação pixel a pixel entre o renderizador DOM e o de Rust) passam inalteradas. Uma comparação de captura de tela de `/w/<id>` no servidor em Go a 1440x900 no Chromium entre `origin/main` e este branch mostrou 0 de 1.296.000 pixels diferentes. Nada neste ticket toca o DOM sob `.world`: cada regra nova é uma classe utilitária em um primitivo ou usa o escopo `:not(.world, .world *)`.

### Tamanho do bundle (`vite build`)

| Artefato | `origin/main` | Branch | Notas |
|---|---|---|---|
| CSS | 29,02 kB (6,59 kB gzip) | 45,94 kB (9,12 kB gzip) | Tokens semânticos e utilidades dos primitivos |
| JS de entrada do app | 554,31 kB (170,30 kB gzip) | 585,85 kB (181,03 kB gzip) | Inclui `cn()` e o `ConnectionStatus` migrado |
| Chunk lazy da galeria `/ui` | nenhum | 179,69 kB (52,46 kB gzip) | Primitivos e Radix; carregado só em `/ui` até PAP-B-031 a PAP-B-034 migrarem cada tela |

### Board antes do código

Cinco frames na página `Interfaces` do workspace Paprika (controles e sobreposições em claro e escuro, mais o mapa de tokens) foram desenhados via MCP em `127.0.0.1:4777` antes de rodar `pnpm add`. O board passou no `lint_design` com 0 erros e foi exportado para [`docs/en-US/assets/boards/PAP-B-030`](../../en-US/assets/boards/PAP-B-030).

## Consequências

- O tema continua fechado e o Preflight continua desativado; os primitivos carregam seus próprios resets.
- `ui.ts` e `components/ui/` coexistem enquanto PAP-B-031 a PAP-B-034 removem as entradas sem uso de `ui.ts`, e o `AGENTS.md` define qual deles o código novo de UI deve usar. O PAP-B-033 removeu `ui.iconBtn` e migrou shell, toolbar (`ToggleGroup` + `Tooltip`), camadas, páginas, `InlineName`, `PanelResizer` e o ponto de status da barra superior para os primitivos; o Inspector (PAP-B-032) ainda lê `ui.ts`.
- O PAP-B-051 removeu atributos HTML `title` de `web-legacy`. Use `Hint` (ou `Tooltip` + `TooltipTrigger` + `TooltipContent`) de `components/ui/tooltip.tsx`, com um único `TooltipProvider` em `main.tsx`. Botões só de ícone mantêm `aria-label`; envolva controles `disabled` em um `span` focável quando ainda precisarem de dica.
- O tema claro existe apenas no nível de tokens; o app ainda não o expõe.
- `tw-animate-css` fornece as utilidades de animação, cobrindo parte da linha "tailwind-animate" do backlog. A linha permanece aberta até as animações do próprio app adotarem o pacote.
- Acrescentar um componente depois exige cópia manual e duas reescritas mecânicas (caminhos de importação e nomes de cor) por não haver alias `@/`, evitando uma nova superfície de configuração.
