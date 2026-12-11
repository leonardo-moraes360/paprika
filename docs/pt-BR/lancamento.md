[🇺🇸 English](../en-US/release.md) | 🇧🇷 Português

# Lançamentos

O Paprika é lançado à mão. Nada cria tag, publica ou envia imagem sozinho: uma versão só sai depois que o mantenedor diz explicitamente que sim, para aquela versão.

## Versões

- As versões seguem o [Versionamento Semântico](https://semver.org/lang/pt-BR/). A tag é `v<versão>` (`v1.0.0`), e a versão dentro do build é o mesmo número sem o `v`.
- O binário recebe a versão no build: `server.Version` em `server/internal/server/mcp.go` vale `"dev"`, a menos que o build passe `-ldflags "-X github.com/leonardo-moraes360/paprika/server/internal/server.Version=<versão>"`. O `paprika --version` mostra esse valor, e a resposta do `initialize` do MCP o informa em `serverInfo.version`.
- A imagem Docker recebe a versão pelo argumento de build `VERSION`, que define tanto a versão do binário quanto o rótulo `org.opencontainers.image.version` ([docker](docker.md)). Um build da imagem que não o passa (`docker compose up --build`) usa o `version` do [`package.json`](../../package.json) da raiz com `+src` no fim (`0.2.0+src`), para o [aviso de versão nova](instalar.md#ser-avisado-quando-houver-versão-nova) conseguir comparar com as releases (os metadados de build não contam na comparação). O `pnpm build` e todo outro build dizem `dev`, que nunca verifica.
- O [`CHANGELOG.md`](CHANGELOG.md) mantém uma seção **Unreleased** (não lançado), onde entra toda mudança visível para quem usa. Cortar uma versão transforma essa seção na seção da versão.

## Antes do corte

Rode a lista inteira no commit que vai receber a tag. Um passo que falha para o lançamento até ser corrigido.

1. **O portão está fechado.** Todo item que a ordem de prioridade do backlog põe antes da versão está feito (na 1.0.0: o [portão da 1.0](backlog.md#ordem-de-prioridade-portão-da-10-2026-12-09); na v0.1.0 foi o [portão da v0.1.0](backlog.md#ordem-de-prioridade-reconciliada-em-2026-11-28)).
2. **Um PR de versão.** Abra um PR que move a seção **Unreleased** do `CHANGELOG.md` (e da [cópia em inglês](../../CHANGELOG.md)) para `## <versão> - <data>` e põe a versão no `version` de todo `package.json` (o `release-image.yml` recusa uma tag cujo `package.json` da raiz diga outra coisa). Ponha o rótulo `ci:full` nele antes do último push, para a CI rodar todos os jobs em vez dos que a mudança seleciona ([CI](ci.md)). Ele só entra verde.
3. **A verificação local completa.** `pnpm check` nesse commit, num checkout limpo (`pnpm install --frozen-lockfile`).
4. **Paridade numa GPU real.** Antes, faça o build do renderizador WASM e do app (`pnpm --filter ./apps/web build:wasm`, depois `pnpm build`; sem eles a rodada falha), e então rode `pnpm test:gpu` numa máquina com adaptador WebGPU de hardware e navegador com janela (a CI não tem nenhum dos dois). Nenhuma cena pode terminar `gpu-divergent`. Como rodar e ler o relatório: [rodada de paridade de GPU](research/gpu-parity-2026-11-28/README.md).
5. **Desempenho.** `pnpm test:perf`: nenhum orçamento com `enforce: true` pode falhar ([desempenho](desempenho.md)).
6. **A imagem.** Gere a imagem com a versão e confira o que ela informa:

   ```bash
   VERSION=1.0.0   # a versão que você está cortando
   docker build \
     --build-arg VERSION=$VERSION \
     --build-arg REVISION=$(git rev-parse HEAD) \
     --build-arg CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
     -t paprika:$VERSION .
   docker run --rm --no-healthcheck paprika:$VERSION --version        # mostra a versão, não "dev"
   .github/scripts/docker-smoke.sh paprika:$VERSION                   # o mesmo smoke test da CI
   ```

7. **O ok do mantenedor.** Peça com a lista acima e os resultados. Sem um sim explícito para esta versão, pare aqui.

## O corte

```bash
VERSION=1.0.0                     # a versão que você está cortando
git fetch origin main
git switch --detach origin/main   # o commit de merge do PR de versão
git tag -a v$VERSION -m "Paprika $VERSION"
git push origin v$VERSION
```

Depois crie a release no GitHub a partir dessa tag, com a seção da versão do `CHANGELOG.md` como notas. Enviar a tag dispara o [`release-image.yml`](../../.github/workflows/release-image.yml), que monta a imagem a partir da tag, roda o smoke test e publica no GHCR e no Docker Hub, assinada e com SBOM ([imagens publicadas](docker.md#imagens-publicadas)). Confira que o run ficou verde e que as tags listadas no resumo dele existem antes de anunciar a versão. Uma tag cortada antes de o workflow existir (v0.1.0) é publicada à mão: **Actions → Release image → Run workflow** com a tag e o **dry run** desligado.

O app desktop (prévia, [ADR 0017](adr/0017-app-desktop-tauri.md) aceito) tem workflow próprio, o [`release-desktop.yml`](../../.github/workflows/release-desktop.yml), que só roda num release: no PR de versão (o que muda o `version` do `package.json` da raiz) e na tag. Ele monta o `.deb` e o AppImage de Linux, um `.dmg` de macOS para Apple Silicon e outro para Intel, e um instalador de Windows (NSIS `-setup.exe`, x64), todos com a versão do release. Cada um passa pelo smoke test no próprio sistema (o de Linux no Xvfb; uma instalação nova espera a primeira configuração, o servidor do pacote informa a versão e matar o app não deixa servidor para trás) e fica, com `SHA256SUMS`, como artefato do workflow por plataforma. Os de macOS e Windows **ainda não são assinados** (PAP-A-141): o macOS pergunta na primeira abertura (botão direito › Abrir, ou Ajustes do Sistema › Privacidade e Segurança › Abrir Mesmo Assim; o app leva uma assinatura ad hoc para rodar no Apple Silicon) e o SmartScreen do Windows avisa (Mais informações › Executar assim mesmo). Diga isso nas notas do release. Ele não publica nada: baixe o artefato do run da tag e anexe os arquivos à release do GitHub. Entre releases, empacote localmente com `pnpm desktop:package` (precisa de Go, Rust e dos headers do WebKitGTK, veja `apps/desktop/README.pt-BR.md`).

## Depois do corte

- No PR seguinte, volte a pôr uma seção **Unreleased** vazia no topo dos dois changelogs.
- Se uma versão sair com problema, corrija numa nova versão de patch. Uma tag nunca é movida nem reaproveitada.
