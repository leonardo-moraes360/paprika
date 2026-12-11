# Sessões de agentes e `tb`

Toda sessão de agente neste repositório precisa conseguir rodar o `tb` (toolbelt), porque o `AGENTS.md` pede `tb mem list` antes de começar e `tb stack verify guard` antes de um pull request. Sessões na nuvem começam num container novo, então o próprio repositório instala o `tb`.

## Como funciona

O `.claude/settings.json` registra o hook `SessionStart` do Claude Code em `.claude/hooks/session-start.sh`. Ele roda a cada início, retomada, clear e compactação de sessão. O hook é síncrono, então a sessão espera por ele e o `tb` já fica disponível no primeiro turno.

### Sessões na nuvem (`CLAUDE_CODE_REMOTE=true`)

Num container na nuvem, o hook:

- Verifica o `tb` no `PATH` (ou em `$(go env GOPATH)/bin`). Se não for exatamente o módulo fixado, roda `go install github.com/leonardo-moraes360/toolbelt/cmd/tb@v1.0.0-rc.3`.
- Coloca o `tb` no `PATH` via `CLAUDE_ENV_FILE`.
- Roda `pnpm install --frozen-lockfile` quando os manifests mudaram.
- Define `PAPRIKA_CHROMIUM=/opt/pw-browsers/chromium` quando esse navegador existe.

A primeira execução num container novo leva cerca de 30 s, enquanto o Go baixa a toolchain pedida pelo `go.mod` do toolbelt e compila o `tb`. As execuções seguintes só conferem o binário existente e terminam em milissegundos.

### Sessões locais

Em sessões locais, o hook não instala nada. Ele aceita um `tb` cuja versão de módulo seja a fixada (um build feito a partir de um checkout do toolbelt não tem hash de módulo). Caso contrário, informa ao agente o comando de instalação.

## Integridade

O hook verifica tanto o binário do `tb` quanto a toolchain do Go que ele baixa:

- Fixa a versão (`TB_VERSION`) junto com o hash do módulo (`TB_SUM`, a linha `h1:` do `sum.golang.org`).
- O `go install` roda fora de qualquer módulo com verificação de checksum forçada: define `GOSUMDB=sum.golang.org` e zera `GOFLAGS`, `GONOSUMDB`, `GOPRIVATE` e `GOINSECURE`, para que o ambiente não consiga desligar a verificação. O Go verifica a toolchain baixada (`GOTOOLCHAIN=auto`) do mesmo jeito.
- Depois de instalar, o hook lê a linha do módulo embutida no binário (`go version -m`) e falha se não for `v1.0.0-rc.3` com esse hash exato.

### Metadados do build e limitações na nuvem

Num build feito via `go install`, o `tb version` mostra a versão junto com `commit: unknown` e `embed: unavailable (built without embednative)`. Como o build da nuvem não tem o motor nativo de embeddings, `tb graph search --mode semantic|hybrid` não funciona lá; busca léxica, verify, guard e mem funcionam.

Para ver a versão e o hash do módulo instalado, rode:

```sh
go version -m "$(command -v tb)"
```

## Atualizar o `tb`

1. Busque o hash do módulo e pegue a linha sem `/go.mod`:

   ```sh
   curl -s https://sum.golang.org/lookup/github.com/leonardo-moraes360/toolbelt@<versão>
   ```

2. Troque `TB_VERSION` e `TB_SUM` juntos em `.claude/hooks/session-start.sh`, e atualize a versão no `AGENTS.md`.
3. Teste o hook localmente:

   ```sh
   CLAUDE_CODE_REMOTE=true CLAUDE_ENV_FILE=/dev/null .claude/hooks/session-start.sh
   ```

## Quando o `tb` ainda assim não estiver disponível

Se o hook falhar (por exemplo, se uma política de rede bloquear `proxy.golang.org` ou `sum.golang.org`), não pule a verificação em silêncio:

- Rode as mesmas verificações à mão: `pnpm check` e as invariantes de `.toolbelt/invariants.yaml`.
- Escreva no pull request que o `tb stack verify guard` não rodou e explique o motivo.
