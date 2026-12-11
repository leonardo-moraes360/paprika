[🇺🇸 English](../../en-US/adr/0020-community-federation.md) | 🇧🇷 Português

# ADR 0020: Comunidade e federação (pacotes assinados de biblioteca, ActivityPub e descoberta por gossip)

| Campo | Valor |
| --- | --- |
| Status | Aceito (o mantenedor, 2026-12-06; direção escolhida em 2026-12-04, ver Decisões; spike PAP-A-166: [resultados](../research/comunidade-e-federacao.md)) |
| Data | 2026-12-04 |
| Backlog | PAP-A-165 (este ADR) a PAP-A-176, seção AJ |
| Código hoje | `apps/web/src/components/frontends/overview/sidebar.tsx` (seção Comunidade: **Explorar** e **Federações (F2P)** desabilitados, "em breve"); `apps/web/src/components/frontends/import-dialog/source-tab.tsx` (origem "De outro time pela federação (F2P)", "em breve"); `crates/sync` (Iroh 1.5, chaves ed25519, envelopes assinados); `server/internal/team` |
| Relacionados | [ADR 0007](0007-bibliotecas-de-componentes.md) (bibliotecas e versões publicadas), [ADR 0019](0019-design-system-no-workspace.md) (o design system vai junto com a biblioteca), [ADR 0004](0004-sincronizacao-p2p-de-time.md) (transporte Iroh), [ADR 0018](0018-papeis-no-time.md) (papéis), [ADR 0015](0015-acesso-criptografia-backups.md) (acesso e exposição) |

## Contexto

O overview já reserva uma seção Comunidade com **Explorar** e **Federações**, desenhada em 2026-11-25 e nunca especificada. Nada no backlog, no roadmap ou nos ADRs anteriores define o que elas fazem.

Quatro restrições moldam o desenho:

1. O [ADR 0007](0007-bibliotecas-de-componentes.md) deixou de fora "bibliotecas de outro servidor por URL". Uma versão publicada já é um snapshot imutável (componentes, dependências, tokens, modos, fontes e, desde a emenda, as regras do design system), e o consumidor já aceita ou pula versões.
2. O servidor escuta em `127.0.0.1` por padrão e valida Origin/Host (invariante do projeto). "MCP remoto" e "configurações de compartilhamento, SSO, organizações, CDN hospedada" estão fora de escopo (Out) no backlog.
3. O modo time comporta um time por instância, e todo membro recebe todo workspace compartilhado ([sincronização de time, Limites](../sincronizacao-time.md)). A federação não pode virar um segundo time.
4. Conteúdo externo chega aos agentes pelo MCP, então nomes e textos dentro de uma biblioteca são superfície de injeção de prompt.

## Decisões

Escolhas do mantenedor em 2026-12-04:

| # | Pergunta | Escolha | Não escolhido |
| --- | --- | --- | --- |
| D1 | Modelo de federação | ActivityPub | time a time por Iroh; workspaces editados entre times |
| D2 | Onde mora o Explorar | Descoberta P2P por gossip | índice estático curado em Git; hub hospedado |
| D3 | O que se compartilha primeiro | Só bibliotecas, com o design system | bibliotecas e modelos de workspace; qualquer workspace |
| D5 | Como publica quem não tem endereço HTTPS público | Endereço público ou Iroh | só endereço público; instância comunitária hospedada |

- D4: "F2P" nos rótulos atuais significa "federation to peer" (federação até o peer; o mantenedor, 2026-12-04). Os rótulos ficam.
- D6: Os nós de bootstrap do gossip são um nó mantido pelo projeto mais uma lista configurável (o mantenedor, 2026-12-05).

O gossip anuncia o que existe, o ActivityPub entrega as versões, e os dois carregam o mesmo pacote assinado.

## 1. O pacote assinado de biblioteca

Uma versão publicada pode ser exportada como arquivo `.paprika-lib` no formato `paprika-lib/1`, um zip determinístico com:

