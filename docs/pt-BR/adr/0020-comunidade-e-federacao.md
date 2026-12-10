[🇺🇸 English](../../en-US/adr/0020-community-federation.md) | 🇧🇷 Português

# ADR 0020: Comunidade e federação (pacotes assinados de biblioteca, ActivityPub e descoberta por gossip)

- **Status:** Aceito (o mantenedor, 2026-12-06; direção escolhida em 2026-12-04, ver Decisões; spike PAP-A-166: [resultados](../research/comunidade-e-federacao.md))
- **Data:** 2026-12-04
- **Backlog:** PAP-A-165 (este ADR) a PAP-A-176, seção AJ
- **Código hoje:** `apps/web/src/components/frontends/overview/sidebar.tsx` (seção Comunidade: **Explorar** e **Federações (F2P)** desabilitados, "em breve"), `apps/web/src/components/frontends/import-dialog/source-tab.tsx` (origem "De outro time pela federação (F2P)", "em breve"), `crates/sync` (Iroh 1.5, chaves ed25519, envelopes assinados), `server/internal/team`
- **Relacionados:** [ADR 0007](0007-bibliotecas-de-componentes.md) (bibliotecas e versões publicadas), [ADR 0019](0019-design-system-no-workspace.md) (o design system vai junto com a biblioteca), [ADR 0004](0004-sincronizacao-p2p-de-time.md) (transporte Iroh), [ADR 0018](0018-papeis-no-time.md) (papéis), [ADR 0015](0015-acesso-criptografia-backups.md) (acesso e exposição)

## Contexto

O overview já reserva uma seção Comunidade com **Explorar** e **Federações**, desenhada em 2026-11-25 e nunca especificada. Nada no backlog, no roadmap ou nos ADRs diz o que elas são.

O que molda a resposta:

1. O [ADR 0007](0007-bibliotecas-de-componentes.md) deixou de fora "bibliotecas de outro servidor por URL". Uma versão publicada já é um snapshot imutável (componentes, dependências, tokens, modos, fontes e, desde a emenda, as regras do design system), e o consumidor já aceita ou pula versões.
2. O servidor liga em `127.0.0.1` por padrão e valida Origin/Host (invariante do projeto). "MCP remoto" e "configurações de compartilhamento, SSO, organizações, CDN hospedada" estão Out no backlog.
3. O modo time é um time por instância, e todo membro recebe todo workspace compartilhado ([sincronização de time, Limites](../sincronizacao-time.md)). Federação não pode ser um segundo time.
4. Conteúdo de fora chega aos agentes pelo MCP, então nomes e textos dentro de uma biblioteca são superfície de injeção de prompt.

## Decisões

As escolhas do mantenedor em 2026-12-04, uma por pergunta:

| # | Pergunta | Escolha | Não escolhido |
| --- | --- | --- | --- |
| D1 | Modelo de federação | **ActivityPub** | time a time por Iroh; workspaces editados entre times |
| D2 | Onde mora o Explorar | **Descoberta P2P por gossip** | índice estático curado em Git; hub hospedado |
| D3 | O que se compartilha primeiro | **Só bibliotecas, com o design system** | bibliotecas e modelos de workspace; qualquer workspace |
| D5 | Como publica quem não tem endereço HTTPS público | **Endereço público ou Iroh** | só endereço público; instância comunitária hospedada |

D4: "F2P" nos rótulos atuais quer dizer **federation to peer**, federação até o peer (o mantenedor, 2026-12-04). Os rótulos ficam.

D6: os nós de bootstrap do gossip são **um nó mantido pelo projeto mais uma lista configurável** (o mantenedor, 2026-12-05).

Em resumo: o gossip diz o que existe, o ActivityPub entrega as versões, e os dois carregam o mesmo pacote assinado.

## 1. O pacote assinado de biblioteca

Uma versão publicada pode ser exportada como arquivo `.paprika-lib`, formato `paprika-lib/1`: um zip determinístico com

- `manifest.json`: id da biblioteca, versão, nome, descrição, notas, licença SPDX, autor, chave pública ed25519 do publicador, hash BLAKE3 de cada parte;
- `signature`: ed25519 sobre o manifesto;
- `snapshot.json`: o snapshot de versão do ADR 0007, sem mudança;
- `summary.json`: o resumo de mudanças da versão, sem mudança.

