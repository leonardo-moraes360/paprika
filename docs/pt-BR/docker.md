# Docker

O `Dockerfile` na raiz monta numa imagem só tudo de que o Paprika precisa: o servidor Go (MCP por HTTP e stdio, API HTTP/WS, SQLite), o app web (`apps/web`, com Tailwind) e o renderizador Rust/WASM (`crates/render`), mais dois sidecars: o `paprika-render`, que desenha o `render_screenshot` e os exports raster sem navegador ([ADR 0012](adr/0012-render-no-servidor-sem-chromium.md)), e o sidecar de sincronização de time `paprika-sync` (`crates/sync`). Não há Chrome nela. Nada mais precisa estar instalado no host.

English: [docs/en-US/docker.md](../en-US/docker.md).

## Rodar

```bash
docker build -t paprika .
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data paprika
# canvas: http://localhost:4777   ·   MCP: http://localhost:4777/mcp
```

Ou com Compose (mesmas opções mais o endurecimento abaixo, em `compose.yaml`):

```bash
docker compose up -d --build
```

Conecte um agente como num servidor local: `claude mcp add --transport http paprika http://localhost:4777/mcp`.

### Rodar endurecido

A imagem foi feita para rodar com o sistema de arquivos da raiz somente leitura e sem privilégios. O `compose.yaml` já faz isso; com `docker run` fica assim:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  --read-only --tmpfs /tmp:size=256m,mode=1777 \
  --cap-drop=ALL --security-opt no-new-privileges \
  --memory 2g --pids-limit 512 \
  paprika
