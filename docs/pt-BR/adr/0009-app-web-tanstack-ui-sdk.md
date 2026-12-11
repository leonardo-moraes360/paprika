[🇺🇸 English](../../en-US/adr/0009-web-app-tanstack-ui-sdk.md) | 🇧🇷 Português

# ADR 0009: O app web sobre TanStack Start e UI SDK

| Campo | Valor |
| --- | --- |
| Status | Aceito (decidido pelo mantenedor em 2026-11-26; entregue no #259 e no #262) |
| Data | 2026-11-29 |
| Substitui | [ADR 0005: componentes shadcn no tema fechado do Paprika](0005-shadcn-ui.md) |
| Emenda | [ADR 0003: Tailwind CSS na interface do app do canvas](0003-tailwind-css.md) (o Tailwind fica; o Preflight agora está ligado, e o mundo do canvas é protegido de outro jeito) |
| Código | [`apps/web/`](../../../apps/web) (`src/styles.css`, `src/components/ui/`, `src/components/frontends/`, `src/data/`, `src/adapters/`, `src/editor/`, `src/overview/`, `src/i18n/`, `vite.config.ts`), [`AGENTS.md`](../../../AGENTS.md) (regra 8), `server/internal/server/http.go` (serve `apps/web/dist/client`) |
| Backlog | PAP-A-095 (este ADR) |

## Contexto

Os ADRs 0003 e 0005 descrevem o `web-legacy`, um app Vite e React com estado feito à mão, Tailwind sem Preflight e primitivas shadcn copiadas sobre Radix.

Em 2026-11-26, o mantenedor decidiu criar um app novo do zero em vez de fazer mais uma migração do `web-legacy`. Ele implementa a interface desenhada no Paprika (fases 1 a 4 do workspace "App · nova interface"), sem portar código do app antigo. Também acrescenta uma meta que o `web-legacy` nunca teve: um agente precisa conseguir operar a interface do mesmo jeito que uma pessoa, com papéis, nomes e caminhos de teclado que funcionam sem mouse.

O #259 criou o novo `apps/web` ao lado do `web-legacy`. O #262 passou o servidor Go a servi-lo, portou o canvas e as suítes E2E para ele e removeu o `web-legacy`.

Nenhuma das decisões por trás do app novo estava registrada. O ADR 0003 ainda diz "sem Preflight", o que deixou de ser verdade, e o ADR 0005 descreve uma camada de componentes que não existe mais.

## Decisão

### TanStack Start em modo SPA

O `apps/web` roda TanStack Start com `spa.enabled` em `vite.config.ts`. O build gera arquivos estáticos em `apps/web/dist/client`, com o shell em `_shell.html`.

O servidor Go serve essa pasta por padrão (`webEntries` em `http.go`), então o Paprika continua em um único binário, sem processo Node em execução. As rotas ficam como arquivos em `src/routes/` (`/` para o overview e `/w/$workspaceId` para o editor) e são tipadas pelo TanStack Router.

### Acesso a dados restrito a `src/data/`

Toda comunicação com o servidor passa apenas por `src/data/`:

- `data/api.ts` faz as chamadas HTTP.
- `data/live/` gerencia a conexão `/ws`. É um cliente sem React, criado uma vez pelo `LiveProvider`, lido com `useLive(selector)` e escrito com `useLiveActions().apply(ops, label)`. As escritas só resolvem quando o servidor responde com `ack` ou `error`; nada é aplicado de forma otimista.
- `data/query-client.ts` e `data/queries/` tratam com TanStack Query o estado do servidor que não faz parte do documento vivo.
- O TanStack DB está instalado e só pode ser usado dentro de `data/`, embora nada o utilize ainda.

Como o `ack` do WebSocket pode chegar antes do delta que ele anuncia, o `useApplyOps` do editor só resolve quando a página mostra essa versão (`untilShown`). Assim, qualquer código que lê o documento logo após a própria escrita sempre vê o estado atualizado.

Funções puras em `src/adapters/` convertem os formatos do servidor em props de componentes. O `src/test/architecture.ts` impede que chamadas de rede, stores e sockets apareçam em qualquer outra camada.

### Estado por instância e atalhos de teclado

O estado compartilhado do editor fica em um TanStack Store criado por instância do editor (`src/editor/editor-store.ts`). O estado regional dentro de um componente complexo usa `createRegion` de `frontends/_shared`. Nenhum store, socket ou cliente é criado no escopo do módulo.

Os atalhos gerais do app (desfazer, histórico, pinos) usam o TanStack Hotkeys. Os atalhos que agem sobre a seleção ficam em `editor/shortcuts.ts` e só disparam quando o foco está na página, no palco, na árvore de camadas ou na barra do palco.

### Componentes headless com o UI SDK

Toda primitiva interativa vem do UI SDK (`@ui-sdk/core` e `@ui-sdk/react`, vercel-labs/ui), que cuida de papéis, foco e comportamento de teclado. O Paprika o usa em modo headless: o tema padrão (`@ui-sdk/core/web.css`) não é importado, e não há shadcn nem Radix. O estilo vem de classes Tailwind aplicadas sobre os tokens da marca.

Os componentes ficam divididos em duas camadas:

- `src/components/ui/`: componentes simples que apenas renderizam. Os dados entram por props e os eventos saem por callbacks. Todo texto visível e todo `aria-label` chegam por props, sem i18n, router, Query ou store.
- `src/components/frontends/<nome>/`: componentes complexos (canvas, inspector, camadas, overview e telas semelhantes) que recebem estado externo por props, emitem callbacks, podem usar i18n e uma lista curta de bibliotecas permitidas, e nunca tocam a rede.

O `src/components/architecture.test.ts` verifica as duas camadas em toda execução de `pnpm test`. A skill do UI SDK fica vendorizada em `.claude/skills/ui-sdk/`, e a regra 8 do `AGENTS.md` define onde as regras do projeto têm prioridade.

### Tailwind 4 com Preflight e isolamento do canvas

Esta decisão emenda o ADR 0003. O `src/styles.css` declara primeiro a camada de cascata `ui-sdk`, importa todo o Tailwind (com Preflight) e define os tokens da marca em `@theme static` com pares `light-dark()`, para que um só conjunto de nomes cubra os dois temas.

Para evitar que estilos da moldura do app vazem para o documento do usuário, o mundo do canvas (`data-canvas-world` em `frontends/canvas/canvas.tsx`) define `line-height: normal` e `color-scheme: light`. Cada nó é pintado com os estilos inline gerados por `nodeStyle`, para que o documento não dependa dos padrões da página.

A proteção que o ADR 0003 antes buscava desligando o Preflight agora vem de testes:

- `canvas.test.tsx` confere as classes do mundo do canvas.
- `wasm.e2e` compara o DOM e o renderizador WASM pixel a pixel.
- Os testes de paridade do servidor (`render_parity_test.go`) comparam o export com o `render_screenshot`.

### Internacionalização com i18next

A interface e os nomes padrão seguem o idioma ativo (`en` e `pt-BR` em `src/i18n/`), detectado pelo `i18next-browser-languagedetector`, com chaves tipadas em `i18next.d.ts`. A API HTTP continua em inglês.

Os componentes complexos usam chaves `frontends.<nome>.*` com rótulos completos, sem interpolar substantivos vindos do dono.

## Consequências

- O app usa um único vocabulário de componentes com acessibilidade embutida, para que os agentes tenham papéis e nomes para mirar.
- Ligar o Preflight na moldura elimina as correções de margem e borda por primitiva que o ADR 0005 exigia. Em troca, o mundo do canvas precisa continuar desfazendo qualquer nova propriedade herdada que a moldura definir; o teste do canvas e as suítes de paridade pegam regressões.
- O UI SDK está fixado em uma versão beta (`0.1.0-beta.17`). Atualizá-lo exige mover `@ui-sdk/*` e a skill vendorizada juntos (regra 8 do `AGENTS.md`).
- Os testes de arquitetura bloqueiam atalhos como chamar `fetch` dentro de um componente ou criar um store no escopo do módulo. Essa separação permite testar cada frontend apenas com props.
- O ADR 0005 fica substituído e mantido apenas como histórico. O ADR 0003 continua valendo pelos motivos que levaram ao Tailwind, enquanto este ADR substitui a decisão "sem Preflight".