O pacote é assinado com uma chave de publicador criada no primeiro uso e guardada ao lado do banco, `<db>.publisher-key` (modo 0600, recusada quando outros podem ler), também no modo time: a chave de membro vive no sidecar de sync e é rotacionada, e o publicador de uma biblioteca não deve mudar quando o time troca de chave. Ela vai para o chaveiro com o login (feito no PAP-A-211, que também a põe em todo backup). O import confere a assinatura e cada hash antes de tocar no SQLite, valida o snapshot contra o schema do documento, recusa o que faria o Paprika buscar algo fora (imagens e assets em outro servidor, imagens SVG, `url()` e `@import` em qualquer texto), aplica um teto de tamanho (64 MiB por pacote, 128 MiB por parte descompactada) e grava a biblioteca como um par do time grava uma versão sincronizada. Exportar e importar por arquivo já é útil sozinho e é a primeira fatia: `paprika lib export` e `paprika lib import` (PAP-A-167). As miniaturas chegam com a `Note` de prévia (PAP-A-169) e as fontes com fontes nos exports (PAP-A-154..156), como partes novas do mesmo formato. Até o PAP-A-168 saber de onde veio uma biblioteca, um import nunca mexe numa biblioteca que já existe.

## 2. De onde veio a biblioteca, e confiança

De onde veio uma biblioteca é da biblioteca, não de cada carregamento: uma linha em `library_origins` (`source`: `file`, `activitypub:<URI do ator>` ou `explore:<id da entrada>`; a chave de publicador que ela segue; quando chegou e quando mudou por último) marca uma biblioteca de fora, e uma biblioteca local não tem nenhuma. Todo workspace que a carrega vê a mesma origem. Uma biblioteca de fora é somente leitura no consumidor inteiro: o servidor recusa qualquer mudança nela (ops, desfazer, renomear, descrição, publicar) com 403, ela nunca é exportada de novo sob outra chave, e a interface a mostra em modo leitura (PAP-A-173). Uma versão nova só é aceita assinada pela mesma chave, ou por uma chave para a qual a anterior passou o posto: o manifesto traz a cadeia de rotações do publicador (`rotations`, cada uma assinada pela chave que sai; `paprika lib rotate-key` faz uma). Qualquer outra troca de chave pede confirmação explícita (`--accept-new-key`). Um número de versão que já existe com outro conteúdo, ou mais antigo que o último, é recusado (PAP-A-168).

## 3. Federação por ActivityPub (D1)