```

- **Caminhos graváveis: dois.** `/data` (o volume: banco, tokens, histórico de desfazer, chave do time) e `/tmp` (o socket Unix privado do `paprika-render`). O resto é somente leitura, e os binários são `0555`.
- **Sem capabilities.** O servidor escuta a porta 4777 (acima de 1024), então nada precisa de uma. Com `--cap-drop=ALL`, `CapEff` e `CapBnd` ficam em zero.
- **Sem root.** `USER 65532:65532` (numérico, para o `runAsNonRoot` do Kubernetes poder conferir). Um bind mount em `/data` precisa pertencer a esse uid: `chown 65532:65532 ./data`. Um volume nomeado já nasce com o dono certo.
- **Memória e processos.** Com o banco vazio, o servidor usa uns 12 MiB. Ele guarda na memória o workspace ativo e os dois workspaces lidos por último (por uma aba ou um agente); um que fica parado por cinco minutos volta para o banco. Um workspace ocupa bem mais na memória do que no disco: um com 15 mil nós (2,8 MB de JSON) leva cerca de 75 MiB de heap do Go com o histórico de desfazer. O `render_screenshot` sobe o `paprika-render` no primeiro uso e o mantém; ele segura um pixmap por screenshot (4 bytes por pixel, então 7,7 MB para um frame 1600x1200) enquanto desenha. Por isso os exemplos dão 2 GiB e 512 pids. Num container, o servidor dá ao heap do Go um limite suave de 60% do limite de memória, para o coletor de lixo trabalhar mais antes de o kernel matar o processo. O `GOMEMLIMIT` muda esse limite. Passando de 80% dele, o servidor avisa no log, no máximo a cada dez minutos.
- **Sem shell, sem gerenciador de pacotes.** A imagem não tem `sh`, `apt`, `curl` nem `tar` (a base é a distroless `static`). Para olhar dentro de um container rodando, use `docker cp` / `docker export`; para depurar os dados, monte o volume num container descartável seu. Não ponha um shell na imagem para isso.
- **Parar.** O `docker stop` manda `SIGTERM`; o servidor encerra sozinho (código de saída 0, bem abaixo de um segundo).
- **Saúde.** O `HEALTHCHECK` chama `/app/healthcheck`, um clientezinho estático de `GET /api/health` (não há `curl` para chamar). Ele confere a porta 4777; se você mudar o servidor (`--port 5000`), defina `-e PAPRIKA_HEALTH_PORT=5000` (no Compose, `healthcheck.test: ["CMD", "/app/healthcheck", "5000"]` também serve). Para comandos de uma vez só (`mcp`, `import`, `export`), passe `--no-healthcheck`.

### Modo time

O `compose.team.yaml` liga a sincronização de time peer to peer ([sincronizacao-time.md](sincronizacao-time.md)) por cima do `compose.yaml`:

```bash
PAPRIKA_TEAM_NAME=Ana docker compose -f compose.yaml -f compose.team.yaml up -d --build
```

- **Nome.** `PAPRIKA_TEAM_NAME` é como os outros membros veem você (padrão `paprika`).
- **Chave.** A chave, o arquivo do time, os convites e o log de operações ficam em `/data/paprika.team/`, no mesmo volume do banco, então sobrevivem a `docker rm` e a atualizações. Faça backup do volume: perder a chave significa ser convidado de novo.
- **Rede.** O endpoint Iroh escuta a UDP `4778` no container. Atrás do NAT do Docker, os pares ainda se alcançam por relays; descomente a porta `4778:4778/udp` no `compose.team.yaml` para conexões diretas. Só chaves da lista do time são aceitas, mas essa porta fica aberta para quem alcançar o host.
- **Sidecar.** O `paprika-sync` fica em `/app/paprika-sync`. Se o servidor disser que não o encontra na imagem, a imagem está quebrada ou foi customizada.
- **Voltar ao local.** `docker compose up -d` (sem o segundo arquivo) sobe o servidor sem `--team`; os dados do time continuam no volume.

### Federação (opt-in)

O `compose.yaml` passa `PAPRIKA_FEDERATION_LISTEN`, `PAPRIKA_FEDERATION_URL` e `PAPRIKA_FEDERATION` ao servidor e tem um serviço opcional `federation-proxy` (Caddy, `caddy:2.11.9-alpine` fixado por digest) que só sobe com `--profile federation` e põe TLS na frente do listener de federação (TCP 4778 dentro da rede, nunca publicado no host; o UDP 4778 do time é outro socket). Nada federa até `docker compose exec paprika /app/paprika federation consent`. Passos e riscos: [federação](federacao.md).

Ele também passa `PAPRIKA_EXPLORE` e `PAPRIKA_EXPLORE_BOOTSTRAP` (Explorar, desligado até `paprika explore consent`) e tem um serviço opcional `explore-node`, só com `--profile explore-node`: um nó permanente do Explorar (`paprika-sync --explore --node`) da mesma imagem, com UDP 4779 publicado, volume próprio, sem banco e sem API. Construa a imagem antes (`docker compose build`). Veja [explorar](explorar.md#rodando-um-nó-permanente).

### Dados, porta, exposição

- **Dados.** O banco SQLite é `/data/paprika.db` dentro do container (`PAPRIKA_DB`); `/data` é um volume, então documentos, tokens e o histórico de desfazer/refazer sobrevivem a `docker rm` e a atualizações da imagem. Faça backup com `paprika export` (abaixo) ou copiando o volume.
- **Porta.** Mantenha a porta do host em **4777**. O servidor só aceita requisições cujo `Host`/`Origin` seja `localhost:4777`, `127.0.0.1:4777` ou `[::1]:4777` (a proteção dele contra DNS rebinding: uma página web que você visita não consegue fazer o navegador falar com um Paprika sob outro nome), então `-p 8080:4777` responde `403`. Para usar outra porta, mude os dois lados e a do servidor: `-p 127.0.0.1:5000:5000 paprika serve --host 0.0.0.0 --port 5000` (e a verificação de saúde, acima).
- **Exposição.** Dentro do container o servidor escuta em `0.0.0.0` (precisa, para o encaminhamento de porta do Docker). A imagem define `PAPRIKA_BIND_INTERNAL=1` para o `serve` saber que esse bind é interno e não pedir token. Publique no loopback do host (`127.0.0.1:4777:4777`, como acima); antes de publicar em qualquer outro lugar, defina `PAPRIKA_TOKEN` ([mcp](mcp.md#conectar-um-agente)), porque o servidor não enxerga como o Docker publica a porta.
- **Variáveis.** `PAPRIKA_DB` (`/data/paprika.db`), `PAPRIKA_WEB_ROOT` (`/app/web`), `PAPRIKA_SYNC` (o `/app/paprika-sync` é achado ao lado do binário), `PAPRIKA_RENDER` (o `/app/paprika-render`, achado do mesmo jeito). `PAPRIKA_TOKEN` (vazio por padrão; o `compose.yaml` repassa, e o antigo `PAPRIKA_MCP_TOKEN` também) faz `/api`, `/ws`, `/mcp` e o app exigirem a credencial: agentes mandam `Authorization: Bearer <token>`, um navegador abre `http://localhost:4777/?token=<token>` uma vez ([mcp](mcp.md#conectar-um-agente)). `PAPRIKA_UPDATE_CHECK` (`on`/`off`, sem valor por padrão) liga ou desliga o aviso de versão nova para todos os navegadores e trava a escolha no app ([atualizar](instalar.md#atualizar)); `PAPRIKA_INSTALL=docker` vem da imagem, para o aviso mostrar os passos do Docker.