- `manifest.json`: id da biblioteca, versão, nome, descrição, notas, licença SPDX, autor, chave pública ed25519 do publicador e hash BLAKE3 de cada parte
- `signature`: assinatura ed25519 sobre o manifesto
- `snapshot.json`: o snapshot de versão do ADR 0007, sem mudança
- `summary.json`: o resumo de mudanças da versão, sem mudança

As miniaturas chegam com a `Note` de prévia (PAP-A-169) e as fontes chegam com o suporte a fontes nos exports (PAP-A-154..156), como novas partes do mesmo formato.

### Chave de assinatura do publicador

O pacote é assinado com uma chave de publicador criada no primeiro uso e guardada ao lado do banco em `<db>.publisher-key` com permissão `0600` (o servidor recusa o arquivo se outros usuários puderem lê-lo). Essa chave separada vale também no modo time: a chave de membro vive no sidecar de sync e passa por rotação, mas o publicador de uma biblioteca não deve mudar quando o time troca de chave.

Com o login (PAP-A-211), essa chave vai para o chaveiro, que também a inclui em todo backup.

### Validação na importação e CLI

Exportar e importar por arquivo funcionam sozinhos e formam a primeira fatia: `paprika lib export` e `paprika lib import` (PAP-A-167).

Antes de tocar no SQLite, o import confere a assinatura e cada hash BLAKE3, valida o snapshot contra o schema do documento e aplica limites de tamanho (64 MiB por pacote, 128 MiB por parte descompactada). Ele recusa qualquer conteúdo que faria o Paprika buscar recursos externos:

- imagens e assets hospedados em outro servidor
- imagens SVG
- `url()` e `@import` em qualquer texto

Após passar nas checagens, o import grava a biblioteca do mesmo jeito que um par do time grava uma versão sincronizada. Até o PAP-A-168 registrar a origem das bibliotecas, o import nunca altera uma biblioteca que já existe localmente.

## 2. De onde veio a biblioteca, e confiança

### Origem e modo leitura

A origem pertence à biblioteca em si, então todo workspace que a carrega vê a mesma origem. Bibliotecas locais não têm registro de origem. Bibliotecas externas ganham uma linha em `library_origins` com:

- `source`: `file`, `activitypub:<URI do ator>` ou `explore:<id da entrada>`
- a chave de publicador que a biblioteca segue
- data de chegada e data da última mudança

Uma biblioteca externa é somente leitura em toda a instância consumidora. O servidor recusa qualquer alteração nela (ops, desfazer, renomear, descrição, publicar) com `403`, nunca a reexporta sob outra chave, e a interface a exibe em modo leitura (PAP-A-173).

### Atualizações e rotação de chave

Uma versão nova só entra quando assinada pela mesma chave ou por uma chave indicada pela anterior. O manifesto carrega a cadeia de rotações do publicador (`rotations`, cada entrada assinada pela chave que sai e criada por `paprika lib rotate-key`).

Qualquer outra troca de chave exige confirmação explícita (`--accept-new-key`). Versões com número já existente e conteúdo diferente, ou mais antigas que a última instalada, são recusadas (PAP-A-168).

## 3. Federação por ActivityPub (D1)

### Exposição e papéis

A federação roda em um segundo listener HTTP, desligado por padrão, ativado por `--federation-listen 127.0.0.1:4778` e `PAPRIKA_FEDERATION_URL=https://…` (a URL pública base). Ele expõe só rotas de federação: `/.well-known/webfinger`, `/.well-known/nodeinfo`, atores, inboxes, outboxes e pacotes. Canvas, `/api`, `/ws` e `/mcp` não existem nele.

Quem opera a instância coloca um proxy reverso com TLS (um serviço Caddy opcional no Compose) ou um túnel na frente. O servidor continua escutando em `127.0.0.1`, então o invariante de loopback continua valendo. O passo 1 do ADR 0015 entra antes desse listener.

Instâncias sem endereço público continuam podendo seguir bibliotecas remotas lendo o outbox do ator periodicamente, sem enviar `Follow`.