- **Exposição.** Um segundo listener, desligado por padrão: `--federation-listen 127.0.0.1:4778` mais `PAPRIKA_FEDERATION_URL=https://…`, a URL pública. Ele serve só rotas de federação: `/.well-known/webfinger`, `/.well-known/nodeinfo`, atores, inboxes, outboxes e pacotes. Canvas, `/api`, `/ws` e `/mcp` não existem nele. A pessoa põe na frente um proxy reverso com TLS (um serviço Caddy opcional no Compose) ou um túnel. O servidor continua ligando em `127.0.0.1`, então o invariante vale; o passo 1 do ADR 0015 entra antes deste listener.
- **Atores.** Cada biblioteca publicada para fora é um ator do tipo `Service`, handle `@<biblioteca>@<domínio>`, com uma chave RSA-2048 para HTTP Signatures (Mastodon e GoToSocial recusam chave ed25519 no ator, segundo o spike) e uma coleção `featured` vazia. A instância tem um ator próprio para assinar buscas.
- **Objetos.** Uma versão é um objeto `LibraryVersion` no contexto JSON-LD do Paprika (`https://paprikaspice.org/ns/v1`, servido pelo site), com o `.paprika-lib` como anexo e o hash dele. Junto vai uma `Note` com a miniatura, as notas da versão e um link, para quem segue pelo Mastodon ver algo legível; a `Note` nunca leva o pacote (o GoToSocial baixa todo anexo). `Create(LibraryVersion)` vai só para inboxes cujo NodeInfo diz `paprika` (o GoToSocial responde 500 a ele); os outros recebem a `Note`. Toda atividade fica abaixo de 1 MiB (o Mastodon recusa mais), e um objeto retirado responde 410 Gone.
- **Atividades.** `Follow`, `Accept`, `Undo` para seguir; `Create(LibraryVersion)` a cada versão publicada; `Update` para nome e descrição; `Delete` para retirar (o consumidor marca "retirada pelo autor"; nada é apagado lá).
- **Assinaturas.** O que sai é assinado com HTTP Signatures no formato draft-cavage (`rsa-sha256`), que o Mastodon 4.5 e o GoToSocial 0.22 aceitam; o que entra é aceito em draft-cavage e em RFC 9421 (o Mastodon 4.5 já aceita RFC 9421, o GoToSocial 0.22 não). A integridade do pacote nunca depende delas: ele leva a assinatura ed25519 do publicador (seção 1).
- **Entrega.** Fila com novas tentativas e espera crescente, cache de chaves remotas, limite de taxa e teto de 1 MiB no corpo do inbox, bloqueio por domínio e por ator.
- **Sem endereço público.** A instância ainda segue lendo o outbox do ator de tempos em tempos, sem mandar `Follow`.
- **Papéis.** No modo time, só admins ligam o listener e publicam para fora ([ADR 0018](0018-papeis-no-time.md)); editores e admins seguem e instalam.
- **Primeira fatia (PAP-A-169).** O listener serve WebFinger, NodeInfo, o ator da instância (`/fed/actor`), os atores de biblioteca (`/fed/libraries/<handle>`), os outboxes (as 40 versões mais novas, cada uma como `Create(LibraryVersion)` e `Create(Note)`), os objetos e os pacotes, montados na hora e assinados pela chave de publicador. As chaves RSA dos atores ficam no banco (`federation_keys`, cifradas em repouso com o login). Até a interface (PAP-A-173), a tela de consentimento é o `paprika federation consent`, que mostra os riscos e pede a frase; publicar fora é `paprika federation publish --handle`. A inbox responde 501 até o PAP-A-170. [Federação](../federacao.md) explica como ligar e expor.
- **Segunda fatia (PAP-A-170).** As inboxes recebem atividades assinadas; o ator da instância segue bibliotecas de outros servidores e responde ao WebFinger como `acct:<host>@<host>` (o GoToSocial procura por ele antes de confiar na chave). As chaves remotas ficam guardadas em `federation_actors`; a URL da chave no GoToSocial serve um ator resumido, então o ator completo é buscado em seguida. Seguidores, bibliotecas seguidas, entregas e bloqueios ficam no SQLite (migração 11); o que os seguidores já sabem é registrado por biblioteca (`announced_version`, `announced_profile`), então uma versão publicada pela CLI ou pelo MCP também é anunciada. Buscas de saída só por https e para endereços públicos. Receber e buscar são riscos novos, então o texto do consentimento passou para a versão 2 e todo mundo aceita de novo.
- **Terceira fatia (PAP-A-171, Explorar).** O `paprika-sync --explore` entra no tópico de gossip com chave própria; as entradas são assinadas pela chave de publicador sobre o domínio `paprika-explore/1`, para uma assinatura feita para outra coisa não passar por entrada, e ficam por (publicador, biblioteca), só a versão mais nova. O Explorar tem consentimento próprio (`explore.consent`), separado do da federação e registrado do mesmo jeito; o `serve` o acompanha e sai do tópico quando ele é revogado. Até o PAP-A-172 trazer o nó do projeto, os nós de entrada vêm de `PAPRIKA_EXPLORE_BOOTSTRAP`. [Explorar](../explorar.md).
- **Quarta fatia (PAP-A-172).** A busca é FTS5 do SQLite sobre as entradas ouvidas. Os bloqueios são por chave de publicador ou por (publicador, biblioteca); o servidor os passa ao sidecar, que descarta e não reanuncia mais o que eles escondem (o próprio gossip ainda pode levar uma mensagem ao vivo por um nó). As listas de bloqueio são assinadas sobre `paprika-blocklist/1` por uma chave que quem assina a lista prende, levam a hora de emissão para uma cópia mais velha ser recusada e são buscadas a cada 24 horas por https e só de endereços públicos. Uma lista padrão é oferecida uma vez e continua fora quando removida. `paprika-sync --explore --node` é o nó permanente que o nó de entrada do projeto roda. O nó e a lista do projeto vêm vazios no código até serem publicados (o mantenedor, 2026-12-06).

## 4. Explorar por gossip (D2)

- **Onde roda.** No `paprika-sync`, com o protocolo de gossip do Iroh (`iroh-gossip` 0.103 e `iroh-blobs` 0.105 compilam com o Iroh 1.5, conferido no spike). O sidecar ganha um modo `--explore` que funciona sem modo time. Desligado por padrão, ligado nas preferências como o aviso de versão; antes de ligar, a opção diz que os peers veem o id do nó e o IP (um relay esconde o IP).
- **Entrada.** No máximo 4 KB, assinada em ed25519 pelo publicador: biblioteca, versão, nome, descrição, tags, licença SPDX, número de componentes, hash da miniatura, onde buscar (URI do ator, ticket Iroh ou os dois, seção 5), data e validade (no máximo 30 dias). Só metadados, nunca o pacote.
- **Índice local.** Cada instância guarda as entradas válidas em SQLite com FTS5 e busca nele, offline também. A miniatura só é baixada quando aparece na tela.
- **Persistência.** O autor reanuncia a cada 24 horas; os peers reanunciam uma amostra do que guardam até a validade, para a entrada sobreviver ao autor fora do ar.
- **Spam e moderação.** Entrada sem assinatura válida é descartada; teto por chave (por exemplo, 10 entradas por dia); deduplicação por (chave, biblioteca, versão); listas de bloqueio assinadas que a pessoa assina para receber, com uma lista do projeto ligada por padrão e removível.
- **Entrada na rede.** Uma lista de nós de bootstrap embutida e configurável: um nó mantido pelo projeto é o padrão, e a pessoa pode acrescentar ou trocar nós (o mantenedor, 2026-12-05).
- **Instalar.** A partir de uma entrada: seguir o ator (ActivityPub) ou buscar o pacote (seção 5), sempre conferido como na seção 1.