## Importar, exportar e stdio

O entrypoint da imagem é a CLI `paprika`, então todo comando funciona com o mesmo volume:

```bash
# importa um .paprika.json para o banco do volume
docker run --rm -i --no-healthcheck -v paprika-data:/data paprika import /dev/stdin < packages/e2e/fixtures/demo.paprika.json
# exporta o workspace ativo (stdout)
docker run --rm --no-healthcheck -v paprika-data:/data paprika export > design.paprika.json
# lista os workspaces
docker run --rm --no-healthcheck -v paprika-data:/data paprika list
```

Para agentes que só falam stdio:

```json
{
  "mcpServers": {
    "paprika": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "--no-healthcheck", "--read-only", "--cap-drop=ALL", "-v", "paprika-data:/data", "paprika", "mcp", "--no-ui"]
    }
  }
}
```

Pare o container HTTP antes, se os dois fossem escrever no mesmo volume ao mesmo tempo.

### Importar arquivos por caminho

As ferramentas MCP que leem uma imagem ou um sprite de um caminho (`import_image`, `import_sprite`, `compare_reference`, `analyze_image`, `render_screenshot` com `compare`) leem no disco do servidor, e o container não enxerga os arquivos do host. O `compose.yaml` monta `./import` (ao lado do `compose.yaml`) como `/import`, só leitura, e define `PAPRIKA_IMPORT_DIRS=/import:/data`, então:

```bash
mkdir -p import && cp ~/art/hero.aseprite import/
# depois peça ao agente para importar /import/hero.aseprite
```

`PAPRIKA_IMPORT_HOST=/outra/pasta docker compose up -d` monta outra pasta do host no lugar, e `PAPRIKA_IMPORT_DIRS` (lista de caminhos do container separados por `:`) substitui as pastas permitidas. Um caminho que não existe, ou fora dessas pastas, é recusado com um erro que as lista. Com `docker run`, acrescente `-v "$PWD/import:/import:ro" -e PAPRIKA_IMPORT_DIRS=/import:/data`. Data URL funciona sem nada disso, até 3.500.000 bytes.

### Backups

`paprika backup` roda ao lado do servidor, no mesmo container, e grava no volume (com Compose, `docker compose exec paprika /app/paprika backup …`):

```bash
docker exec paprika /app/paprika backup --to /data/backups
# sem login, guarde a chave em outro lugar: sem ela os backups não abrem
docker exec paprika /app/paprika backup export-key > paprika-backup-key.txt
docker cp paprika:/data/backups ./paprika-backups
```

Com login ligado (`PAPRIKA_LOGIN=1`), dispense o arquivo da chave: o backup abre com a senha ou um código de recuperação, e `docker run --rm -it --no-healthcheck -v paprika-new:/data -v "$PWD/paprika-backups:/in:ro" paprika restore /in/<arquivo>.paprika-backup` pede um dos dois. Sem login, restaure num volume novo passando a chave pelo stdin (`--key -`), já que o usuário do container não lê um arquivo 0600 seu:

```bash
docker run --rm -i --no-healthcheck -v paprika-new:/data -v "$PWD/paprika-backups:/in:ro" \
  paprika restore /in/<arquivo>.paprika-backup --key - < paprika-backup-key.txt
```

Para um backup agendado fora da máquina, dê ao container um destino e as credenciais do bucket; o servidor faz backup uma vez por dia (`serve --backup-every` muda isso):

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  -e PAPRIKA_BACKUP_TO=s3://meu-bucket/paprika \
  -e PAPRIKA_BACKUP_S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com \
  -e PAPRIKA_BACKUP_S3_ACCESS_KEY_ID=<id> -e PAPRIKA_BACKUP_S3_SECRET_ACCESS_KEY=<segredo> \
  paprika
