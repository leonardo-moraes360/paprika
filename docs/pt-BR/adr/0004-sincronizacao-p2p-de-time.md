[🇺🇸 English](../../en-US/adr/0004-p2p-team-sync.md) | 🇧🇷 Português

# ADR 0004: Sincronização P2P de time (transporte Iroh, CRDT Loro, sidecar em Rust)

- Status: Aceito
- Data: 2026-11-21
- Código: `crates/sync` (sidecar `paprika-sync`), `server/internal/team` (supervisor, diff e aplicação)
- Especificação: [protocolo de sincronização de time](../sincronizacao-time.md)

## Contexto

Um time pequeno quer que cada pessoa rode o próprio Paprika localmente, com os próprios agentes, e veja o restante do time (pessoas e agentes) editando os mesmos workspaces sem um servidor central. O mantenedor já definiu as peças de base:

1. Transporte com [Iroh](https://www.iroh.computer/): conexões QUIC discadas pela chave pública, hole punching, relays como fallback e identidades ed25519.
2. Convergência por CRDT, sem árbitro central. O undo e os lotes precisam virar operações CRDT.
3. Segurança baseada em uma allowlist com as chaves públicas do time (arquivo de time), operações assinadas pelo autor (pessoa ou agente) e convites por link ou QR com prazo de expiração. Papéis de aprovação ficam para depois.

Duas restrições do projeto definem como isso se encaixa no Paprika:

- O servidor é escrito em Go (ADR 0001) e mantém as invariantes do documento: toda mutação passa por `applyOps`, campos desconhecidos são recusados e o core recalcula os dados derivados (cópias de instância, geometria de conectores e caixas de grupos).
- O Iroh é uma biblioteca Rust, sem implementação em Go com suporte e sem binding oficial para Go.

## Decisão

### 1. Ponte: sidecar em Rust (`paprika-sync`) via stdio

Quando a instância pertence a um time, `paprika serve` inicia o `paprika-sync` como processo filho e conversa com ele via stdin e stdout usando JSON delimitado por linha. O sidecar cuida da rede, dos documentos CRDT e das chaves. O servidor Go continua sendo o único que escreve no SQLite e o único lugar onde `applyOps` roda.

Sem o binário do sidecar, o servidor funciona localmente como antes, e os recursos de time respondem `sidecar not found`.

| Opção | Avaliação |
| --- | --- |
| Processo sidecar (escolhida) | Exige compilar e distribuir dois binários. Em troca, o build Go continua em Go puro (`CGO_ENABLED=0`, `modernc.org/sqlite`), uma falha na pilha de rede não derruba o canvas e o sidecar pode ser testado de forma isolada. |
| Bindings iroh-ffi | Os alvos oficiais são Python, Swift, Kotlin e JavaScript. Go exigiria `uniffi-bindgen-go` (de terceiros) e cgo, e a superfície FFI fica atrás da API Rust. |
| Biblioteca estática Rust via cgo | Abre mão do build em Go puro e da compilação cruzada, coloca um runtime Tokio dentro do processo Go e transforma todo panic do Rust em queda do servidor. |
| Reescrever o transporte em Go (quic-go) | O valor do Iroh está em hole punching, relays e busca de endereço pela chave. Reimplementar tudo isso transforma uma ponte de transporte em um projeto completo de rede. |

### 2. CRDT: Loro com `LoroTree` para a árvore de nós

O documento do Paprika é uma árvore cuja estrutura muda o tempo todo com movimentos, agrupamentos, desagrupamentos e páginas. O suporte nativo a uma árvore móvel definiu a escolha do Loro frente ao Automerge.

| Recurso | Loro 1.x | Automerge 0.12 |
| --- | --- | --- |
| Linguagem | Núcleo Rust (bindings JS/WASM, Swift) | Núcleo Rust (JS, C) |
| Árvore com movimentos concorrentes | `LoroTree` nativo: mover é operação CRDT, ciclos são impossíveis por construção e irmãos são ordenados por índice fracionário | Sem tipo árvore; mover equivale a apagar e inserir, então movimentos concorrentes duplicam nós e o app precisa consertar ciclos |
| Merge por campo | `LoroMap` por nó (último a escrever vence por chave) | Map por nó (igual) |
| Exportação incremental | `export(updates a partir de um version vector)`; `import` guarda mudanças fora de ordem | Equivalente |
| Metadados do blob sem importar | `decode_import_blob_meta` informa quais peers o blob traz | Precisa carregar as mudanças |

Como o estado do documento é mapeado no Loro:

- Um `LoroTree` (`nodes`) guarda um nó da árvore para cada nó do Paprika. O pai corresponde a `parentId`, e a ordem entre irmãos corresponde a `children` e `rootIds`. O mapa de metadados de cada nó guarda os campos gravados (`id`, `type`, `name`, `fill` e os demais) como chaves separadas em que o último a escrever vence.
- Estruturas `LoroMap` separadas guardam o nome do documento, `tokens` e `modes`.
- Dados derivados ficam fora da sincronização. Cópias de instância, `x`/`y`/`width`/`height`/`d` de conectores e `width`/`height` de grupos são recalculados por `applyOps` em cada peer, exatamente como ocorre localmente.

### 3. Autoridade do servidor Go sobre a validade

#### Mudanças locais

Depois de cada commit (no canvas, via MCP ou HTTP, seja aplicar, desfazer ou refazer), o pacote de time compara o documento anterior com o novo e envia os campos alterados, movimentos, criações e remoções em um único conjunto de mudanças. O sidecar grava esse conjunto como um commit Loro.

Um lote (várias chamadas MCP com o mesmo `batch`) já é uma única transação, então vira um commit. Um undo é a transação inversa, então vira um commit comum para frente e chega a todos os peers. O undo continua com escopo local: ele reverte apenas transações feitas nesta instância e nunca desfaz edições de outro peer.

#### Mudanças remotas

O sidecar importa as mudanças verificadas e devolve o estado materializado do workspace. O servidor Go transforma a diferença em ops `delete`, `create`, `move`, `update`, `set_tokens` e `rename_document` e as aplica por `applyOps` em uma transação fora da pilha local de undo. Os dados derivados são recalculados ali, e por isso canvas, screenshots e exportações ficam idênticos em todos os peers.

#### Merges inválidos

Duas edições concorrentes válidas ainda podem resultar em um estado que o core recusa (por exemplo, um frame movido para uma página enquanto outro peer converteu o documento em frames soltos). O servidor Go aplica o que é válido, op por op, e informa o restante como aviso de sync. Como o CRDT preserva as duas edições, a próxima edição que produzir um estado válido recupera o documento. Um merge ciente do esquema fica para trabalho futuro.

### 4. Identidade, assinaturas e arquivo de time

#### Chaves e delegação para agentes

Cada instância tem uma chave ed25519 guardada na pasta de dados do sidecar com permissão `0600`. Essa chave é ao mesmo tempo o ID do endpoint Iroh e a chave de membro da pessoa que roda a instância.

Cada agente local (identificado pelo nome do cliente MCP) recebe uma chave própria derivada da chave do membro e um certificado de delegação assinado pelo membro.

#### Envelopes assinados e anti-entropia

Cada conjunto de mudanças viaja em um envelope `{workspace, autor, seq, cert?, update Loro, assinatura}` assinado pelo autor. O peer ID Loro do commit é derivado da chave do autor, e quem recebe confere com `decode_import_blob_meta` se o blob traz apenas mudanças daquele peer. Isso impede que um membro assine mudanças em nome de outra pessoa.

Os peers guardam e repassam os envelopes como foram assinados, então um peer que estava offline recebe a assinatura do autor original de quem tiver a atualização. Ao conectar, a anti-entropia compara os números de sequência por autor.

#### Arquivo de time (allowlist)

O arquivo de time é um conjunto que só cresce de entradas de membro, cada uma assinada por um membro existente (a do fundador é assinada por ele mesmo). Ele é a allowlist: conexões Iroh de chaves fora dele são fechadas antes de qualquer sync, e o sidecar descarta e contabiliza envelopes cujo autor não se encadeia até esse arquivo.

#### Convites

Um link de convite `paprika://join/<time>?…` (também exibido em QR code) traz o endereço de quem convida, um segredo aleatório de uso único e a expiração escolhida. Quem entra disca para quem convidou em um ALPN separado. Quem convidou confere o segredo, verifica a validade, confirma que ele ainda não foi usado e assina a entrada de membro de quem entra. Revogar um convite apaga o segredo.

### 5. Descoberta e relays

O endpoint padrão usa os relays públicos do Iroh e a busca de endereço por DNS. Eles apenas ajudam os peers a se encontrarem e repassam tráfego QUIC cifrado ponta a ponta quando o hole punching falha; nunca veem o conteúdo dos documentos e não têm autoridade sobre o estado do time. Um time pode apontar para o próprio relay. Os testes rodam pelo loopback com relays e busca de endereço desligados.

## Consequências

- A sincronização de time exige dois binários. Compilar esse recurso requer o toolchain Rust, e tanto a imagem Docker quanto as releases entregam o `paprika-sync` ao lado do `paprika`. Uma instância sem o sidecar continua funcionando sozinha.
- Cada documento existe duas vezes em uma instância em time: no SQLite (servido pelo Go) e no estado Loro com seu log de envelopes (onde os peers convergem). O estado do sidecar sempre pode ser reconstruído a partir do SQLite mais o log.
- A semântica do undo muda apenas em time. O undo reverte transações locais, e uma reversão pode falhar em parte se um peer apagou os nós tocados por ela; o servidor informa falhas parciais explicitamente.
- Remoção de membros e rotação de chaves foram adicionadas depois (2026-11-22) como entradas assinadas `removals` e `rotations` no arquivo de time com corte por autor (`upto`); ver docs/pt-BR/sincronizacao-time.md. Os papéis de time vieram com o [ADR 0018](0018-papeis-no-time.md).
- Presença (cursores dos agentes e pessoas online) viaja como mensagens efêmeras nas mesmas conexões e nunca é gravada.
