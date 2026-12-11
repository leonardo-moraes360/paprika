[🇺🇸 English](../../en-US/research/community-federation.md) | 🇧🇷 Português

# Spike: HTTP Signatures, ActivityPub e gossip para comunidade e federação

Este spike (PAP-A-166) testa as premissas do [ADR 0020](../adr/0020-comunidade-e-federacao.md) contra software rodando. Ele verifica o que a federação por ActivityPub (D1) e o Explorar por gossip (D2) exigem de cada lado:

- HTTP Signatures em Go, tanto em draft-cavage (o formato que o Mastodon aceita) quanto na RFC 9421, contra servidores locais de Mastodon e GoToSocial.
- Fluxos de seguir, aceitar, publicar, renomear, retirar e deixar de seguir entre esses servidores e um ator com a forma do Paprika.
- O maior corpo de atividade e o maior anexo aceitos por cada servidor.
- Gossip do Iroh na versão 1.5 que o `paprika-sync` já usa, junto com a busca de um pacote por ticket Iroh.

Base de testes (`main` em `36ab1ff`, 2026-12-05): Mastodon 4.5.23 (`tootsuite/mastodon:v4.5`), GoToSocial 0.22.3, Go 1.26, `iroh` 1.5.0, `iroh-gossip` 0.103.0 e `iroh-blobs` 0.105.0.

## Resumo

O plano do ADR 0020 se sustenta. Um ator do Paprika escrito do zero em Go seguiu, foi seguido, publicou, mudou de nome e retirou publicações tanto no Mastodon quanto no GoToSocial. No loopback, o gossip do Iroh entregou entradas assinadas por três saltos em menos de um milissegundo, descartou entradas forjadas e transferiu um pacote de 64 MiB por ticket Iroh em 0,28 s.

Os testes mostraram seis restrições para a implementação:

- Use RSA para HTTP Signatures. Nenhum dos dois servidores aceita chave ed25519 no ator: o Mastodon responde 401 (draft-cavage) ou 500 (RFC 9421), e o GoToSocial nem consegue resolver o ator. RSA-2048 com draft-cavage funciona nos dois. A chave ed25519 de quem publica continua assinando o pacote (ADR 0020, seção 1), então cada ator de biblioteca carrega duas chaves.
- Assine requisições de saída com draft-cavage e aceite os dois formatos na entrada. O Mastodon 4.5 aceita RFC 9421 em GETs e POSTs recebidos, enquanto o GoToSocial 0.22 recusa com 401. Os dois servidores continuam assinando tudo o que enviam com draft-cavage.
- Deixe o pacote fora da `Note`. O GoToSocial baixa todos os anexos de um status, inclusive o `.paprika-lib`, e depois os descarta; o Mastodon guarda o arquivo como anexo "unknown" atrás do proxy de mídia. Envie o pacote apenas no `LibraryVersion`.
- Envie `Create(LibraryVersion)` apenas para instâncias do Paprika. O Mastodon aceita e ignora (202), enquanto o GoToSocial responde 500. Use o NodeInfo para identificar o software de destino.
- Mantenha todo corpo de atividade abaixo de 1 MiB e a imagem de prévia bem abaixo de 16 MB. O Mastodon recusa corpos acima de 1 MiB (413) e deixou de baixar imagens de 16 MiB e 34 MiB; o GoToSocial aceitou corpos de 4 MiB e uma imagem de 34 MiB.
- Reanuncie entradas no gossip. O gossip não guarda histórico, então um nó que entra depois de um anúncio perde a entrada até que alguém anuncie de novo. O reanúncio (ADR 0020, seção 4) é obrigatório para que nós atrasados descubram bibliotecas já publicadas.

Um ponto ficou em aberto para o PAP-A-170: o GoToSocial manteve um status depois do nosso `Delete`, mesmo com o objeto respondendo 410, enquanto o Mastodon removeu o status.

## O que foi construído

| Peça | Caminho | Vai para o produto? |
| --- | --- | --- |
| Pacote `httpsig` | `server/internal/federation/httpsig` | Sim (base do PAP-A-169 e do PAP-A-170) |
| Laboratório ActivityPub | `server/internal/federation/lab` | Não (fora da CI e do `go test ./...`) |
| Sonda do Explorar | `crates/explore-spike` | Não (`Cargo.lock` próprio, fora da CI) |