curl -s http://127.0.0.1:4777/api/backup/status
```

Formato, retenção, as variáveis do S3 e as conferências estão no [README do servidor](../../server/README.pt-BR.md#backups).

### Primeira configuração com login

Ligue o login com `PAPRIKA_LOGIN=1 docker compose up -d` (o `compose.yaml` repassa a variável; com `docker run`, acrescente `-e PAPRIKA_LOGIN=1`). Com o login ligado, a primeira configuração fica reservada para um navegador no mesmo computador do servidor. Atrás do mapeamento de porta do Docker o servidor vê o seu navegador vindo da bridge (`172.x`), não do loopback, então a página pede para configurar pelo terminal. Peça ao container um link de uso único e abra:

```sh
docker compose exec paprika /app/paprika setup-link
# ou: docker exec <container> /app/paprika setup-link
```

O comando fala com o servidor pelo loopback do próprio container, então só quem consegue rodar comandos no container recebe um link. O link funciona uma vez e vale 10 minutos, pedir outro cancela o anterior, e nada secreto vai para o log. Ao abrir, a configuração fica reservada para aquele navegador pelos 30 minutos de sempre. Com outra porta no host, passe `--open http://localhost:<porta>` para o link impresso apontar para ela.

### Subir sozinho com login

Com o login ligado, um contêiner reiniciado sobe travado até alguém digitar a senha. Para um servidor que precisa voltar sozinho, grave um arquivo de chave uma vez, depois da primeira configuração no navegador, numa pasta fora do volume que pertença ao usuário do contêiner, e monte-o só para leitura:

```bash
mkdir paprika-key && sudo chown 65532:65532 paprika-key
docker run --rm -it --no-healthcheck -v paprika-data:/data -v "$PWD/paprika-key:/out" paprika key-file --out /out/paprika.key
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data \
  -e PAPRIKA_LOGIN=1 -e PAPRIKA_KEY_FILE=/run/paprika.key \
  -v "$PWD/paprika-key/paprika.key:/run/paprika.key:ro" \
  paprika
```

