[🇺🇸 English](../../en-US/research/community-federation.md) | 🇧🇷 Português

# Spike: HTTP Signatures, ActivityPub e gossip para comunidade e federação

PAP-A-166, o spike que o [ADR 0020](../adr/0020-comunidade-e-federacao.md) espera. Ele confere, com software rodando em vez de documentação, o que a federação por ActivityPub (D1) e o Explorar por gossip (D2) precisam de cada lado:

- HTTP Signatures em Go, no formato que o Mastodon aceita (draft-cavage) e na RFC 9421, contra um Mastodon e um GoToSocial locais;
- seguir, aceitar, publicar, renomear, retirar e deixar de seguir entre esses servidores e um ator com a forma do Paprika;
- o maior corpo e o maior anexo que cada servidor aceita;
- gossip do Iroh com o Iroh 1.5 que o `paprika-sync` já usa, e buscar um pacote por um ticket Iroh.

Base: `main` em 36ab1ff, 2026-12-05. Mastodon 4.5.23 (`tootsuite/mastodon:v4.5`), GoToSocial 0.22.3, Go 1.26, `iroh` 1.5.0, `iroh-gossip` 0.103.0, `iroh-blobs` 0.105.0.

## Resumo

- **O plano do ADR 0020 se sustenta.** Um ator do Paprika escrito do zero em Go seguiu, foi seguido, publicou, mudou de nome e retirou publicação no Mastodon e no GoToSocial. O gossip levou entradas assinadas por três saltos em menos de um milissegundo no loopback, descartou as forjadas, e um pacote de 64 MiB chegou por ticket Iroh em 0,28 s.
- **A chave de HTTP Signatures tem de ser RSA.** Nenhum dos dois aceita chave ed25519 no ator: o Mastodon responde 401 (draft-cavage) ou 500 (RFC 9421), e o GoToSocial nem consegue resolver o ator. RSA-2048 com draft-cavage funciona nos dois. A chave ed25519 de quem publica continua assinando o pacote (ADR 0020, seção 1), então cada ator de biblioteca tem duas chaves.
- **Assinar o que sai com draft-cavage; aceitar os dois formatos na entrada.** O Mastodon 4.5 já aceita RFC 9421 em GETs e POSTs que recebe; o GoToSocial 0.22 recusa (401). Os dois ainda assinam tudo o que enviam com draft-cavage.
- **Não anexar o pacote à `Note`.** O GoToSocial baixa todo anexo de um status, inclusive o `.paprika-lib`, e depois o descarta; o Mastodon o guarda como anexo "unknown" atrás do proxy de mídia. O pacote vai só no `LibraryVersion`.
- **Mandar `Create(LibraryVersion)` só para instâncias do Paprika.** O Mastodon aceita e ignora (202); o GoToSocial responde **500**. O software de quem recebe vem do NodeInfo.
- **Toda atividade abaixo de 1 MiB** e a imagem de prévia bem abaixo de 16 MB. O Mastodon recusa corpos acima de 1 MiB (413) e não baixa imagens acima de 16 MB; o GoToSocial aceitou corpos de 4 MiB e uma imagem de 34 MiB.
- **O gossip não tem memória.** Um nó que entra depois de um anúncio nunca o vê; só recebe a entrada quando alguém anuncia de novo. O reanúncio (seção 4 do ADR) é obrigatório, não otimização.
- **Em aberto:** o GoToSocial manteve um status depois do nosso `Delete`, com o objeto respondendo 410, enquanto o Mastodon o removeu. Fica para o PAP-A-170.

## O que foi construído

