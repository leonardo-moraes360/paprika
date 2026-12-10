[🇺🇸 English](../../ACCESSIBILITY.md) | 🇧🇷 Português

# Acessibilidade

O Paprika deve ser usável por quem depende de teclado, leitor de tela, alto contraste ou movimento reduzido, e os designs que ele ajuda a fazer também devem ser acessíveis. Esta página diz o que existe hoje, o que se sabe que falta e como reportar um problema.

## Situação e meta

- **Meta:** [WCAG 2.2](https://www.w3.org/TR/WCAG22/) nível AA para o app web (o overview e o editor em volta do canvas) e para o site (`apps/site`).
- **Situação atual: não conforme, e nenhuma conformidade é declarada.** A interface foi revisada contra a WCAG 2.1 AA em novembro de 2026 (PR #70), e as verificações listadas abaixo rodam na CI. Não houve auditoria completa, e nenhuma sessão com leitor de tela (NVDA, JAWS, VoiceOver, Orca) foi registrada. As [limitações conhecidas](#limitações-conhecidas) ainda impedem declarar conformidade.
- **Escopo:** o app web e o site. O conteúdo do canvas é o seu design: o quanto ele é acessível depende do que você ou o seu agente desenham (veja [Designs acessíveis](#designs-acessíveis)).

## O que já existe

Tudo nesta lista é verificado pela suíte ponta a ponta [`packages/e2e/test/e2e/a11y.e2e.test.ts`](../../packages/e2e/test/e2e/a11y.e2e.test.ts), que roda na CI em todo pull request que mexe no app, a não ser quando a linha diz o contrário.

**Teclado e foco**

- A barra de ferramentas é uma parada de Tab só; as setas andam entre as ferramentas, e Enter ou Espaço escolhem uma (2.1.1).
- As linhas da árvore de camadas recebem foco: `F2` renomeia a camada focada, `Ctrl+Shift+H` oculta ou mostra.
- As páginas abrem pelo teclado e a página ativa é anunciada com `aria-current="page"`.
- O menu de camadas abre pelo teclado e fecha com `Esc`. O diálogo de exportar prende o foco dentro dele e fecha com `Esc` (2.1.2).
- Os controles interativos mostram um anel de foco visível (2.4.7).
- As dicas (tooltips) abrem no foco além do hover e fecham com `Esc` (1.4.13).

**Nomes, papéis e mensagens**

- Botões só com ícone têm nome acessível (`aria-label`), e botões com atalho o expõem em `aria-keyshortcuts` (4.1.2).
- A página tem um `h1` com o nome do workspace, os painéis laterais são landmarks com nome, e o canvas é uma região com nome.
- O painel Histórico, o toast de desfazer e a lista de agentes têm nomes e papéis.
- Campos numéricos recusam texto que não é número, marcam o campo com `aria-invalid` e anunciam o intervalo válido como alerta; o status da conexão é uma região `status` (não coberto pelo teste).

**Cor e contraste**

- Texto sobre a cor de acento e sobre as cores de agente, os botões primário e de perigo (em repouso e no hover, nos dois temas) e a lista de agentes passam de 4,5:1 (1.4.3).
- O alternador de ícones tem foco visível e contraste não textual suficiente nos dois temas (1.4.11).

**Temas, movimento e idioma**

- Temas claro e escuro, mais **Sistema**, que segue a configuração do sistema operacional.
- Com `prefers-reduced-motion: reduce`, as transições do app são desligadas e abrir um workspace vira um esmaecer curto. O documento no canvas nunca muda por causa dessa configuração: os estilos do app ficam fora dele ([ADR 0003](adr/0003-tailwind-css.md)).
- A interface existe em inglês e português do Brasil, e o atributo `lang` da página segue o idioma escolhido (não coberto pelo teste).

## Atalhos de teclado

`Mod` é `Ctrl` no Windows e no Linux e `Cmd` no macOS. Os atalhos do editor ficam em [`apps/web/src/editor/shortcuts.ts`](../../apps/web/src/editor/shortcuts.ts). Eles são ignorados enquanto você digita num campo de texto e dentro de diálogos e menus.

**Os atalhos de uma tecla podem ser desligados (WCAG 2.1.4).** O botão Teclado no cabeçalho do editor abre a caixa *Atalhos de uma tecla*, ligada por padrão. Desmarcada, as teclas de um caractere imprimível não fazem nada: as letras das ferramentas, `Shift+I` e, no modo pixel, `B E G I L U`, `X`, `,` e `.`. As letras também saem das dicas e do `aria-keyshortcuts`. Teclas com `Mod` ou `Alt`, as setas, `Enter`, `Tab`, `Delete`, `Backspace`, `Esc`, `PageUp`/`PageDown` e `F2` continuam valendo. A escolha fica neste navegador, como o tema e o idioma.

| Teclas | Ação |
|---|---|
| `Mod+Z` / `Mod+Shift+Z`, `Mod+Y` | Desfazer / refazer as suas próprias mudanças |
| `Mod+H` | Mostrar ou ocultar o histórico |
| `Mod+O` / `Mod+E` | Importar / exportar |
| `Mod+A` | Selecionar tudo (irmãos da seleção, ou a página) |
| `Mod+G` / `Mod+Alt+G` / `Mod+Shift+G` | Agrupar / envolver num frame / desagrupar |
| `Mod+D` | Duplicar |
| `Delete`, `Backspace` | Excluir a seleção |
| Setas / `Shift`+setas | Mover a seleção 1 px / 10 px |
| `PageUp`, `PageDown` / com `Mod` | Trazer para frente, enviar para trás / para o topo, para o fundo |
| `Enter` (canvas em foco) | Selecionar os filhos da seleção |
| `Tab`, `Shift+Tab` (canvas em foco) | Selecionar o próximo / anterior irmão |
| `Esc` | Fechar o histórico ou os comentários, senão selecionar o pai |
| `Alt+C` | Centralizar o conteúdo |
| `Alt+L` | Copiar um link para a seleção, senão para a página |
| `Shift+I` ¹ | Mostrar ou ocultar os comentários |
| `V F R O T P S D G C B U A N I` ¹ | Escolher uma ferramenta |
| `F2` (árvore de camadas) | Renomear a camada focada |
| `Ctrl+Shift+H` (árvore de camadas) | Ocultar ou mostrar a camada focada |

¹ Desligado quando *Atalhos de uma tecla* está desmarcada.

O modo de edição de pixels (`Enter` ou duplo clique num sprite selecionado) tem teclas próprias: `B E G I L U` para as ferramentas de pixel, `X` para trocar as cores, `Enter` para tocar ou pausar, `,` e `.` para o frame anterior e o próximo, e `Esc` para sair. As teclas de um caractere entre elas ficam desligadas quando *Atalhos de uma tecla* está desmarcada.

## Limitações conhecidas

Estas são conhecidas e ainda não foram corrigidas. Se uma delas te bloqueia, diga numa issue: isso ajuda a decidir o que vem primeiro.

1. **Desenhar no canvas exige um ponteiro.** Criar uma forma com uma ferramenta e arrastar as alças dela são gestos de ponteiro. Pelo teclado dá para selecionar, mover, reordenar, agrupar, duplicar, renomear, ocultar e excluir; tamanho e posição também podem ser digitados no painel de propriedades. Agentes criam qualquer coisa pelo MCP.
2. **O canvas não é descrito para leitores de tela.** A árvore de camadas é o caminho estruturado por um documento. As formas no canvas não têm papéis nem descrições e, com o renderizador WASM/GPU, são pixels num `<canvas>`. Pinos e alças desenhados sobre o canvas ficam ocultos para tecnologia assistiva.
3. **Sem teste com leitor de tela.** Nomes e papéis são verificados no código, mas ninguém registrou o uso do app com um leitor de tela.
4. **Zoom e refluxo não foram verificados** (1.4.4, 1.4.10, 1.4.12). O editor foi feito para uma janela de desktop; o comportamento com zoom de 200% ou numa janela estreita não foi conferido.
5. **Sem varredura automática completa.** A CI roda as verificações pontuais listadas acima, não uma varredura automática de todas as telas (axe ou similar).

## Designs acessíveis

O Paprika dá a agentes e pessoas ferramentas para conferir os designs que fazem. O `lint_design` (MCP) aponta:

- texto abaixo da razão de contraste AA da WCAG, medida contra o que de fato está pintado atrás dele;
- `non-text-contrast`: bordas e traços abaixo de 3:1 contra o que está atrás deles (1.4.11);
- texto pequeno demais e imagens sem texto alternativo.

`lint_design {report: "contrast"}` lista cada par de texto e borda com a sua razão. Veja [Agentes e MCP](mcp.md) para a lista completa de regras. O código do `export_code` só é tão acessível quanto o design de onde ele vem: confira títulos, texto alternativo e contraste antes de publicar.

## Como reportar um problema

Abra uma [issue](https://github.com/leonardo-moraes360/paprika/issues/new) com o rótulo `accessibility` (ou escreva "accessibility" no título se não puder pôr rótulos) e inclua:

- onde acontece (overview, editor, qual painel ou diálogo, o site);
- o que você esperava e o que aconteceu, com os passos para reproduzir;
- a sua tecnologia assistiva, navegador e sistema operacional, com versões;
- o critério da WCAG, se souber (não é obrigatório).

O Paprika é mantido por uma pessoa, então as correções são de melhor esforço e sem prazo; relatos que impedem alguém de usar o app vêm primeiro. Um problema que também é de segurança segue a [política de segurança](SECURITY.md), não uma issue pública.

## Como contribuir

Mudanças na interface mantêm funcionando o que está listado acima: acesso pelo teclado, foco visível, nomes nos botões de ícone, contraste nos dois temas e a regra de movimento reduzido. Uma mudança que adiciona ou altera um controle adiciona um caso em [`a11y.e2e.test.ts`](../../packages/e2e/test/e2e/a11y.e2e.test.ts), e uma correção de uma limitação listada aqui atualiza esta página e a [versão em inglês](../../ACCESSIBILITY.md) no mesmo pull request. Veja [CONTRIBUTING.md](CONTRIBUTING.md).