O servidor recusa o arquivo se outros usuários puderem lê-lo ou se a instância nunca foi configurada. Quem lê o arquivo abre os dados, então deixe-o fora dos backups; para revogar, apague-o e reinicie. Veja o [SECURITY.md](SECURITY.md#modelo-de-ameaça-e-escopo) e o [README do servidor](../../server/README.pt-BR.md#login-experimental).

## Screenshots sem navegador

O `render_screenshot` (os dois renderizadores), o `/api/screenshot`, o `export_image` em PNG, JPEG, WebP e AVIF, o `compare_reference` e o `fit_to_reference` são desenhados pelo `paprika-render` a partir de uma display list montada pelo core Go ([ADR 0012](adr/0012-render-no-servidor-sem-chromium.md)). O resultado traz `painter: "paprika-render"`. Ele bate com o Chrome em 0,997 ou mais em toda prancha de fixture. O que ele não desenha, `warnings` cita, agrupado por regra:

- **Texto em outras fontes** ([ADR 0016](adr/0016-texto-no-servidor-alem-da-inter.md)).
  - **Como é desenhado.** Texto numa família que não é a Inter é desenhado com o arquivo da fonte dessa família, buscado no Google Fonts no primeiro uso e guardado em `/data/fonts/cache`. Os caracteres que faltam na família caem na Inter e depois na família Noto da escrita deles: CJK (japonês por padrão), árabe, hebraico, escritas índicas, tailandês e assim por diante. Emoji usam a Noto Color Emoji.
  - **Nomes genéricos.** `serif` usa a Noto Serif e `monospace` usa a Noto Sans Mono.
  - **Offline.** Coloque arquivos TTF ou OTF em `/data/fonts/local`, ou nas pastas listadas em `PAPRIKA_FONT_DIRS`. Eles são reconhecidos pelo nome da família dentro do arquivo. `PAPRIKA_WEB_FONTS=off` desliga os downloads.
  - **O que o `warnings` aponta.** Uma família que não carregou, com o motivo e a pasta a usar, e caracteres que nenhuma fonte cobre (desenhados como caixas vazias).
  - **Ainda não desenhados.** Runs de rich text e links continuam de fora.
  - **Tamanho das caixas.** Continua com a estimativa que o canvas usa (PAP-A-133).
- **Filtros de cor.** `saturate`, `grayscale`, `brightness`, `sepia`, `invert` e `hue-rotate` (em `filter` ou `backdropFilter`) saem sem o efeito; o desfoque fica.
- **Algumas formas.** Backdrop filter em elipse ou path, e imagens remotas, GIF e SVG.

O `render_screenshot` com `renderer: "wasm"` também é desenhado pelo `paprika-render`; capturar o canvas real num navegador, e o `import_html` com `computed: true`, precisam de um Chromium, que a imagem não tem (e, sem libc, nem conseguiria rodar). Rodando o Paprika do código com o Chromium instalado (`PAPRIKA_CHROMIUM`), esses funcionam, um screenshot com nós que o sidecar não desenha volta sozinho para o Chrome, e `PAPRIKA_PAINTER=chromium` manda todo screenshot para lá.

## Alvos

Uma imagem só, sobre a distroless `static-debian13:nonroot`. `--target slim` continua montando ela, para scripts que passam esse nome; `runtime` é o padrão. O tamanho está no passo "Image sizes" do job `docker` do CI (a imagem antiga com o Chrome tinha 354 MB / 162 MB).

Ela roda como uid/gid 65532, como as imagens de antes, então um volume existente continua servindo.

Os rótulos (`org.opencontainers.image.source`, `.licenses`, `.version`, `.revision`, `.created`) vêm de build args: `docker build --build-arg VERSION=1.2.3 --build-arg REVISION=$(git rev-parse HEAD) .` (o Compose lê `PAPRIKA_VERSION` e `PAPRIKA_REVISION`). O `VERSION` também define a versão do binário (`paprika --version`, `serverInfo.version` do MCP); sem ele o rótulo diz `dev` e o binário usa a versão do `package.json` da raiz com `+src` (`0.2.0+src`), que o [aviso de versão nova](instalar.md#ser-avisado-quando-houver-versão-nova) compara com as releases. Como cortar uma versão: [lançamentos](lancamento.md).

## Imagens publicadas

Cada versão é publicada pelo [`release-image.yml`](../../.github/workflows/release-image.yml) no GitHub Container Registry e no Docker Hub, para linux/amd64 e linux/arm64 nas mesmas tags (o `docker pull` escolhe a da máquina):

| Registry | Imagem |
| --- | --- |
| GHCR | `ghcr.io/leonardo-moraes360/paprika` |
| Docker Hub | a variável do repositório `DOCKERHUB_IMAGE` (`<namespace>/paprika`) |

Tags: a versão (`0.1.0`) sempre; `<major>.<minor>` (`0.1`), `<major>` (a partir da 1.0) e `latest` só quando a versão é estável e a mais nova, então um patch numa linha antiga ou um pre-release nunca as move. Rode uma imagem publicada em vez de montar uma:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:1.0.0
```

O que o workflow faz, em ordem: monta a imagem a partir da tag com `VERSION`, `REVISION` e `CREATED` (a hora do commit da tag); confere que `paprika --version` imprime a versão; roda o smoke test do CI ([CI](#ci)); faz o mesmo com o build arm64, rodado sob QEMU; envia as duas plataformas como um índice de imagem com **SBOM** (SPDX) e **proveniência** (`mode=max`) do BuildKit anexados; confere que toda tag aponta para o digest enviado; **assina** o digest em cada registry com o cosign (`--recursive`: o índice e a imagem de cada plataforma), sem chave (Sigstore: o certificado cita este workflow e a tag, nenhuma chave fica guardada); **atesta** o SBOM de cada plataforma com a mesma assinatura; verifica os dois; e guarda `sbom-amd64.spdx.json`, `sbom-arm64.spdx.json` (e `sbom.spdx.json`, o de amd64 com o nome antigo), `digests.txt` e `SHA256SUMS` como artefato do workflow. O digest (`sha256:…`) é o checksum da imagem: baixe e rode pelo digest para ter exatamente o que foi assinado.

Verifique uma imagem publicada antes de rodar:

```bash
IMAGE=ghcr.io/leonardo-moraes360/paprika@sha256:<digest>   # ou :<versão>
ID='^https://github.com/leonardo-moraes360/paprika/.github/workflows/release-image.yml@refs/(tags/v.+|heads/main)$'
cosign verify "$IMAGE" \
  --certificate-identity-regexp "$ID" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
cosign verify-attestation "$IMAGE" --type spdxjson \
  --certificate-identity-regexp "$ID" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  | jq -r '.payload' | base64 -d | jq '.predicate.packages | length'   # quantos pacotes o SBOM lista
docker buildx imagetools inspect "$IMAGE" --format '{{ json .SBOM }}'   # o SBOM que o BuildKit anexou
docker buildx imagetools inspect "$IMAGE" --format '{{ json .Provenance }}'
```

Ele roda quando uma tag `v*` é enviada (o corte em [lançamentos](lancamento.md)), e à mão pela aba Actions (**Release image → Run workflow**) para uma tag que já existe, com **dry run** ligado por padrão (monta e roda o smoke test, não envia nada). Nada mais publica imagem.

Configuração única nas configurações do repositório:

- **Secrets and variables → Actions → Variables:** `DOCKERHUB_IMAGE` = `<namespace>/paprika`. Sem ela o workflow publica só no GHCR e avisa num warning.
- **Secrets:** `DOCKERHUB_USERNAME` e `DOCKERHUB_TOKEN` (um personal access token do Docker Hub com *Read & Write* nesse repositório; não a senha).
- O GHCR não precisa de nada: o `GITHUB_TOKEN` do job envia. Depois do primeiro envio, deixe o pacote **Public** nas configurações do pacote (o GHCR cria privado), para baixar sem login.

O `cosign-release` do workflow não é uma action, então o Dependabot não o atualiza: suba à mão junto com o instalador.

As duas plataformas saem de um build só num runner amd64, sem emulação: todo estágio que compila roda na máquina de build (`--platform=$BUILDPLATFORM`) e faz cross-compile para o alvo (PAP-A-200). Veja [como a imagem é montada](#como-a-imagem-é-montada).

## Como a imagem é montada

`# syntax=docker/dockerfile:1`, BuildKit, para `linux/amd64` e `linux/arm64` (`docker buildx build --platform linux/amd64,linux/arm64 .`). Todo estágio que compila roda na máquina de build e faz cross-compile: o WASM e o app web não dependem do alvo, o Go compila com `GOARCH=$TARGETARCH` e os sidecars Rust compilam para `<arch>-unknown-linux-musl`, com o gcc cruzado do Debian (`gcc-<arch>-linux-gnu`) como linker e compilador C (para o `ring`) quando o alvo difere da máquina de build. O último estágio só copia, então nenhum estágio precisa de QEMU. O `wasm-bindgen` roda na máquina de build, então tem um download com checksum por arquitetura de build. Os estágios são independentes, então os builds de Rust, Go e Node rodam em paralelo; cada um separa "dependências" de "nosso código", de modo que editar um arquivo-fonte refaz só o último passo:

1. **wasm** (`rust`): `cargo build --release --target wasm32-unknown-unknown` + `wasm-bindgen` (binário da release, com checksum fixado, mesma versão e checksum de `.github/actions/setup-rust-wasm`). As dependências compilam primeiro contra um crate vazio (uma camada chaveada por `Cargo.toml`/`Cargo.lock`/`.cargo/config.toml`, que liga o SIMD do WASM), depois o crate em si. O estágio falha se `WASM_BINDGEN_VERSION` divergir do pin `=` em `crates/render/Cargo.toml`.
2. **sync** (`rust` + `musl-tools`, ou o gcc cruzado): o sidecar `paprika-sync`, binário musl estático com símbolos removidos e caminhos de build remapeados (pelo ambiente do cargo, não pelo `Cargo.toml`), com a mesma separação de dependências.
   **render** (`rust` + `musl-tools`, ou o gcc cruzado): o sidecar de renderização `paprika-render` (`--features server`), compilado do mesmo jeito; o `build.rs` compila `proto/render/v1/render.proto` com `protox`, então não precisa de `protoc`.
3. **web** (`node`, pnpm do `packageManager`, conferido): `pnpm install --frozen-lockfile --ignore-scripts --filter @paprika/web...` com o store do pnpm num cache mount, depois o build de `packages/core` e o `vite build` com o WASM do estágio 1 copiado para `apps/web/src/wasm`. Confere que `dist/client/_shell.html` e um `.wasm` existem.
4. **server** (`golang`): módulos numa camada, os pacotes de terceiros já compilados na seguinte (a lista vem de `go list -deps`), depois o servidor; `CGO_ENABLED=0 -tags nodynamic -trimpath -ldflags "-s -w"` (`modernc.org/sqlite` é Go puro; webp/avif ficam no WASM para o purego não puxar libc). Um cache mount semeado a partir dessa camada mantém os rebuilds locais em poucos segundos. O cliente do **healthcheck** é um programinha escrito no próprio Dockerfile.
5. **slim** / **runtime** (distroless `static`): binário em `/app/paprika` (e `/app/paprika-sync` ao lado, achado pelo `serve --team`, e `/app/paprika-render`), canvas em `/app/web` (`PAPRIKA_WEB_ROOT`).

O `.dockerignore` é uma lista de permissão: o contexto de build só leva o que os estágios copiam (testes, fixtures de teste e os outros apps ficam de fora, então editá-los nunca invalida uma camada). O contexto tem 5,6 MB.

Imagens base e downloads são fixados: todo `FROM` é `nome:tag@sha256:digest`; `wasm-bindgen` e o pnpm (o tarball do npm) usam `ADD --checksum`.

## Manter os pins em dia

- **Digests das imagens base.** O Dependabot (ecossistema `docker` em `.github/dependabot.yml`) atualiza a tag e o digest das linhas `FROM` juntos. À mão: `docker buildx imagetools inspect <imagem>:<tag> --format '{{.Manifest.Digest}}'` e troque a parte `@sha256:`.
- **Trocar uma base** (um espelho, um registry interno, uma CA injetada por causa de proxy): o nome a sobrescrever é a referência fixada inteira: `docker buildx build --build-context rust:1.100-slim-trixie@sha256:<digest>=docker-image://<outra> .`
- **wasm-bindgen.** `wasm-bindgen = "=…"` em `crates/render/Cargo.toml` → `WASM_BINDGEN_VERSION` e os checksums nos estágios `wasm-bindgen-tgz-amd64` e `wasm-bindgen-tgz-arm64`, e o de x86_64 em `.github/actions/setup-rust-wasm` (o build confere os dois primeiros entre si; o Dependabot ignora esse crate).
- **pnpm.** `packageManager` em `package.json` → `PNPM_VERSION` e o checksum no estágio `pnpm-tgz` (o build falha se a versão divergir; o checksum é `curl -sL https://registry.npmjs.org/pnpm/-/pnpm-<versão>.tgz | sha256sum`).
- **Go.** A tag `golang:` precisa ser no mínimo a linha `go` de `server/go.mod` (`GOTOOLCHAIN=local` impede que o toolchain baixe outro).
- **Node.** A tag `node:` acompanha o piso de `engines` e o que a CI usa.

## CI

O job `docker` de `.github/workflows/ci.yml` roda o hadolint no `Dockerfile`, constrói a imagem com cache de camadas no cache do GitHub Actions e roda `.github/scripts/docker-smoke.sh` contra ela. O smoke test roda a imagem endurecida (`--read-only --cap-drop=ALL --security-opt no-new-privileges`, limites de memória e de pids) e confere: usuário numérico sem root, sem shell, o `HEALTHCHECK` ficando saudável, nenhuma capability sobrando, canvas e asset WASM servidos, `Host` estranho recusado, MCP `initialize` + `tools/list` + `create_nodes` + `render_screenshot` (desenhado pelo `paprika-render`, sem avisos) + `export_image` em `/mcp`, `/app/paprika-sync` presente e `0555`, o banco sobrevivendo a um restart do container, o modo time (sidecar de pé, chave mantida no volume) e um `docker stop` limpo em menos de 8 segundos. Depois constrói a imagem arm64 e roda o mesmo smoke test nela sob QEMU, com `SLOW=10` (dez vezes as esperas). Roda quando o PR mexe no `Dockerfile`, `.dockerignore`, `compose.yaml` ou em qualquer coisa que entra na imagem (`server/`, `apps/web/`, `crates/render/`, `crates/sync/`, `packages/core/`), além das execuções completas. Veja [ci.md](ci.md).

Rode as mesmas verificações localmente (a porta precisa ser 4777):

```bash
docker build -t paprika:dev . && .github/scripts/docker-smoke.sh paprika:dev
```