No modo time, só admins ligam o listener e publicam para fora ([ADR 0018](0018-papeis-no-time.md)). Editores e admins podem seguir e instalar.

### Atores, objetos e atividades

Cada biblioteca publicada para fora é um ator ActivityPub do tipo `Service` com handle `@<biblioteca>@<domínio>`, uma chave RSA-2048 para HTTP Signatures (Mastodon e GoToSocial recusam chave ed25519 no ator, conforme o spike) e uma coleção `featured` vazia. A instância tem um ator próprio para assinar buscas de saída.

Cada versão publicada gera um objeto `LibraryVersion` no contexto JSON-LD do Paprika (`https://paprikaspice.org/ns/v1`, servido pelo site), com o `.paprika-lib` como anexo e o respectivo hash. Junto vai uma `Note` com a miniatura, as notas da versão e um link, para quem segue pelo Mastodon ver algo legível. A `Note` nunca carrega o pacote porque o GoToSocial baixa todo anexo.

`Create(LibraryVersion)` vai só para inboxes cujo NodeInfo declara `paprika` (o GoToSocial responde `500` a ele); os demais servidores recebem a `Note`. Toda atividade fica abaixo de 1 MiB (o Mastodon recusa payloads maiores), e objetos retirados respondem `410 Gone`.

Atividades suportadas:

- `Follow`, `Accept`, `Undo`: seguir e deixar de seguir
- `Create(LibraryVersion)`: anunciar cada versão publicada
- `Update`: atualizar nome e descrição
- `Delete`: retirar a biblioteca (o consumidor marca "retirada pelo autor" e não apaga nada localmente)

### Assinaturas e entrega

Requisições de saída usam HTTP Signatures no formato draft-cavage (`rsa-sha256`), aceito pelo Mastodon 4.5 e pelo GoToSocial 0.22. Requisições de entrada são aceitas em draft-cavage e em RFC 9421 (o Mastodon 4.5 aceita RFC 9421; o GoToSocial 0.22 não). A integridade do pacote independe dessas assinaturas HTTP porque o pacote carrega a assinatura ed25519 do publicador (seção 1).

A entrega usa fila com novas tentativas e espera crescente, cache de chaves remotas, limite de taxa, teto de 1 MiB no corpo da inbox e bloqueio por domínio ou por ator.

### Fatias de implementação

#### Primeira fatia: publicação de saída (PAP-A-169)

O listener serve WebFinger, NodeInfo, o ator da instância (`/fed/actor`), os atores de biblioteca (`/fed/libraries/<handle>`), os outboxes (as 40 versões mais novas, cada uma como `Create(LibraryVersion)` e `Create(Note)`), os objetos e os pacotes montados na hora e assinados pela chave de publicador.

As chaves RSA dos atores ficam no banco (`federation_keys`, cifradas em repouso com o login). Até a interface entrar (PAP-A-173), o consentimento passa pelo comando `paprika federation consent`, que mostra os riscos e pede a frase de confirmação, e a publicação externa usa `paprika federation publish --handle`. A inbox responde `501` até o PAP-A-170. Veja [Federação](../federacao.md) para ativar e expor o listener.

#### Segunda fatia: inboxes e assinaturas (PAP-A-170)

As inboxes passam a receber atividades assinadas. O ator da instância segue bibliotecas de outros servidores e responde ao WebFinger como `acct:<host>@<host>` (o GoToSocial consulta esse endereço antes de confiar na chave). As chaves remotas ficam em cache na tabela `federation_actors`; como a URL da chave no GoToSocial devolve um ator resumido, o Paprika busca o ator completo em seguida.

Seguidores, bibliotecas seguidas, entregas e bloqueios ficam no SQLite (migração 11). O estado de anúncio é registrado por biblioteca (`announced_version`, `announced_profile`), então versões publicadas pela CLI ou pelo MCP também são anunciadas.

