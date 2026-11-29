[🇺🇸 English](../../en-US/adr/0009-web-app-tanstack-ui-sdk.md) | 🇧🇷 Português

# ADR 0009: O app web sobre TanStack Start e UI SDK

- **Status:** Aceito (decidido pelo mantenedor em 2026-11-26; entregue no #259 e no #262)
- **Data:** 2026-11-29
- **Substitui:** [ADR 0005: componentes shadcn no tema fechado do Paprika](0005-shadcn-ui.md)
- **Emenda:** [ADR 0003: Tailwind CSS na interface do app do canvas](0003-tailwind-css.md) (o Tailwind fica; o Preflight agora está ligado, e o mundo do canvas é protegido de outro jeito)
- **Código:** [`apps/web/`](../../../apps/web) (`src/styles.css`, `src/components/ui/`, `src/components/frontends/`, `src/data/`, `src/adapters/`, `src/editor/`, `src/overview/`, `src/i18n/`, `vite.config.ts`), as regras do [`AGENTS.md`](../../../AGENTS.md) (regra 8), `server/internal/server/http.go` (serve `apps/web/dist/client`)
- **Backlog:** PAP-A-095 (este ADR)

## Contexto

O ADR 0003 e o ADR 0005 descrevem o `web-legacy`, um app Vite + React com estado feito à mão, Tailwind sem Preflight e primitivas shadcn copiadas sobre Radix. Em 2026-11-26 o mantenedor pediu um app novo em vez de mais uma migração: escrito a partir da nova interface desenhada no Paprika (fases 1 a 4 do workspace "App · nova interface"), sem portar código do antigo, e com uma meta que o app antigo nunca teve: **um agente deve conseguir operar a interface como uma pessoa** (papéis, nomes e caminhos de teclado que funcionam sem mouse). O #259 montou o novo `apps/web` ao lado do antigo; o #262 fez o servidor Go servi-lo, portou o canvas e as suítes E2E para ele e removeu o `web-legacy`.

Nada registrava as decisões por trás do app novo. O ADR 0003 ainda diz "sem Preflight", o que deixou de ser verdade, e o ADR 0005 descreve uma camada de componentes que não existe mais.

## Decisão

1. **TanStack Start em modo SPA.** O `apps/web` é um app TanStack Start com `spa.enabled` (`vite.config.ts`). O build grava arquivos estáticos em `apps/web/dist/client`, com o shell em `_shell.html`; o servidor Go serve essa pasta por padrão (`webEntries` em `http.go`), então continua sendo um binário só, sem processo Node em execução. As rotas são arquivos em `src/routes/` (`/` para o overview e `/w/$workspaceId` para o editor), tipadas pelo TanStack Router.
2. **Os dados passam só por `src/data/`.** `data/api.ts` é o cliente HTTP e `data/live/` é o cliente do `/ws` (um cliente sem React, criado uma vez pelo `LiveProvider`, lido com `useLive(selector)` e escrito com `useLiveActions().apply(ops, label)`, resolvido pelo `ack` ou `error` do servidor; nada é aplicado de forma otimista). O ack pode chegar antes do delta que ele anuncia, então o `useApplyOps` do editor só resolve quando a página mostra essa versão (`untilShown`): o código que lê o documento depois da própria escrita nunca vê o estado de antes dela. O estado do servidor que não é o documento vivo passa pelo TanStack Query (`data/query-client.ts`, `data/queries/`). O TanStack DB está instalado e só é permitido dentro de `data/`, mas nada o usa ainda. `src/adapters/` são funções puras que levam formatos do servidor a props de componentes. O `src/test/architecture.ts` mantém rede, stores e sockets fora de todas as outras camadas.
3. **Estado: TanStack Store, por instância.** O estado compartilhado do editor é um store criado por editor (`src/editor/editor-store.ts`), e o estado regional dentro de um componente complexo usa `createRegion` de `frontends/_shared`. Nenhum store, socket ou cliente é criado no escopo do módulo. As teclas do app (desfazer, histórico, pinos) usam o TanStack Hotkeys; as teclas que agem sobre a seleção ficam em `editor/shortcuts.ts` e só valem com o foco na página, no palco, na árvore de camadas ou na barra do palco.
4. **Componentes: o UI SDK, headless, nos tokens do Paprika.** Toda primitiva interativa vem do UI SDK (`@ui-sdk/core` e `@ui-sdk/react`, vercel-labs/ui), que cuida de papéis, foco e teclado. Ele é usado headless: o tema padrão (`@ui-sdk/core/web.css`) não é importado, e não há shadcn nem Radix. O estilo são classes Tailwind sobre os tokens da marca. Duas camadas:
   - `src/components/ui/`: componentes simples que só renderizam. Dados entram por props e eventos saem por callbacks; todo texto visível e todo `aria-label` chegam por props; sem i18n, router, Query ou store.
   - `src/components/frontends/<nome>/`: componentes complexos (canvas, inspector, camadas, overview…) que recebem estado externo por props, emitem callbacks, podem usar i18n e uma lista curta de bibliotecas, e nunca tocam a rede.

   O `src/components/architecture.test.ts` garante as duas camadas a cada `pnpm test`. A skill do UI SDK fica vendorizada em `.claude/skills/ui-sdk/`, e a regra 8 do `AGENTS.md` diz onde ela cede às regras do projeto.
5. **Tailwind 4 com Preflight, e um mundo do canvas que não depende da moldura do app.** Isto emenda o ADR 0003. O `src/styles.css` declara primeiro a camada de cascata `ui-sdk`, importa o Tailwind inteiro (com Preflight) e define os tokens da marca em `@theme static` com pares `light-dark()`, então um só conjunto de nomes cobre os dois temas. O mundo do canvas (`data-canvas-world` em `frontends/canvas/canvas.tsx`) desfaz o que a moldura vazaria para o documento do usuário: põe `line-height: normal` e `color-scheme: light`, e cada nó pinta com os estilos inline do `nodeStyle`, que definem o que o documento precisa em vez de depender dos padrões da página. A garantia que o ADR 0003 tirava do "sem Preflight" agora vem de testes: o `canvas.test.tsx` confere as classes do mundo, o `wasm.e2e` compara o DOM e o renderizador WASM pixel a pixel, e os testes de paridade do servidor (`render_parity_test.go`) comparam o export com o `render_screenshot`.
6. **i18n com i18next.** A interface e os nomes padrão seguem o idioma (`en` e `pt-BR`, em `src/i18n/`), detectado pelo `i18next-browser-languagedetector`; as chaves são tipadas (`i18next.d.ts`). A API HTTP continua em inglês. Um componente complexo usa chaves `frontends.<nome>.*` com rótulos completos, nunca um substantivo interpolado pelo dono.

## Consequências

- Um vocabulário só de componentes, com comportamento acessível embutido. Os agentes ganham papéis e nomes para mirar.
- Com Preflight na moldura, o app não carrega mais as correções de margem e borda por primitiva de que o ADR 0005 precisava. Em troca, o mundo do canvas precisa continuar desfazendo qualquer coisa nova que a moldura ponha em propriedades herdadas; o teste do canvas e as suítes de paridade são onde isso aparece.
- O UI SDK é beta (`0.1.0-beta.17`, fixado). Uma atualização move `@ui-sdk/*` e a skill vendorizada juntos (regra 8 do `AGENTS.md`).
- Os testes de arquitetura tornam alguns atalhos impossíveis (um fetch dentro de um componente, um store no escopo do módulo). É essa a ideia: a separação em camadas é o que deixa testar um frontend só com props.
- O ADR 0005 fica substituído e só como histórico. O ADR 0003 fica pelos motivos que levaram ao Tailwind, com este ADR no lugar da decisão "sem Preflight".
