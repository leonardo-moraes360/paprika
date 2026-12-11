[🇺🇸 English](../../../en-US/research/gpu-parity-2026-11-28/tb-field-notes.md) | 🇧🇷 Português

# Notas de campo: toolbelt durante a verificação de paridade de GPU (2026-11-28)

Estas notas seguem o formato dos estudos `docs/campo` do toolbelt para que o mantenedor possa levá-las ao projeto. A tarefa foi rodar a paridade DOM × WASM/GPU na RTX 5090 do mantenedor, corrigir as divergências encontradas e abrir um PR ([relatório](README.md)).

## Ambiente

| Campo | Valor |
|-------|-------|
| `tb` | `toolbelt 1.0.0-rc.4` (commit `06aadc1`) no `PATH` |
| Fixado no repo | `v1.0.0-rc.3` (`AGENTS.md`, `.claude/hooks/session-start.sh` na `main`) |
| Repo | Paprika, worktree da `origin/main` `dc1c5b2` na branch `claude/gpu-parity-real` |

## Uso do tb por comando

| Comando | Resultado | Impacto |
|---------|-----------|---------|
| Hook SessionStart | Mostrou "tb on PATH (v1.0.0-rc.4) is not the pinned v1.0.0-rc.5" | Atrapalhou (pouco) |
| `tb mem list` | 11 invariantes em 0,013 s | Ajudou |
| `tb stack verify guard --json` | PASS na 1ª iteração em 98,6 s | Ajudou |
| Guard dentro do `tb stack` | 4 regras, 0 violações, 17 ms, base `HEAD~1` | Atrapalhou |
| `tb verify` (árvore suja) | Linha `WARN` no stderr sobre mudanças sem commit | Neutro |
| `tb verify` e suítes manuais | Não se aplica | Neutro |

### Hook SessionStart

Havia três versões em jogo: o hook no checkout do mantenedor (com mudança sem commit) fixa `rc.5`, o `AGENTS.md` e o hook na `main` fixam `rc.3`, e o binário no `PATH` é `rc.4`. Como nada indica qual versão prevalece, usei a `rc.4` instalada.

### `tb mem list`

O mandato de `Performance` (perfil antes e depois para `crates/render`) me levou a medir a mudança do blit no workspace de 18 mil nós. O invariante inicial `NEVER change thresholds in .toolbelt/thresholds.yaml` continua apontando para um arquivo que não existe, problema aberto desde o primeiro estudo de campo.

### `tb stack verify guard --json`

A execução reuniu em um único JSON para o portão final o build (TS + Go), o typecheck, o `go vet`, os testes unitários, os testes Go e as suítes de API e E2E (incluindo o `wasm.e2e` contra o WASM recompilado). O retorno traz apenas booleanos por etapa (`build_passed`, `lint_passed`, entre outros), sem duração por etapa nem contagem de testes. Para responder se o E2E rodou de fato a suíte WASM, ainda é preciso abrir o log.

### Guard dentro do `tb stack`

Em uma branch com dois commits, o guard do `stack` conferiu apenas o último (`base_ref` apontou para o primeiro commit). Foi preciso rodar a checagem do intervalo manualmente (`tb guard check "$(git merge-base origin/main HEAD)"..HEAD`, com 0 violações). O `AGENTS.md` já avisa sobre esse comportamento, sinal de que o padrão costuma causar tropeços.

### `tb verify` (árvore suja)

Ao rodar com árvore suja, o comando imprimiu `WARN dirty worktree with head equal to HEAD; build/lint/test may include uncommitted changes` no stderr. O aviso está correto e ajuda, mas sai como uma linha de log JSON no stderr enquanto o resultado vai para o stdout, então um agente que lê apenas o stdout do `--json` perde a mensagem.

### `tb verify` e suítes manuais

A suíte de GPU exige navegador com janela e GPU, então não entra como etapa do `verify`. Como o `config.yaml` não tem onde declarar uma checagem manual exigida pela release, esse requisito fica registrado apenas no backlog e na documentação.

## Problemas

### P2: o guard dentro do `tb stack` confere só `HEAD~1`

Uma branch com dois commits passa no guard do `stack` sem que o primeiro commit seja conferido. Proposta: no `stack`, usar como base padrão do guard o merge base com a branch padrão (como o `drift` faz com um ticket), ou mostrar o intervalo conferido ao lado do `ok: true`.

### P3: a versão fixada não é fácil de descobrir

O repositório fixa o `tb` em dois arquivos que discordam da mensagem do hook. Proposta: criar `tb version --check` lendo um único arquivo de versão (por exemplo, `.toolbelt/version`) para o qual hooks e documentação possam apontar.

### P3: falta detalhe por etapa no `verify --json`

Adicionar `duration_ms` e, quando o executor informa (Vitest, `go test`), a contagem de testes por etapa.
