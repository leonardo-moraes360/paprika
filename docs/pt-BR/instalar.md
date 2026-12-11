[🇺🇸 English](../en-US/install.md) | 🇧🇷 Português

# Instalar com Docker

O Paprika roda no seu computador. O jeito mais rápido é o Docker: uma imagem só traz o servidor, o canvas e o renderizador, então não é preciso instalar mais nada.

## O que você precisa

- [Docker](https://docs.docker.com/get-docker/) com o Docker Compose (o Docker Desktop já traz os dois).
- Git, para baixar o código.

## Suba o Paprika

```bash
git clone https://github.com/leonardo-moraes360/paprika.git
cd paprika
docker compose up -d --build
```

O primeiro build leva alguns minutos. Quando terminar, abra **http://localhost:4777** no navegador. Você vai ver os seus workspaces; dê dois cliques num deles para abrir o canvas.

### Sem montar

Cada versão também é publicada como imagem pronta (assinada, com SBOM), então dá para pular o build e o Git:

```bash
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:latest
```

Como conferir a assinatura, e o nome no Docker Hub: [imagens publicadas](docker.md#imagens-publicadas).

## Parar e subir de novo

```bash
docker compose down   # parar
docker compose up -d  # subir de novo
```

Os seus designs ficam num volume do Docker, então sobrevivem a reinícios e atualizações.

## Atualizar

Atualizar nunca mexe nos seus designs: eles ficam no volume `paprika-data` (ou no arquivo SQLite, pelo código-fonte), e uma versão mais nova migra o banco na primeira vez que sobe, depois de copiá-lo para `<banco>.v<de>-to-v<para>.<hora UTC>.bak`.

Pelo Compose, como acima:

```bash
cd paprika
git pull
docker compose up -d --build
```

Pela imagem publicada, troque o container e mantenha o volume:

```bash
VERSION=1.0.0   # a versão para a qual você vai
docker pull ghcr.io/leonardo-moraes360/paprika:$VERSION
docker rm -f paprika
docker run -d --name paprika -p 127.0.0.1:4777:4777 -v paprika-data:/data ghcr.io/leonardo-moraes360/paprika:$VERSION
```

Pelo código-fonte: `git pull`, `pnpm install --frozen-lockfile`, `pnpm build` e suba `server/bin/paprika serve` de novo ([rodar sem Docker](desenvolvimento.md#rodar-sem-docker)).

### Ser avisado quando houver versão nova

O Paprika pode avisar quando sai uma versão. O aviso vem **desligado**, então nada sai da sua máquina até você ligar: clique na versão no rodapé do menu lateral (**Paprika 1.0.0**) e marque **Avisar quando houver versão nova**. Ligado, o servidor pergunta ao GitHub pela versão mais nova uma vez por dia (uma consulta anônima à API pública de releases: sem id, nada dos seus workspaces), e um item **Nova versão** aparece no menu lateral quando houver uma. Ele abre os passos acima, com um prompt pronto para colar no seu agente, ou os comandos para rodar você mesmo. **Pular esta versão** esconde o item até a próxima. Nada é baixado nem instalado sozinho.

O servidor pode decidir por todos os navegadores: `PAPRIKA_UPDATE_CHECK=on` ou `off` liga ou desliga e trava a caixa no app. Um build de desenvolvimento (`dev`) não tem versão para comparar, então nunca verifica.

## App desktop (prévia)

Cada lançamento também anexa um app desktop ao seu [release no GitHub](https://github.com/leonardo-moraes360/paprika/releases/latest): um `.deb` e um AppImage para Linux, um `.dmg` para Apple Silicon e um para Intel, e um instalador para Windows (`-setup.exe`, x64). Ele roda o mesmo servidor numa janela, com login ligado, e guarda os dados na pasta de dados do app (`~/.local/share/org.paprikaspice.desktop/` no Linux). O endereço do MCP fica gravado em `mcp-url.txt` nessa pasta (porta 4777 quando estiver livre).

É uma prévia: as versões de macOS e Windows **ainda não são assinadas**, então o macOS pergunta na primeira abertura (clique com o botão direito › Abrir, ou Ajustes do Sistema › Privacidade e Segurança › Abrir Mesmo Assim) e o SmartScreen do Windows avisa (Mais informações › Executar assim mesmo). Não tem atualização automática, e screenshots e exportações raster ainda precisam da imagem Docker ou de um build do código-fonte. Detalhes: [`apps/desktop`](../../apps/desktop/README.pt-BR.md).

## Bom saber

- Mantenha a porta **4777**. O servidor só aceita essa porta, como proteção contra outros sites falando com ele.
- O Paprika só escuta na sua própria máquina e não tem login por padrão. Um login do dono com banco criptografado é uma opção experimental: `PAPRIKA_LOGIN=1 docker compose up -d` e depois siga a [primeira configuração com login](docker.md#primeira-configuração-com-login). Em qualquer caso, não o exponha numa rede em que você não confia.
- Screenshots e export de imagem são desenhados pelo renderizador do próprio Paprika, que a imagem já traz; não precisa de navegador.

## Próximos passos

- [Conecte o seu agente](conectar-agente.md) para ele desenhar no canvas.
- Backups, importação e exportação, modo time e outras portas: [Docker](docker.md).
- Prefere não usar Docker? [Rode a partir do código-fonte](desenvolvimento.md#rodar-sem-docker).