| Peça | Onde | Vai para o produto? |
| --- | --- | --- |
| `httpsig`: assina e verifica draft-cavage (`rsa-sha256`, `hs2019`) e RFC 9421 (`rsa-v1_5-sha256`, `ed25519`), `Digest` e `Content-Digest` (RFC 9530), um parser pequeno de Structured Fields, funções de PEM | `server/internal/federation/httpsig` | Sim, como base do PAP-A-169 e do PAP-A-170. Testes unitários, inclusive o vetor ed25519 da RFC 9421 (B.2.6). Ainda não está ligado a nenhuma rota. |
| Laboratório: Mastodon, Sidekiq, Postgres, Redis, GoToSocial e Caddy com uma CA local, mais um teste Go que faz o papel de uma instância do Paprika com três atores (`instance`, `brand` com RSA, `edlib` com ed25519) | `server/internal/federation/lab` (`lab.sh`, `compose.yaml`, `Caddyfile`, `*_test.go` atrás da build tag `fedlab`) | Não. A CI e o `go test ./...` não o compilam. |
| Sonda do Explorar: nós no loopback com gossip e blobs, entradas assinadas, tickets, tempos | `crates/explore-spike` (com `Cargo.lock` próprio, fora da CI) | Não. |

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

Cada contêiner confia na CA do Caddy do laboratório por `SSL_CERT_FILE`. O Mastodon precisa de `ALLOWED_PRIVATE_ADDRESSES` e o GoToSocial de `GTS_HTTP_CLIENT_ALLOW_IPS` para falar com endereços privados, e o limite de requisições do GoToSocial fica desligado para o teste poder consultar em laço.

## Resultados: ActivityPub

### Assinaturas

| Requisição | Mastodon 4.5.23 | GoToSocial 0.22.3 |
| --- | --- | --- |
| Nosso GET do ator ou do outbox deles, sem assinatura | 200 | 401 (busca assinada é obrigatória) |
| Nosso GET, draft-cavage, RSA | 200 | 200 |
| Nosso GET, RFC 9421, RSA | 200 | 401 |
| Nosso POST no inbox deles, draft-cavage, RSA | 202, status criado | 202, status criado |
| Nosso POST, RFC 9421, RSA | 202, status criado | 401 |
| Nosso POST, draft-cavage, ator ed25519 | 401 | o ator não resolve (500 na busca) |
| Nosso POST, RFC 9421, ator ed25519 | 500 | idem |
| O que eles nos mandam | draft-cavage, `rsa-sha256`, `(request-target) host date digest content-type` | draft-cavage, os mesmos cabeçalhos |
| GETs sem assinatura que eles nos mandam | download de mídia | nenhum |

`rsa-sha256` é RSASSA-PKCS1-v1_5 por definição, e é o único esquema RSA que o Mastodon e o GoToSocial verificam, então o `httpsig` não pode usar PSS ali. O Sonar acusa isso como S5542; o mantenedor a aceitou (2026-12-05) como exceção dessa regra restrita ao `httpsig.go`. A análise automática do Sonar ignora `sonar.issue.ignore.multicriteria` no `.sonarcloud.properties`, então a exceção fica nas configurações do projeto no SonarCloud.

Todo POST recebido foi verificado pelo `httpsig` (draft-cavage, com a chave buscada no ator de quem enviou por um GET assinado).

### Seguir e publicar

| Passo | Mastodon | GoToSocial |
| --- | --- | --- |
| WebFinger + resolução do ator `@brand@paprika.test` | ok; buscou o ator e o outbox | ok; buscou o ator (ele pede WebFinger só com `Accept: application/jrd+json` e responde 406 a um `Accept` de ActivityStreams) |
| O `Follow` chega ao nosso inbox; o nosso `Accept` vira `following` | ok | ok |
| Destino da entrega | `endpoints.sharedInbox` | o `inbox` do usuário (os atores dele não anunciam inbox compartilhado) |
| `Create(Note)` com uma imagem, um `Document` (`application/vnd.paprika.lib+zip`) e um `Link` | status com a imagem (cópia local) e o pacote como `unknown`, servido pelo proxy de mídia; o pacote não foi baixado | status só com a imagem; **o pacote foi baixado** e descartado |
| `Create(LibraryVersion)` | 202, ignorado | **500** |
| `Update` do ator (nome novo) | aplicado | aplicado |
| `Delete(Note)` com `Tombstone`, objeto respondendo 410 | status removido | **status mantido** (também com o objeto como id simples) |
| Deixar de seguir | `Undo(Follow)` recebido | `Undo(Follow)` recebido |