- O `httpsig` assina e verifica draft-cavage (`rsa-sha256`, `hs2019`) e RFC 9421 (`rsa-v1_5-sha256`, `ed25519`), trata `Digest` e `Content-Digest` (RFC 9530) e traz um parser pequeno de Structured Fields e funções de PEM. Os testes unitários incluem o vetor ed25519 da RFC 9421 (B.2.6). Ainda não está ligado a nenhuma rota.
- O laboratório (`lab.sh`, `compose.yaml`, `Caddyfile` e `*_test.go` atrás da build tag `fedlab`) sobe Mastodon, Sidekiq, Postgres, Redis, GoToSocial e Caddy com uma CA local. O teste em Go simula uma instância do Paprika com três atores: `instance`, `brand` (RSA) e `edlib` (ed25519).
- A sonda do Explorar sobe nós no loopback com gossip e blobs para medir entradas assinadas, tickets e tempos de transferência.

### Como rodar de novo

```sh
# Laboratório (Docker, cerca de 2 GB de imagens)
echo "172.30.0.10 masto.test gts.test paprika.test" | sudo tee -a /etc/hosts
server/internal/federation/lab/lab.sh up      # escreve mastodon.env e root.crt (no .gitignore)
server/internal/federation/lab/lab.sh users   # ana@masto.test, bia@gts.test e os tokens da API
cd server/internal/federation/lab && go test -tags fedlab -run TestFedLab -v -count=1 .
server/internal/federation/lab/lab.sh down    # remove contêineres e volumes

# Gossip e tickets
cd crates/explore-spike && cargo run --release
```

Cada contêiner confia na CA do Caddy do laboratório por meio de `SSL_CERT_FILE`. O Mastodon usa `ALLOWED_PRIVATE_ADDRESSES` e o GoToSocial usa `GTS_HTTP_CLIENT_ALLOW_IPS` para liberar endereços privados, e o limite de requisições do GoToSocial fica desligado para o teste poder consultar em laço.

## Resultados: ActivityPub

### Assinaturas

| Requisição | Mastodon 4.5.23 | GoToSocial 0.22.3 |
| --- | --- | --- |
| Nosso GET do ator ou do outbox deles, sem assinatura | 200 | 401 (busca assinada é obrigatória) |
| Nosso GET, draft-cavage, RSA | 200 | 200 |
| Nosso GET, RFC 9421, RSA | 200 | 401 |
| Nosso POST no inbox deles, draft-cavage, RSA | 202, status criado | 202, status criado |
| Nosso POST, RFC 9421, RSA | 202, status criado | 401 |
| Nosso POST, draft-cavage, ator ed25519 | 401 | Ator não resolve (500 na busca) |
| Nosso POST, RFC 9421, ator ed25519 | 500 | Mesmo resultado |
| O que eles nos mandam | draft-cavage, `rsa-sha256`, `(request-target) host date digest content-type` | draft-cavage, mesmos cabeçalhos |
| GETs sem assinatura que eles nos mandam | Download de mídia | Nenhum |

Todo POST recebido passou na verificação do `httpsig` com draft-cavage, usando a chave buscada no ator do remetente por um GET assinado.

`rsa-sha256` é RSASSA-PKCS1-v1_5 por definição, e esse é o único esquema RSA que o Mastodon e o GoToSocial verificam, então o `httpsig` não pode usar PSS ali. O Sonar acusa isso como S5542. O mantenedor aceitou uma exceção em 2026-12-05 restrita ao `httpsig.go`. Como a análise automática do Sonar ignora `sonar.issue.ignore.multicriteria` no `.sonarcloud.properties`, a exceção fica nas configurações do projeto no SonarCloud.

### Seguir e publicar

| Passo | Mastodon | GoToSocial |
| --- | --- | --- |
| WebFinger + resolução do ator `@brand@paprika.test` | OK; buscou o ator e o outbox | OK; buscou o ator (pede WebFinger só com `Accept: application/jrd+json` e responde 406 a um `Accept` de ActivityStreams) |
| O `Follow` chega ao nosso inbox; nosso `Accept` muda o estado para `following` | OK | OK |
| Destino da entrega | `endpoints.sharedInbox` | `inbox` do usuário (os atores dele não anunciam inbox compartilhado) |
| `Create(Note)` com uma imagem, um `Document` (`application/vnd.paprika.lib+zip`) e um `Link` | Status com cópia local da imagem e o pacote como `unknown` atrás do proxy de mídia; o pacote não foi baixado | Status só com a imagem; o pacote foi baixado e descartado |
| `Create(LibraryVersion)` | 202, ignorado | 500 |
| `Update` do ator (nome novo) | Aplicado | Aplicado |
| `Delete(Note)` com `Tombstone`, objeto respondendo 410 | Status removido | Status mantido (também quando o objeto vai como id simples) |
| Deixar de seguir | `Undo(Follow)` recebido | `Undo(Follow)` recebido |