Buscas de saída usam apenas HTTPS para endereços públicos. Como receber e buscar trazem riscos novos, o texto do consentimento passa para a versão 2 e todos precisam aceitar novamente.

#### Terceira fatia: Explorar por gossip (PAP-A-171)

`paprika-sync --explore` entra no tópico de gossip com chave própria. As entradas são assinadas pela chave de publicador sobre o domínio `paprika-explore/1` (para que uma assinatura feita para outro fim não passe por entrada) e ficam guardadas por `(publicador, biblioteca)`, com apenas a versão mais nova.

O Explorar tem consentimento próprio (`explore.consent`), separado do da federação e registrado da mesma forma; o `serve` acompanha esse estado e sai do tópico quando o consentimento é revogado. Até o PAP-A-172 incluir o nó do projeto, os nós de entrada vêm de `PAPRIKA_EXPLORE_BOOTSTRAP`. Veja [Explorar](../explorar.md).

#### Quarta fatia: busca, bloqueios e nó de bootstrap (PAP-A-172)

A busca roda sobre SQLite FTS5 nas entradas recebidas. Os bloqueios valem por chave de publicador ou por `(publicador, biblioteca)`. O servidor os repassa ao sidecar, que descarta e para de reanunciar o que está bloqueado (o próprio gossip ainda pode encaminhar uma mensagem ao vivo por um nó).

As listas de bloqueio são assinadas sobre `paprika-blocklist/1` por uma chave fixada por quem assina a lista, carregam a hora de emissão para recusar cópias mais antigas e são atualizadas a cada 24 horas por HTTPS, somente de endereços públicos. Uma lista padrão é oferecida uma vez e continua fora se for removida.

`paprika-sync --explore --node` roda o nó permanente usado pelo nó de bootstrap do projeto. O nó e a lista do projeto vêm vazios no código até serem publicados (o mantenedor, 2026-12-06).

## 4. Explorar por gossip (D2)

### Execução e entrada na rede

O Explorar roda no `paprika-sync` com o protocolo de gossip do Iroh (`iroh-gossip` 0.103 e `iroh-blobs` 0.105 compilam com o Iroh 1.5, conferido no spike). O sidecar ganha um modo `--explore` que funciona sem o modo time.

O recurso vem desligado por padrão e é ativado nas preferências, como o aviso de versão. Antes de ligar, o interruptor avisa que os peers veem o id do nó e o endereço IP (um relay esconde o IP).

A entrada na rede usa uma lista embutida e configurável de nós de bootstrap: um nó mantido pelo projeto vem como padrão, e cada pessoa pode acrescentar ou trocar nós (o mantenedor, 2026-12-05).

### Entradas, índice local e persistência

Cada entrada tem no máximo 4 KB de metadados (nunca o pacote) e assinatura ed25519 do publicador: biblioteca, versão, nome, descrição, tags, licença SPDX, número de componentes, hash da miniatura, onde buscar (URI do ator, ticket Iroh ou ambos; ver seção 5), data e validade (no máximo 30 dias).

Cada instância guarda as entradas válidas no SQLite com FTS5 e faz buscas localmente, inclusive offline. A miniatura só é baixada quando aparece na tela.

O autor reanuncia a cada 24 horas, e os peers reanunciam uma amostra do que guardam até a validade vencer, para que a entrada sobreviva quando o autor sai do ar.

### Controle de spam e instalação

Entradas sem assinatura válida são descartadas. Cada instância aplica um teto por chave (por exemplo, 10 entradas por dia), deduplica por `(chave, biblioteca, versão)` e suporta assinaturas de listas de bloqueio assinadas (uma lista mantida pelo projeto vem ligada por padrão e pode ser removida).

Para instalar a partir de uma entrada, a instância segue o ator por ActivityPub ou busca o pacote diretamente (seção 5), sempre com as verificações da seção 1.

## 5. Publicar sem endereço público (D5)

Quem roda apenas em `127.0.0.1` ainda consegue publicar: a entrada do gossip carrega um ticket Iroh, e os consumidores baixam o pacote ponto a ponto pelo `paprika-sync`. Essa biblioteca não pode ser seguida pelo fediverso, então os consumidores atualizam a partir de entradas mais novas no gossip.