O GoToSocial também pediu a coleção `featured` do ator e registrou um erro porque o ator não tem uma; uma `featured` vazia resolve.

### Tamanhos

| Carga | Mastodon | GoToSocial |
| --- | --- | --- |
| Corpo da atividade com 65 KiB, 513 KiB, 1001 KiB | 202 | 202 |
| Corpo com 1101 KiB, 4097 KiB | **413** | 202 |
| PNG de prévia com 0,3 MiB, 4 MiB | baixado | baixado |
| PNG de prévia com 16 MiB, 34 MiB | não baixado (`unknown`) | baixado |

Fora da `Note`, esses servidores nunca buscam o pacote, então o tamanho dele só esbarra no limite do próprio Paprika (ADR 0020, seção 1).

## Resultados: gossip e tickets do Iroh

Cinco nós no loopback, relay desligado, uma corrente a ← b ← c ← d mais um nó que entra atrasado.

| Verificação | Resultado |
| --- | --- |
| Carga útil com o `max_message_size` padrão (4096) | 4055 bytes; um anúncio maior falha no remetente com erro |
| Entrada assinada (ed25519 sobre a entrada em JSON) | 654 bytes; 780 com um ticket Iroh |
| `BlobTicket` com um endereço IPv4 direto | 126 caracteres |
| a → d, três saltos | 0,5 ms |
| Entrada forjada (outro publicador) e entrada adulterada | as duas descartadas pela checagem de assinatura de quem recebe |
| Entrada de 3654 bytes | entregue; 4654 e 8654 bytes recusadas no remetente |
| Nó atrasado, antes de o autor anunciar de novo | nada |
| Nó atrasado, depois de o autor anunciar de novo | recebida |
| Rajada de 200 entradas a → d | as 200 em 99 ms |
| Pacote de 1, 16 e 64 MiB por ticket, a → d | 9 ms, 71 ms, 281 ms; conteúdo conferido |

O limite de 4 KB por entrada do ADR cabe no padrão do Iroh com folga. O `iroh-gossip` 0.103 e o `iroh-blobs` 0.105 compilam com o `iroh` 1.5 sem mudar nada no `paprika-sync`.

Não medido aqui: travessia de NAT e relays (tudo rodou numa máquina só), um enxame com mais de cinco nós, entrada e saída de nós, e abusos além de assinatura forjada.

## O que muda no ADR 0020

Aplicado ao ADR nesta mesma mudança, enquanto ele ainda está Proposto:

1. Cada ator de biblioteca tem uma **chave RSA-2048 para HTTP Signatures**, separada da chave ed25519 de quem publica, que assina os pacotes. O que sai usa draft-cavage; o que entra é aceito em draft-cavage e em RFC 9421.
2. A `Note` de prévia leva a miniatura e um link, **nunca o pacote**. O pacote viaja só no `LibraryVersion`.
3. `Create(LibraryVersion)` vai só para inboxes cujo NodeInfo diz `paprika`; os outros recebem a `Note`.
4. Atividades ficam **abaixo de 1 MiB**, o inbox recusa mais que isso, e a imagem de prévia é pequena (a miniatura do próprio Paprika, bem abaixo de 16 MB).
5. Objetos retirados respondem **410 Gone**, e o ator tem uma coleção `featured` vazia.

## Próximos passos

- PAP-A-165: o mantenedor aceita o ADR 0020 ou pede mudanças; a questão dos nós bootstrap continua aberta.
- PAP-A-167 (o pacote assinado) não depende de nada daqui e pode começar.
- PAP-A-170 investiga o `Delete` no GoToSocial antes de o inbox ir para o produto.