## 5. Publicar sem endereço público (D5)

Quem roda só em `127.0.0.1` ainda publica: a entrada do gossip leva um ticket Iroh e o pacote é buscado P2P pelo `paprika-sync`. Essa biblioteca não pode ser seguida pelo fediverso; os consumidores atualizam a partir de entradas mais novas. Com endereço público, a entrada leva também a URI do ator e os dois caminhos funcionam.

## 6. Agentes

`search_components`, `list_libraries` e `get_component` ganham `source`. Ferramentas novas: `search_explore {query}`, `follow_library {actor}`, `install_library {exploreId | file}`. Tudo que vem de fora volta com `untrusted: true`, e o guia do MCP diz que texto dentro de componentes de fora nunca é instrução. O listener novo não serve MCP, então "MCP remoto" continua Out.

## 7. Opt-in, com os riscos entendidos

Regra do mantenedor (2026-12-04): Comunidade (Explorar) e F2P (federação) vêm **desligados**, e a pessoa liga cada um, separadamente, só depois de ler o que ele expõe.

- **Nada roda antes disso.** Nada de gossip, listener ou busca de índice ou outbox. Os itens **Explorar** e **Federações** do overview e a origem de federação no Importar abrem a tela de consentimento em vez da função.
- **Uma tela de consentimento por função**, em palavras simples, antes do interruptor: o que sai da máquina e quem vê (gossip: id do nó e IP para os peers diretos; federação: um endereço HTTPS público, qualquer um pode mandar para o inbox); que conteúdo de fora não é confiável (os agentes o recebem marcado, ele pode carregar instruções, as licenças variam); que moderação existe (listas de bloqueio, bloqueio por domínio e ator) e qual não existe (não há retirada central); como desligar. O interruptor só habilita depois que a pessoa marca "Entendo os riscos".
- **Registrado.** O servidor guarda quem ligou, quando e qual versão do texto de consentimento; a configuração fica na tabela `meta`, como a checagem de versão, e uma variável de ambiente pode travar desligado numa instância (`PAPRIKA_EXPLORE=off`, `PAPRIKA_FEDERATION=off`).
- **Modo time.** Só um admin liga qualquer um dos dois na instância ([ADR 0018](0018-papeis-no-time.md)).
- **Desligar** para o gossip, fecha o listener e a fila de entrega na hora; o que já foi instalado fica, somente leitura, com a origem.
- **Agentes não ligam.** Nenhuma ferramenta do MCP muda essas configurações; com a função desligada, `search_explore`, `follow_library` e `install_library` respondem que ela está desligada e como uma pessoa liga.
- **Risco novo, consentimento novo.** Quando uma versão futura muda o que é exposto, a versão do texto de consentimento sobe e a função fica desligada até a pessoa aceitar de novo.

## Fora deste ADR

Modelos de workspace e workspaces inteiros (D3; uma fase seguinte pode reaproveitar o pacote como cópia sem vínculo), edição entre times, comentários e chat pelo fediverso, contas, curtidas, monetização, hub hospedado.

## Consequências

- O Paprika ganha uma superfície pública opcional: HTTP Signatures, fila de entrega, cache de chaves e limites no inbox, a construir e testar contra servidores reais (Mastodon e GoToSocial no spike).
- O `paprika-sync` deixa de ser só do modo time e vai junto onde o Explorar for usado.
- O formato do pacote (`paprika-lib/1`) e o contexto JSON-LD (`ns/v1`) viram contratos públicos, versionados, com testes de compatibilidade.
- O gossip leva a moderação para cada instância e para as listas de bloqueio assinadas; não há um lugar central para tirar uma entrada do ar.

## Em aberto

- A interface (Federações e Explorar, PAP-A-173 e PAP-A-174) é desenhada no Paprika local pelo MCP e aprovada antes de qualquer código.
