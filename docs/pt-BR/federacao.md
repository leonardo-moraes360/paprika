[🇺🇸 English](../en-US/federation.md) | 🇧🇷 Português

# Federação (F2P)

O Paprika pode publicar bibliotecas de componentes no fediverso por ActivityPub. Assim, outras instâncias do Paprika podem segui-las e instalá-las, e quem está no Mastodon ou no GoToSocial pode seguir uma biblioteca e ver as versões novas ([ADR 0020](adr/0020-comunidade-e-federacao.md)). Ela vem **desligada** e continua desligada até uma pessoa ler o que ela expõe e ligar.

Esta página cobre o listener e publicar uma biblioteca fora (PAP-A-169), seguir e ser seguido (PAP-A-170), a interface (PAP-A-173) e como expor com segurança. Agentes usam as ferramentas do MCP do PAP-A-175 ([MCP](mcp.md)).

## O que ela expõe

- Um **listener separado** que só serve rotas de federação:
  - `/.well-known/webfinger` e `/.well-known/nodeinfo`, além de `/nodeinfo/2.1`;
  - o ator da instância `/fed/actor`;
  - um ator `Service` por biblioteca publicada fora, `/fed/libraries/<handle>`, com o outbox, um `LibraryVersion` e uma `Note` de prévia por versão, e os pacotes `.paprika-lib` assinados.
