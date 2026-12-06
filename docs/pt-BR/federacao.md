[🇺🇸 English](../en-US/federation.md) | 🇧🇷 Português

# Federação (F2P)

O Paprika pode publicar bibliotecas de componentes no fediverso por ActivityPub. Assim, outras instâncias do Paprika podem segui-las e instalá-las, e quem está no Mastodon ou no GoToSocial pode seguir uma biblioteca e ver as versões novas ([ADR 0020](adr/0020-comunidade-e-federacao.md)). Ela vem **desligada** e continua desligada até uma pessoa ler o que ela expõe e ligar.

Esta página cobre a parte que existe hoje (PAP-A-169): o listener, publicar uma biblioteca fora e como expor com segurança. Receber follows e atividades (a inbox), a interface e as ferramentas do MCP chegam com o PAP-A-170, o PAP-A-173 e o PAP-A-175.

## O que ela expõe

- Um **listener separado** que só serve rotas de federação:
  - `/.well-known/webfinger` e `/.well-known/nodeinfo`, além de `/nodeinfo/2.1`;
  - o ator da instância `/fed/actor`;
  - um ator `Service` por biblioteca publicada fora, `/fed/libraries/<handle>`, com o outbox, um `LibraryVersion` e uma `Note` de prévia por versão, e os pacotes `.paprika-lib` assinados.
- O canvas, `/api`, `/ws` e `/mcp` não existem nele e continuam em `127.0.0.1`.
- Qualquer pessoa na internet lê o que você publica fora: nome, descrição, notas de versão e pacotes da biblioteca. Publicar é por biblioteca, e uma biblioteca que veio de fora nunca é publicada de novo daqui.
- Cada ator de biblioteca tem a própria chave RSA-2048 (o Mastodon e o GoToSocial não aceitam chave ed25519 de ator). As chaves ficam no banco, então ficam cifradas em repouso com o login. Os pacotes são assinados com a sua chave de publicador (`<db>.publisher-key`, veja o [README do servidor](../../server/README.pt-BR.md#pacotes-de-biblioteca)).
- Retirar uma biblioteca faz as URLs dela responderem `410 Gone`. Cópias que já saíram não são apagadas em lugar nenhum, e não existe remoção central.
- Até o PAP-A-170, `POST` numa inbox responde `501`: seguir a partir do Mastodon ainda não é aceito. A leitura funciona: uma instância do Paprika lê o outbox, e o Mastodon encontra o ator.

## Ligar

1. **Aceite os riscos:** `paprika federation consent` mostra o texto e pede que você digite `entendo os riscos`.
   - O banco registra quem aceitou, quando e qual versão do texto.
   - Uma versão futura do Paprika que exponha algo novo sobe essa versão, e o listener fica desligado até você aceitar de novo.
   - `PAPRIKA_FEDERATION=off` trava a federação desligada numa instância.
2. **Publique uma biblioteca fora:** `paprika federation publish <id da biblioteca> --handle marca --license CC-BY-4.0 --author "Seu nome"`.
   - A biblioteca precisa ser local e publicada (`publish_library`).
   - O handle tem de 1 a 30 letras minúsculas, dígitos ou `_`, e vira `@marca@seu.dominio`.
3. **Suba o listener:** `PAPRIKA_FEDERATION_URL=https://fed.exemplo.org paprika serve --federation-listen 127.0.0.1:4778`, ou `PAPRIKA_FEDERATION_LISTEN`.
   - O `serve` se recusa a subir o listener sem a URL pública, com um aceite antigo, sem aceite, ou num endereço fora do loopback.
   - No Docker o bind do próprio contêiner é interno (`PAPRIKA_BIND_INTERNAL=1`), e a porta só é alcançada pelo proxy abaixo.
4. **Ponha TLS na frente** (veja abaixo). A URL pública precisa ser `https://`, a não ser `localhost` e `*.test`, para testes.

Outros comandos:
- `paprika federation status` mostra se está ligada, o aceite e as bibliotecas publicadas fora.
- `paprika federation withdraw <id da biblioteca>` retira uma biblioteca.
- `paprika federation off` desliga a federação. O listener para de responder na hora (`503`) e não sobe de novo até um novo aceite.

## Expor

O listener fala HTTP simples no loopback. Ponha na frente um proxy reverso com TLS ou um túnel, e aponte só as rotas de federação para ele. Nunca aponte para a porta 4777.

- **Docker Compose:** o serviço opcional `federation-proxy` (Caddy, com certificado automático da Let's Encrypt) só sobe com o profile `federation`:

  ```bash
  PAPRIKA_FEDERATION_DOMAIN=fed.exemplo.org \
  PAPRIKA_FEDERATION_URL=https://fed.exemplo.org \
  PAPRIKA_FEDERATION_LISTEN=0.0.0.0:4778 \
  docker compose --profile federation up -d
  docker compose exec paprika /app/paprika federation consent
  ```

  O domínio precisa apontar para o host, com as portas 80 e 443 abertas. A porta 4778 nunca é publicada no host.
- **Seu próprio proxy:** encaminhe `https://fed.exemplo.org/*` para `http://127.0.0.1:4778`. Mantenha o cabeçalho `Host`, para o WebFinger responder por `acct:<handle>@fed.exemplo.org`.
- **Um túnel** (Cloudflare Tunnel, Tailscale Funnel e afins) funciona do mesmo jeito: a URL pública é a do túnel.

O listener aplica os próprios limites:
- cerca de 30 requisições por segundo por endereço de cliente (atrás de um proxy isso vira um limite do listener inteiro);
- corpos de 1 MiB, cabeçalhos de 16 KiB e timeouts curtos;
- `nosniff` e `default-src 'none'` em toda resposta.

As respostas podem ficar em cache por 5 minutos, e os pacotes por uma hora.