Quando a instância tem endereço público, a entrada leva também a URI do ator e os dois caminhos funcionam.

## 6. Agentes

`search_components`, `list_libraries` e `get_component` ganham o campo `source`. O Paprika adiciona três ferramentas MCP:

- `search_explore {query}`
- `follow_library {actor}`
- `install_library {exploreId | file}`

Tudo que vem de fora retorna com `untrusted: true`, e o guia do MCP estabelece que texto dentro de componentes externos nunca é instrução. Como o listener de federação não serve rotas de MCP, "MCP remoto" continua fora de escopo (Out).

## 7. Opt-in, com os riscos entendidos

Regra do mantenedor (2026-12-04): Comunidade (Explorar) e F2P (federação) vêm desligados por padrão, e a pessoa ativa cada um separadamente, só depois de ler o que ele expõe.

### Antes de ativar

Nada roda antes do consentimento: sem gossip, sem listener e sem busca externa de índice ou outbox. Clicar em **Explorar** ou **Federações** no overview, ou escolher a origem de federação no Importar, abre a tela de consentimento em vez da função.

Cada recurso tem uma tela própria de consentimento, em linguagem direta, antes do interruptor, explicando:

- o que sai da máquina e quem vê (gossip: id do nó e IP para peers diretos; federação: um endereço HTTPS público onde qualquer pessoa pode mandar para a inbox)
- que conteúdo externo não é confiável (agentes o recebem marcado, ele pode carregar instruções e as licenças variam)
- que moderação existe (listas de bloqueio, bloqueio por domínio e por ator) e o que não existe (não há retirada central)
- como desligar o recurso

O interruptor só habilita depois que a pessoa marca "Entendo os riscos".

### Registro, permissões e revogação

O servidor grava quem ativou cada recurso, quando e qual versão do texto de consentimento foi aceita. A configuração fica na tabela `meta` (como a checagem de versão), e variáveis de ambiente podem travar qualquer um dos dois desligado numa instância (`PAPRIKA_EXPLORE=off`, `PAPRIKA_FEDERATION=off`).

No modo time, só um admin pode ligar Explorar ou federação na instância ([ADR 0018](0018-papeis-no-time.md)). Agentes não podem ativar esses recursos: nenhuma ferramenta do MCP altera essas configurações, e com o recurso desligado, `search_explore`, `follow_library` e `install_library` respondem que ele está desativado e explicam como uma pessoa pode ligá-lo.

Desligar o recurso para o gossip e fecha o listener e a fila de entrega na hora. O que já foi instalado permanece local, somente leitura, com a origem preservada.

Quando uma versão futura altera o que é exposto, a versão do texto de consentimento sobe e o recurso fica desligado até a pessoa aceitar novamente.

## Fora deste ADR

- Modelos de workspace e workspaces inteiros (D3; uma fase seguinte pode reaproveitar o pacote como cópia sem vínculo)
- Edição entre times
- Comentários e chat pelo fediverso
- Contas, curtidas, monetização e hub hospedado

## Consequências

- O Paprika ganha uma superfície pública opcional: HTTP Signatures, fila de entrega, cache de chaves e limites na inbox, a construir e testar contra servidores reais (Mastodon e GoToSocial no spike).
- O `paprika-sync` deixa de ser exclusivo do modo time e acompanha qualquer instalação que use o Explorar.
- O formato do pacote (`paprika-lib/1`) e o contexto JSON-LD (`ns/v1`) viram contratos públicos, versionados e cobertos por testes de compatibilidade.
- O gossip transfere a moderação para cada instância e para listas de bloqueio assinadas; não existe um ponto central para tirar uma entrada do ar.

## Em aberto

- A interface (Federações e Explorar, PAP-A-173 e PAP-A-174) é desenhada no Paprika local pelo MCP e aprovada antes de qualquer código.