- O canvas, `/api`, `/ws` e `/mcp` não existem nele e continuam em `127.0.0.1`.
- Qualquer pessoa na internet lê o que você publica fora: nome, descrição, notas de versão e pacotes da biblioteca. Publicar é por biblioteca, e uma biblioteca que veio de fora nunca é publicada de novo daqui.
- Cada ator de biblioteca tem a própria chave RSA-2048 (o Mastodon e o GoToSocial não aceitam chave ed25519 de ator). As chaves ficam no banco, então ficam cifradas em repouso com o login. Os pacotes são assinados com a sua chave de publicador (no chaveiro com login, senão `<db>.publisher-key`; todo backup a leva; veja o [README do servidor](../../server/README.pt-BR.md#pacotes-de-biblioteca)).
- Retirar uma biblioteca faz as URLs dela responderem `410 Gone`. Cópias que já saíram não são apagadas em lugar nenhum, e não existe remoção central.
- As **inboxes** recebem atividades de qualquer servidor, cada uma checada pela assinatura HTTP contra a chave de quem enviou (buscada uma vez e guardada). Quem está no Mastodon ou no GoToSocial segue uma biblioteca e vê cada versão nova como um post; outro Paprika recebe o `LibraryVersion` e instala o pacote. Bloqueie um domínio ou um ator com `paprika federation block`.
- **Seguir** uma biblioteca de outro servidor faz esta instância buscar documentos e pacotes naquele servidor, que vê o seu endereço. Só URLs `https` em endereços públicos são buscadas, então um documento de fora não consegue apontar o Paprika para a sua rede local.

## Ligar

1. **Aceite os riscos:** no app, clique em **Federações (F2P)** na barra lateral do overview (ou em Configurações > Comunidade, com login), leia os riscos, marque **Entendo os riscos** e ligue. Pela linha de comando, `paprika federation consent` mostra o texto e pede que você digite `entendo os riscos`.
   - Só uma pessoa liga: um pedido com cabeçalho `Authorization` (um agente ou um script com o token de acesso) é recusado, com login só vale uma sessão do navegador, e no modo time só um admin.
   - O banco registra quem aceitou, quando e qual versão do texto.
   - Uma versão futura do Paprika que exponha algo novo sobe essa versão, e o listener fica desligado até você aceitar de novo.
   - `PAPRIKA_FEDERATION=off` trava a federação desligada numa instância.
2. **Publique uma biblioteca fora:** `paprika federation publish <id da biblioteca> --handle marca --license CC-BY-4.0 --author "Seu nome"`.
   - A biblioteca precisa ser local e publicada (`publish_library`).
   - O handle tem de 1 a 30 letras minúsculas, dígitos ou `_`, e vira `@marca@seu.dominio`.
3. **Suba o listener:** `PAPRIKA_FEDERATION_URL=https://fed.exemplo.org paprika serve --federation-listen 127.0.0.1:4778`, ou `PAPRIKA_FEDERATION_LISTEN`.
   - O `serve` se recusa a subir o listener sem a URL pública ou num endereço fora do loopback. Sem um aceite em vigor ele sobe, mas não responde nada (`503`), então ligar a federação no app vale sem reiniciar.
   - No Docker o bind do próprio contêiner é interno (`PAPRIKA_BIND_INTERNAL=1`), e a porta só é alcançada pelo proxy abaixo.
4. **Ponha TLS na frente** (veja abaixo). A URL pública precisa ser `https://`, a não ser `localhost` e `*.test`, para testes.

No app, a página **Federações** (barra lateral do overview, depois de ligar) mostra o listener, a fila de entregas e três abas: **Seguindo** (seguir por handle, buscar agora, deixar de seguir), **Publicadas** (publicar fora uma das suas bibliotecas com handle e licença, retirar) e **Bloqueios** (domínios e atores). No editor, **Importar › Origem** também segue uma biblioteca por handle, ou leva aos riscos com a federação desligada. **Desligar** fica na página e em Configurações > Comunidade. As rotas HTTP por trás são `GET /api/community`, `POST /api/community/{explore|federation}/consent` (`{version, understood: true}`) e `/off`, e `POST /api/federation/{follow|unfollow|poll|publish|withdraw|block|unblock}`.

Outros comandos:
- `paprika federation status` mostra se está ligada, o aceite, as bibliotecas publicadas fora, as bibliotecas seguidas, os bloqueios e quantas entregas esperam na fila.
- `paprika federation withdraw <id da biblioteca>` retira uma biblioteca.
- `paprika federation off` desliga a federação. O listener para de responder na hora (`503`) até um novo aceite.

## Ser seguido

Com o listener ligado, uma biblioteca publicada fora é seguida como qualquer conta: procure `@marca@fed.exemplo.org` no Mastodon ou no GoToSocial e siga. O Paprika aceita na hora (o ator da biblioteca não pede aprovação).

- Cada versão nova que você publica (`publish_library`) chega aos seguidores em segundos: um `Create` com o `LibraryVersion` para outro Paprika, com a `Note` de prévia para os demais.
- Nome ou descrição novos saem como `Update`. Retirar a biblioteca envia um `Delete`; o Mastodon e o GoToSocial então apagam a conta e os posts dela.
- As entregas esperam numa fila no banco e são tentadas de novo com uma espera crescente (30 segundos, dobrando até 12 horas) por cerca de dois dias. Um servidor que responde 4xx (fora 408 e 429) não é tentado de novo.
- `GET /fed/libraries/<handle>/followers` mostra quantos seguem, nunca quem.

## Seguir uma biblioteca

`paprika federation follow @marca@fed.exemplo.org` acha o ator da biblioteca, traz a versão mais nova na hora (só leitura, checada pela assinatura como qualquer [pacote](../../server/README.pt-BR.md#pacotes-de-biblioteca)) e a mantém em dia:

- **Com endereço público** (`serve --federation-listen` e `PAPRIKA_FEDERATION_URL`), o `serve` envia um `Follow` assinado pelo ator da instância e as versões novas chegam pela inbox. O outbox também é lido uma vez por dia, caso uma entrega se perca.
- **Sem endereço público**, nada é enviado: enquanto o `serve` roda, ele lê o outbox da biblioteca a cada 30 minutos. `paprika federation poll` lê todos agora.

`paprika federation unfollow @marca@fed.exemplo.org` deixa de seguir (um `Undo` sai quando há endereço público). A biblioteca fica aqui, só leitura, com a origem. Quando o autor retira uma biblioteca, o `status` mostra que ela foi retirada e a cópia fica.

Uma versão só é instalada quando está assinada pela chave que a biblioteca já segue, ou por uma que recebeu a passagem dela ([confiança](adr/0020-comunidade-e-federacao.md)); qualquer outra é recusada e aparece como `lastError` no `status`.

Um agente segue pelo MCP com `follow_library {actor}`, que precisa do mesmo consentimento: com a federação desligada, ele responde como uma pessoa liga. O que ele devolve vem com `untrusted: true` ([MCP](mcp.md)).

## Bloquear

`paprika federation block domain spam.exemplo` recusa toda atividade desse domínio e dos subdomínios, tira as contas dele dos seus seguidores e para de seguir as bibliotecas dele. `paprika federation block actor https://spam.exemplo/users/x` faz o mesmo para um ator. `unblock` desfaz os dois. Os bloqueios são checados antes de qualquer chave ser buscada.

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

`PAPRIKA_FEDERATION_ALLOW_PRIVATE` (uma lista de faixas CIDR separadas por vírgula, por exemplo `172.16.0.0/12`) deixa a instância buscar nessas faixas privadas. Existe para um lab local ([`server/internal/federation/lab`](../../server/internal/federation/lab)); fora disso, deixe sem valor.