O GoToSocial também pediu a coleção `featured` do ator e registrou um erro porque o ator não tinha uma. Expor uma coleção `featured` vazia evita esse erro.

### Tamanhos

| Carga | Mastodon | GoToSocial |
| --- | --- | --- |
| Corpo da atividade: 65 KiB, 513 KiB, 1001 KiB | 202 | 202 |
| Corpo da atividade: 1101 KiB, 4097 KiB | 413 | 202 |
| PNG de prévia: 0,3 MiB, 4 MiB | Baixado | Baixado |
| PNG de prévia: 16 MiB, 34 MiB | Não baixado (`unknown`) | Baixado |

Fora da `Note`, esses servidores nunca buscam o pacote, então o tamanho dele só esbarra no limite do próprio Paprika (ADR 0020, seção 1).

## Resultados: gossip e tickets do Iroh

A sonda rodou cinco nós no loopback com relay desligado: uma corrente (`a ← b ← c ← d`) mais um nó que entra atrasado.

| Verificação | Resultado |
| --- | --- |
| Carga útil com o `max_message_size` padrão (4096) | 4055 bytes; anúncios maiores falham no remetente com erro |
| Entrada assinada (ed25519 sobre a entrada em JSON) | 654 bytes; 780 bytes com um ticket Iroh |
| `BlobTicket` com um endereço IPv4 direto | 126 caracteres |
| Três saltos (`a → d`) | 0,5 ms |
| Entrada forjada (outro publicador) e entrada adulterada | Ambas descartadas pela checagem de assinatura de quem recebe |
| Entrada de 3654 bytes | Entregue; 4654 e 8654 bytes recusadas no remetente |
| Nó atrasado, antes de o autor anunciar de novo | Nada |
| Nó atrasado, depois de o autor anunciar de novo | Recebida |
| Rajada de 200 entradas (`a → d`) | Todas as 200 entregues em 99 ms |
| Pacote de 1, 16 e 64 MiB por ticket (`a → d`) | 9 ms, 71 ms, 281 ms; conteúdo conferido |

O limite de 4 KB por entrada do ADR 0020 cabe no padrão do Iroh com folga. O `iroh-gossip` 0.103 e o `iroh-blobs` 0.105 compilam com o `iroh` 1.5 sem mudar nada no `paprika-sync`.

Esta sonda não mediu travessia de NAT nem relays (tudo rodou numa máquina só), enxames com mais de cinco nós, entrada e saída de nós, nem abusos além de assinatura forjada.

## O que muda no ADR 0020

Essas atualizações entraram no ADR 0020 nesta mesma mudança, enquanto ele ainda estava Proposto:

1. Cada ator de biblioteca tem uma chave RSA-2048 para HTTP Signatures, separada da chave ed25519 de quem publica (que assina os pacotes). Requisições de saída usam draft-cavage; requisições de entrada aceitam draft-cavage e RFC 9421.
2. A `Note` de prévia leva a miniatura e um link, nunca o pacote. O pacote viaja só no `LibraryVersion`.
3. `Create(LibraryVersion)` vai só para inboxes cujo NodeInfo informa `paprika`; os demais recebem apenas a `Note`.
4. Atividades ficam abaixo de 1 MiB, o inbox recusa cargas maiores, e a imagem de prévia continua pequena (a miniatura do próprio Paprika, bem abaixo de 16 MB).
5. Objetos retirados respondem 410 Gone, e cada ator tem uma coleção `featured` vazia.

## Próximos passos

- PAP-A-165: o mantenedor aceita o ADR 0020 ou pede mudanças; a questão dos nós bootstrap continua aberta.
- PAP-A-167 (o pacote assinado) não depende de nada daqui e pode começar.
- PAP-A-170 investiga o comportamento do `Delete` no GoToSocial antes de o inbox ir para o produto.
