[🇺🇸 English](../en-US/team-sync.md) | 🇧🇷 Português

# Sincronização de time (peer to peer)

Cada pessoa roda o próprio Paprika com os próprios agentes; as instâncias de um time se acham pelo
[Iroh](https://www.iroh.computer/) e convergem nos mesmos workspaces por um CRDT [Loro](https://loro.dev).
Não há servidor central. Por que é assim: [ADR 0004](adr/0004-sincronizacao-p2p-de-time.md).

```
 máquina da pessoa A                                  máquina da pessoa B
 ┌────────────── paprika serve --team ─────────────┐  ┌────────────── paprika serve --team ─────────────┐
 │ canvas ─ws─┐   agentes ─MCP─┐                    │  │                                                 │
 │            ▼                ▼                    │  │                                                 │
 │       Store (applyOps, SQLite) ◄─► internal/team │  │  internal/team ◄─► Store (applyOps, SQLite)     │
 │                                   │ linhas JSON  │  │       │ linhas JSON                             │
 │                                   ▼              │  │       ▼                                         │
 │                    paprika-sync (Loro, chaves) ◄═╪══╪═► paprika-sync      QUIC: direto ou via relay    │
 └─────────────────────────────────────────────────┘  └─────────────────────────────────────────────────┘
```

## Como rodar

```bash
cargo build --release --manifest-path crates/sync/Cargo.toml
cp crates/sync/target/release/paprika-sync server/bin/      # ao lado do paprika, ou defina PAPRIKA_SYNC
server/bin/paprika serve --team --team-name Ana
```

| Flag | Padrão | Significado |
| --- | --- | --- |
| `--team` | desligado | Sobe o sidecar e entra no modo time. Sem ela (ou sem o binário) o servidor é só local. |
| `--team-dir` | `<db>.team/` | Chave (`key`, modo 0600; com `serve --login` a chave fica no keystore, veja abaixo), arquivo de time, convites e o log de operações. |
| `--team-name` | `$USER` | Como os outros membros veem você. |
| `--team-no-relay` | desligado | Sem relays públicos nem busca de endereço por DNS: só loopback/rede local (testes). |
| `--team-bind` | qualquer | Endereço UDP do endpoint Iroh, por exemplo `127.0.0.1:0`. |

A imagem Docker leva o `paprika-sync` ao lado do `paprika`; no Compose, acrescente o `compose.team.yaml` ([docker.md](docker.md#modo-time)).

## Camadas

| Camada | Onde | O que faz |
| --- | --- | --- |
| Transporte | `crates/sync/src/node.rs`, `proto.rs` | Um endpoint Iroh por instância (a chave dele é a chave de membro). Uma conexão QUIC por peer, um stream bidirecional de frames JSON com prefixo de tamanho no ALPN `paprika/sync/1`. Conexões de chaves fora do time são fechadas antes de qualquer leitura. |
| CRDT | `crates/sync/src/crdt.rs` | Um documento Loro por workspace compartilhado: um `LoroTree` para os nós (campos nos metadados de cada nó da árvore, uma chave em que o último a escrever vence por campo) e mapas para nome, tokens, modos, apontamentos e respostas. Apontamentos não são nós do canvas. |
| Segurança | `crates/sync/src/team.rs`, `envelope.rs`, `keys.rs` | Arquivo de time (allowlist), envelopes assinados, delegação a agentes, convites. |
| Ponte Go | `server/internal/team` | Sobe e supervisiona o sidecar, transforma commits locais em conjuntos de mudanças e estados remotos em transações `applyOps`, serve `/api/team/*` e manda `{type: "team"}` em `/ws`. |

## Protocolo do sidecar (stdio)

O servidor Go escreve um objeto JSON por linha no stdin do sidecar e lê um por linha do stdout dele.
Comandos levam um `id`; o sidecar responde cada um com `{"t": "reply", "id", "ok", "result" | "error"}`.
O resto no stdout é evento. O sidecar termina quando o stdin fecha.

| Comando `t` | Campos | Resultado |
| --- | --- | --- |
| `status` | | `{id, name, fingerprint, app, format, team, peers: [{id, name, state: direct\|relay\|connecting\|offline, rttMs, app, format, presence}], docs, rejected}` |
| `addr` | | Endereço deste endpoint (id mais endereços diretos e URL do relay). |
| `peer.add` | `addr` | Permite e disca um peer pelo endereço (anterior aos times; fica para testes e redes locais). |
| `presence` | `data` | Manda a presença de um agente local para todos os peers conectados. |
| `team.create` | `name` | Cria um time com esta instância como fundadora. |
| `invite.create` | `ttlSecs` | `{link, expiresAt}`: um convite de uso único. |
| `invite.revoke` | | Revoga todos os convites ativos. |
| `invite.inspect` | `link` | `{team, name, inviter, inviterFingerprint, fingerprint, expiresAt, expired}`: o que um link diz, antes de entrar. |
| `join` | `link` | Entra no time do convite; os workspaces compartilhados chegam depois como eventos `remote`. |
| `share` | `doc`, `state`, `author` | Começa a compartilhar um workspace: o estado atual vira o primeiro envelope. |
| `local` | `doc`, `author`, `changes` | Uma transação local gravada, como conjunto de mudanças (abaixo). |
| `member.remove` | `key` | Só quem fundou: assina a remoção desse membro (abaixo) e espalha. `{removed}` |
| `member.leave` | | Este membro assina a própria saída e espalha. `{left}`. Quem fundou não sai. |
| `key.rotate` | | Troca a chave desta instância (abaixo). `{old, new, fingerprint, restart: true}`: o servidor Go reinicia o sidecar. |

| Evento `t` | Campos |
| --- | --- |
| `ready` | `id` (chave pública), `addr` |
| `status` | `status` (mesmo formato do comando), enviado quando muda |
| `peer` | `peer`, `state: connected\|disconnected` |
| `presence` | `peer`, `name`, `data` |
| `remote` | `doc`, `state` (workspace materializado, abaixo), `authors` |
| `rejected` | `peer`, `reason` (fora do time, assinatura inválida, convite usado/vencido/revogado, formato de documento incompatível…) |
| `log` | `level`, `msg` (ex.: warn quando as versões de app diferem mas o formato bate) |
| `joined` | `peer`, `name`: alguém entrou com um convite desta instância |
| `removed` | `peer`: esta instância removeu esse membro |

### Conjunto de mudanças (`local`)

O Go compara o documento antes e depois de um commit e manda, nesta ordem (movimentos antes das remoções, para um nó tirado de um frame apagado sobreviver em todos os peers):

```json
[
  {"k": "create", "id": "n1", "parent": "frame1", "fields": {"type": "rect", "name": "Card", "fill": "$panel"}},
  {"k": "move",   "id": "n2", "parent": null},
  {"k": "set",    "id": "n3", "fields": {"fill": "#fff", "shadow": null}},
  {"k": "order",  "parent": "frame1", "children": ["n2", "n1", "n4"]},
  {"k": "delete", "id": "old"},
  {"k": "tokens", "mode": "", "set": {"accent": "#e04a2b", "old": null}},
  {"k": "name",   "value": "Checkout"}
]
```

`null` remove um campo ou token. `order` vai para cada contêiner cujos filhos (não derivados) mudaram; o
sidecar move nós da árvore até a ordem bater. Dados derivados nunca viajam: cópias de instância,
`x`/`y`/`width`/`height`/`d` de conectores e `width`/`height` de grupos.

Apontamentos viajam no mesmo conjunto de mudanças, e não como nós: `{"k":"pin","id","value"}` (o cabeçalho; `null` remove) e `{"k":"reply","id","value"}` (uma mensagem). Cada resposta é uma chave própria, então dois peers podem acrescentar uma ao mesmo tempo. O cabeçalho do apontamento fica com o último a escrever. O servidor Go grava isso na tabela de apontamentos; não chama `applyOps`.

O que um documento é viaja como `{"k":"meta","key","value"}` no documento do canvas, então só editores e admins escrevem. As chaves são `kind` (`workspace` ou `library`, enviado no `share`; o sidecar recusa uma mudança local que troque o tipo depois de definido) e `description` (a de uma biblioteca). Um documento compartilhado antes de o tipo viajar o recebe na próxima reconciliação de quem o compartilhou. O Go o adota com `Store.AdoptSyncMeta`: um documento que o time compartilha como biblioteca vira biblioteca em todos os peers e aparece em Bibliotecas, e uma biblioteca nunca volta a ser workspace (ADR 0007, PAP-A-149). Sidecars antigos importam o mapa `meta` e o ignoram.

As versões publicadas de uma biblioteca compartilhada viajam como `{"k":"version","key","value"}` num documento próprio, `<doc>/versions` (arquivo de log `<doc>.versions.log`), que só aceita envelopes de editores e admins. A chave é `<fingerprint>@<createdAt>`; o valor é a linha de `library_versions` com o snapshot (`version`, `notes`, `summary`, `snapshot`, `fingerprint`, `actor`, `createdAt`), e uma versão não pode ser removida. `state` e `remote` ganham o mapa `versions`. O Go envia uma versão depois de cada publicação (`Store.OnLibraryPublish`) e no `share`, e adota as do time com `Store.AdoptLibraryVersions`: uma versão que falta entra com o seu número, os componentes e a busca. Duas versões publicadas offline com o mesmo número são ordenadas por `createdAt` e depois pela chave: a mais antiga fica com o número, a outra vai para o próximo número livre no peer que a publicou (os carregamentos dos workspaces dele acompanham) e é enviada de novo, então todos os peers terminam com os mesmos números.

### Estado materializado (`remote`)

`{name, meta, rootIds, nodes: {id: {…campos, parentId, children?}}, tokens, modes}`: o que o documento Loro tem,
na ordem da árvore. O Go transforma a diferença com o próprio documento em ops e as aplica numa transação fora
da pilha local de undo: nós cujo pai mudou se movem primeiro, depois os que sumiram são apagados, um passeio na
ordem da árvore cria os que faltam e põe o resto no lugar, e por fim atualizações de campos, `set_tokens` e
`rename_document` (`server/internal/team/diff.go`). A transação fica com ator `peer:<quem>` e tipo `remote`.
Um workspace que a instância ainda não tem é criado.

## Protocolo entre peers

ALPN `paprika/sync/1`, um stream bidirecional, frames de tamanho `u32` big-endian + JSON (no máximo 64 MiB).

| Mensagem `t` | Campos | Quando |
| --- | --- | --- |
| `hello` | `name`, `addr`, `peers` (endereços dos outros membros), `team`, `have` (`{doc: {autor: seq}}`), `app` (semver do paprika-sync), `format` (formato do documento, ex. `paprika/1`), `teamFormat` (`paprika-team/2`) | Primeiro frame de cada lado. |
| `envs` | `envs: [envelope]` | Envelopes que faltam ao outro lado (depois do `hello`), e cada novo ao vivo. Quem recebe repassa envelopes novos aos outros peers. |
| `team` | `team` | O arquivo de time mudou (alguém entrou). |
| `presence` | `data` | Efêmero; nunca gravado. |

Quando os dois lados discam ao mesmo tempo, fica a conexão discada pelo menor id de endpoint.

### Compatibilidade de versões

Os ALPNs continuam versionados como hoje (`paprika/sync/1`, `paprika/join/1`). Em cada `hello` de sync e em cada pedido/resposta de join, os peers também trocam **app** (versão do pacote `crates/sync`) e **format** (string do formato do documento, a mesma de `packages/core` `FORMAT` / `paprika/1`):

| Caso | Comportamento |
| --- | --- |
| Mesmo `format`, mesmo `app` | Sync / join como de costume. |
| Mesmo `format`, `app` diferente | Sync / join segue; os dois lados emitem um warn com quem, as duas versões de app e que o formato bate. |
| `teamFormat` diferente, ou ausente (um build sem papéis no time) | Recusado do mesmo jeito, com `incompatible team format`: todo membro precisa entender os papéis antes que eles valham. |
| `format` diferente, ou o peer omitiu `format` | Sync / join é recusado. Os dois lados recebem um erro acionável (quem, format/app local vs do peer, como atualizar: mesmo build / imagem Docker, depois reconectar). A conexão de sync fecha com código de aplicação `3`. |

`GET /api/team` (e o payload WebSocket `{type: "team", status}`) expõem `app` / `format` locais no status e o último `app` / `format` conhecido de cada entrada em `peers`.

### Envelope

```json
{"doc": "jlrnsejy1z", "author": "<chave pública>", "seq": 12, "cert": null,
 "blob": "<update Loro em base64>", "sig": "<ed25519 em hex>"}
```

- `sig` cobre `paprika-env/1`, `doc`, `author`, `seq` e o SHA-256 de `blob`.
- O peer id Loro de cada mudança em `blob` vem de `author` (primeiros 8 bytes); quem recebe confere com
  `decode_import_blob_meta` antes de importar, então ninguém assina mudanças feitas com outro peer id.
- `cert` aparece quando o autor é um agente: `{member, agent, name, cap?, sig}`, assinado pelo membro que o roda.
  A chave do agente é derivada da chave do membro e do nome do cliente MCP. `cap` (`editor`, `commenter` ou
  `viewer`) é o limite que o membro põe nos seus agentes, definido com `agents.cap` / `PUT /api/team/agents/cap`;
  um certificado com `cap` é assinado sobre `paprika-cert/2` (os campos do `/1` mais o limite). Todo peer recusa o
  envelope de um agente que o limite não permite, além do papel do próprio membro, e o servidor do membro recusa
  a escrita antes, com o mesmo `403` de um papel. Com `serve --login`, um agente que entra com o próprio token
  (PAP-A-183) leva o nome do token e assina com o escopo do token como `cap`, que substitui o limite da instância
  para esse agente; o comando `local` o leva como `scope`. Ele nunca passa do papel do membro.
- Um envelope é aceito quando o autor é membro, ou um agente com certificado válido de um membro. Senão é
  descartado e contado em `status.rejected`.

## Arquivo de time e convites

```json
{"id": "<hex de 16 bytes>", "name": "Estúdio Norte", "founder": "<chave>", "nonce": "<hex>",
 "members": [{"key": "<chave>", "name": "Ana", "addedBy": "<chave>", "at": 1795300000, "sig": "<hex>"}]}
```

- `id` é o SHA-256 de `paprika-team/1`, da chave do fundador e do nonce (primeiros 16 bytes), então outro
  fundador não consegue reivindicá-lo.
- Uma entrada de membro vale quando `addedBy` é o fundador ou um membro válido e `sig` (sobre
  `paprika-member/1`, id do time, chave, nome, addedBy, at) confere. Juntar dois arquivos de time é a união das
  entradas válidas.
- Um link de convite é `paprika://join/<id do time>?n=<nome do time>&a=<endereço de quem convida, JSON em base64url>&s=<segredo>&e=<expiração, segundos unix>`.
  Quem convida guarda só o SHA-256 do segredo, a expiração e se já foi usado. Quem entra disca para quem
  convidou no ALPN `paprika/join/1` e manda `{team, secret, name, app, format}`; quem convidou confere segredo,
  validade, uso único e compatibilidade de formato, assina a entrada de membro de quem entra e responde com o
  arquivo de time, os endereços dos membros e o próprio `app` / `format`. Quem entra confere as versões de quem
  convidou antes de gravar o arquivo de time.

### Papéis

Todo membro tem um papel ([ADR 0018](adr/0018-papeis-no-time.md)): **admin**, **editor**, **comentarista**
(`commenter`) ou **leitor** (`viewer`). Todo peer o confere ao aceitar um envelope, então um papel é uma
permissão, não uma dica de interface:

| Papel | Escreve o documento do canvas | Escreve `<doc>/pins` | Convida, remove, muda papéis |
| --- | --- | --- | --- |
| admin | sim | sim | sim |
| editor | sim | sim | não |
| comentarista | não | sim | não |
| leitor | não | não | não |

```json
"members":    [{"key": "<chave>", "name": "Bruno", "addedBy": "<chave de admin>", "at": 1795300000, "role": "commenter", "sig": "<hex>"}],
"roles":      [{"key": "<chave>", "role": "viewer", "by": "<chave de admin>", "at": 1795300700, "upto": {"<doc>": {"<autor>": 12}}, "sig": "<hex>"}],
"handovers":  [{"from": "<chave de quem fundou>", "to": "<chave de admin>", "at": 1795300800, "sig": "<hex>"}],
"rolesSince": {"by": "<chave de quem fundou>", "at": 1795300100, "sig": "<hex>"}
```

- **O convite leva um papel** (editor por padrão, nunca admin) e só um admin o cria. Uma entrada de membro com
  `role` é assinada sobre `paprika-member/2` (os campos do `/1` mais o papel) e só conta se quem assinou era admin
  no `at` dela.
- **`rolesSince`** é assinado por quem fundou na primeira vez que um build com papéis abre o time. Entradas sem
  papel feitas antes continuam valendo, então times que já existem mantêm os membros; qualquer entrada depois
  precisa de um admin.
- **Mudanças de papel** (`paprika-role/1`) são assinadas por um admin. O papel de um membro é a última mudança
  válida; sem nenhuma, é o papel do convite, ou editor para entradas antigas. Quem fundou é sempre admin. Tirar
  direitos leva um corte `upto` tirado do log de quem assina, como numa remoção: envelopes até o corte são
  julgados pelo papel antigo, os seguintes pelo novo. Dar direitos não precisa de corte.
- **Passagem** (`paprika-handover/1`, assinada por quem fundou) move a cadeia de fundação para outro admin. Quem
  fundou continua admin e pode então sair.
- A autoridade (cadeia de fundação, admins, remoções, trocas, passagens) é reproduzida em ordem de `at`, então
  uma mudança só conta se quem assinou tinha o direito naquele momento. Uma assinatura nova sempre leva um `at`
  depois de tudo o que está no arquivo do time, então uma ação que segue uma promoção nunca fica datada antes
  dela, mesmo com relógios desencontrados.
- O documento do canvas de um workspace aceita envelopes de editores e admins; `<doc>/pins` também de
  comentaristas. Um envelope recusado conta em `rejected` com o motivo `may not write <doc>`.
- Publicar uma versão de uma biblioteca compartilhada (`publish_library`, `POST /api/libraries/<id>/publish`) passa
  pela mesma checagem de escrita que uma edição: leitor ou comentarista é recusado (HTTP 403), um agente pelo seu teto;
  a simulação (`dryRun`) só lê (PAP-A-149).
- **Os pinos têm documento próprio.** O sidecar divide cada conjunto de mudanças: mudanças `pin` e `reply` vão para
  o documento Loro `<doc>/pins` (arquivo de log `<doc>.pins.log`), o resto para o documento do canvas. Um pino ou
  resposta removido fica guardado como `{"$deleted": true}` para poder vencer um valor mais antigo. `state` e
  `remote` sobrepõem `<doc>/pins` ao documento do canvas, então o Go continua vendo um estado só. Pinos gravados
  antes desta mudança ficam no documento do canvas e continuam aparecendo até alguém mudá-los; a mudança então vai
  para `<doc>/pins`. Não há commit de migração separado. `docs`, `status` e `share` nunca listam nem aceitam um id
  `/pins`.
- **O servidor recusa antes.** A instância de um leitor recusa toda escrita num workspace compartilhado, e a de um
  comentarista toda escrita que não seja comentário, antes de qualquer coisa chegar ao sidecar: o HTTP responde
  `403` (`/api/ops`, renomear o workspace, as rotas de pinos), o MCP e o WebSocket devolvem o erro, que diz o
  papel e manda pedir a um admin. Workspaces não compartilhados continuam editáveis. A conferência dos peers
  continua sendo a que vale.

### Remover membro, trocar chave

O arquivo de time também leva `removals` e `rotations` (fora do JSON enquanto vazios, então arquivos antigos
carregam como estão):

```json
"removals":  [{"key": "<chave>", "by": "<chave de quem fundou>", "at": 1795300500, "upto": {"<doc>": {"<autor>": 12}}, "sig": "<hex>"}],
"rotations": [{"old": "<chave>", "new": "<chave>", "at": 1795300600, "upto": {…}, "sigOld": "<hex>", "sigNew": "<hex>"}]
```

- **Cadeia de fundação:** a chave de quem fundou e cada chave para a qual ela foi trocada ou passada. Qualquer
  admin remove membros; quem funda no momento não pode ser removido e só sai depois de passar a fundação.
- **Remoção** (assinada por um admin, ou por quem sai, sobre `paprika-remove/1`, time, chave, by, at e o JSON canônico de
  `upto`): a chave deixa de ser membro. **Troca** (assinada pela chave antiga *e* pela nova sobre
  `paprika-rotate/1`, …): a chave nova herda nome e direitos, a antiga é aposentada. Vale a primeira troca de
  cada chave antiga; uma troca depois da remoção não conta.
- **`upto`** é o corte: por workspace e chave de autor (a chave do membro e as dos agentes dele), o maior número
  de sequência ainda aceito de uma chave que saiu. Sai do log de quem assina, então quem entra depois ainda
  reproduz o histórico; o que vier depois é recusado (`rejected`). Envelopes do membro removido que quem fundou
  ainda não tinha recebido se perdem para os peers que também não os tinham.
- Entradas de membro só contam se quem assinou não tinha saído antes do `at` delas. Remoções e trocas se fundem
  como membros (união das que têm assinatura válida).
- Uma instância removida fica sabendo pelo arquivo de time, fecha as conexões e mostra o aviso (status
  `team.member: false`); as mudanças dela ficam naquele dispositivo. Os peers fecham a conexão com a chave que saiu.
- **Passos da troca:** o sidecar recusa quando ninguém do time está online (a chave nova não chegaria a
  ninguém), exceto num time de uma pessoa só. Grava a chave nova em `key.next`, salva o arquivo de time, revoga
  os convites ativos (os links levam o endereço antigo), manda o arquivo de time aos peers e responde; o
  servidor Go reinicia o sidecar, que só adota `key.next` na partida se o arquivo de time tiver essa troca. Os
  endereços conhecidos ficam em `addrs.json` para as primeiras conexões.
- **Com `serve --login`** (PAP-A-182): o sidecar só sobe depois que o dono destrava a instância, e recebe a chave
  do membro pelo stdin (`--key-stdin`, uma primeira linha `{"key": "<hex>", "next": "<hex>"}`) vinda do keystore, com o
  nome `iroh`. Uma instância nova nunca grava `key`; numa antiga, o `key` (e o `key.next`) é copiado para o keystore no
  primeiro destravamento, e o arquivo fica até a migração do PAP-A-187. Uma troca de chave devolve o segredo novo só
  ao servidor Go (`nextSecret`, tirado da resposta HTTP), que o guarda como `iroh.next`; a partida seguinte passa os
  dois, o sidecar só adota o próximo se o arquivo de time tiver essa troca e avisa no `ready` (`adopted`), e o servidor
  promove ou descarta. Travar a instância não para um sidecar que já está rodando.
- **Pasta do time cifrada** (PAP-A-186, parte 2): quando o banco é cifrado, a linha da chave também leva
  `"data": "<hex>"`, uma chave aleatória guardada no keystore como `team.data`. O sidecar então sela cada linha de
  `docs/*.log`, o `team.json` e o `invites.json` com XChaCha20-Poly1305 (`paprika-sealed/1:` + base64 do nonce e do
  texto cifrado, com o nome do arquivo como dado associado). Linhas e arquivos em texto claro gravados antes continuam
  sendo lidos e passam a ser selados na próxima gravação; uma pasta selada não sobe sem essa chave nem com outra. O
  `addrs.json`, o teto dos agentes e os arquivos `key` antigos não são selados (endereços, um nome de papel e o que o
  PAP-A-187 remove).

## HTTP e WebSocket

| Rota | |
| --- | --- |
| `GET /api/team` | Status do sidecar. |
| `GET /api/team/addr` | Endereço Iroh desta instância. |
| `POST /api/team/peers` `{addr}` | Permite e disca um peer pelo endereço. |
| `POST /api/team` `{name}` | Cria um time. |
| `POST /api/team/invites` `{ttlSecs, role?}` | Cria um link de convite (só admins). `role`: `editor` (padrão), `commenter` ou `viewer`. |
| `DELETE /api/team/invites` | Revoga os convites ativos. |
| `POST /api/team/invites/inspect` `{link}` | Prévia de um link (time, quem convida, impressão digital, validade). |
| `POST /api/team/join` `{link}` | Entra num time. |
| `POST /api/team/share` `{doc}` | Compartilha um workspace com o time. |
| `DELETE /api/team/members/{key}` | Remove um membro (só admins; não quem fundou). |
| `PUT /api/team/members/{key}/role` `{role}` | Muda o papel de um membro (só admins). |
| `POST /api/team/handover` `{key}` | Passa a fundação para um admin (só quem fundou). |
| `PUT /api/team/agents/cap` `{role}` | Limita os agentes desta instância a `editor`, `commenter` ou `viewer`; `role` vazio tira o limite. O `GET /api/team` informa em `team.agentCap`. |
| `POST /api/team/leave` | Este membro sai do time. Quem fundou passa a fundação antes. |
| `POST /api/team/rotate` | Troca a chave desta instância e reinicia o sidecar. |

O `/ws` manda `{type: "team", status}` sempre que o status muda. Agentes remotos chegam como mensagens
`{type: "presence"}` comuns cujo `agent` começa com `peer:` e cujo `actor` termina com ` @ <pessoa>`, então o
canvas desenha os cursores deles como os locais.

## No canvas

Com `--team`, a barra superior mostra um chip com o pior estado entre os peers (só neste dispositivo, conectando, N online · sincronizado, via relay, offline, chave rejeitada) e o painel direito ganha a aba **Time** ao lado do Inspector (`apps/web/src/editor/regions/team.tsx`):

- sem time: criar um, ou entrar com um link;
- com time: estado da conexão e do sync, um botão para compartilhar o workspace aberto, as pessoas com o caminho de cada uma (direto com RTT, relay, offline) e, sob cada pessoa, os agentes que rodam na instância dela (agentes remotos também ganham cursor no canvas, como `nome @ pessoa`);
- **Convidar**: link e QR, validade (15 min, 1 h, 24 h, 7 dias), contagem regressiva, a impressão digital do time para ler em voz alta, revogar;
- **Entrar**: colar um link, prévia (time, impressão digital, sua chave) antes de entrar, erros claros para link vencido ou usado;
- **Chaves do time**: chaves dos membros, quem adicionou cada uma, os agentes de cada um, membros removidos, operações rejeitadas; **Gerar nova chave** na sua linha e **Remover** nas outras (só quem fundou), cada um com confirmação;
- Na aba Time, admins abrem o menu **…** de uma pessoa para mudar o papel (tirar direitos pede confirmação), passar a fundação (só quem fundou, para um admin) ou **Remover do time**. **Convidar** escolhe o papel com que a pessoa entra, e a sua linha define **Seus agentes podem**. Uma instância removida mostra um aviso e deixa de oferecer convites.
- **Sair do time** fica na sua própria linha quando você não fundou o time. Assina a sua saída. Quem fundou não vê esse botão.

## Limites (v1)

- Um time por instância. Quem não fundou sai por conta própria (`POST /api/team/leave`, uma remoção assinada por si). Quem fundou passa a fundação para outro admin antes.
- Remoção e troca se ordenam pelo `at` do relógio de quem assina; um membro removido poderia antedatar uma
  entrada que ele assina, e um admin poderia antedatar uma mudança de papel. Um peer que importou envelopes
  depois de um corte antes de saber da mudança fica com eles. Papéis não escondem nada: todo membro, leitores
  incluídos, recebe todo workspace compartilhado.
- O undo reverte só transações locais; pode falhar em parte quando um peer apagou o que ele toca.
- Um merge que o core recusa (raro: edições estruturais concorrentes que quebram as regras de páginas) é
  aplicado op por op e o resto é informado; a próxima edição que o torne válido conserta.
- O estado inteiro do workspace atravessa o stdio a cada mudança remota (ok para documentos de alguns milhares
  de nós).
