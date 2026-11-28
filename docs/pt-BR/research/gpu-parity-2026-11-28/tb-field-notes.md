[🇺🇸 English](../../../en-US/research/gpu-parity-2026-11-28/tb-field-notes.md) | 🇧🇷 Português

# Notas de campo: toolbelt durante a verificação de paridade de GPU (2026-11-28)

No formato dos estudos `docs/campo` do toolbelt, para o mantenedor levar ao projeto. Tarefa: rodar a paridade DOM × WASM/GPU na RTX 5090 do mantenedor, corrigir o que divergir e abrir um PR ([relatório](README.md)).

## Ambiente

| Campo | Valor |
|-------|-------|
| `tb` | `toolbelt 1.0.0-rc.4` (commit `06aadc1`) no `PATH` |
| Fixado no repo | `v1.0.0-rc.3` (`AGENTS.md`, `.claude/hooks/session-start.sh` na `main`) |
| Repo | Paprika, worktree da `origin/main` `dc1c5b2` na branch `claude/gpu-parity-real` |

## Uso do tb por comando

| Comando | Resultado | Ajudou / atrapalhou / neutro | Evidência |
|---------|-----------|------------------------------|-----------|
| Hook SessionStart | Mostrou "tb on PATH (v1.0.0-rc.4) is not the pinned v1.0.0-rc.5" | atrapalhou (pouco) | Três versões em jogo: o hook no checkout do mantenedor (mudança sem commit) fixa rc.5, o `AGENTS.md` e o hook na `main` fixam rc.3, o binário é rc.4. Nada diz qual vale; usei a rc.4 instalada. |
| `tb mem list` | 11 invariantes em 0,013 s | ajudou | O mandato de `Performance` (perfil antes/depois para `crates/render`) foi o que me fez medir a mudança do blit no workspace de 18 mil nós. O invariante semeado `NEVER change thresholds in .toolbelt/thresholds.yaml` ainda aponta para um arquivo que não existe (aberto desde o primeiro estudo de campo). |
| `tb stack verify guard --json` | PASS na 1ª iteração em 98,6 s: build (TS + Go), typecheck, `go vet`, testes unitários, testes Go, API e E2E (incluindo o `wasm.e2e` contra o WASM recompilado) | ajudou | Um JSON só para o portão final. O resultado traz só booleanos por etapa (`build_passed`, `lint_passed`…): sem duração por etapa nem contagem de testes, então "o E2E rodou mesmo a suíte WASM?" exige o log. |
| Guard dentro do `tb stack` | 4 regras, 0 violações, 17 ms, mas base `HEAD~1` | atrapalhou | Numa branch com dois commits, o guard do `stack` só conferiu o último (`base_ref` = o primeiro commit). A checagem do intervalo teve de ser feita à mão (`tb guard check "$(git merge-base origin/main HEAD)"..HEAD`: 0 violações). O `AGENTS.md` já avisa disso, o que sugere que o padrão morde com frequência. |
| `tb verify` (árvore suja) | `WARN dirty worktree with head equal to HEAD; build/lint/test may include uncommitted changes` no stderr | neutro | Correto e útil, mas é uma linha de log JSON no stderr enquanto o resultado vai no stdout; um agente que lê só o stdout do `--json` perde o aviso. |
| `tb verify` e suítes manuais | Não se aplica | neutro | A suíte de GPU precisa de navegador com janela e GPU, então não pode ser etapa do `verify`. Não há lugar no `config.yaml` para declarar uma checagem manual que a release exige, então o requisito fica só no backlog e na documentação. |

## Problemas

### P2: o guard dentro do `tb stack` confere só `HEAD~1`
Uma branch de dois commits passa no guard do stack sem que o primeiro commit seja conferido. Proposta: no `stack`, usar como base padrão do guard o merge base com a branch padrão (como o `drift` faz com um ticket), ou mostrar o intervalo conferido ao lado do `ok: true`.

### P3: a versão fixada não é fácil de descobrir
O repo fixa o `tb` em dois arquivos que discordam da mensagem do hook. Proposta: `tb version --check` lendo uma fixação única (por exemplo `.toolbelt/version`) para a qual hooks e documentação possam apontar.

### P3: falta detalhe por etapa no `verify --json`
Adicionar `duration_ms` e, quando o executor informa (Vitest, `go test`), a contagem de testes por etapa.
