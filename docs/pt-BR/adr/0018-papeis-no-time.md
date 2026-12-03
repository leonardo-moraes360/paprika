[🇺🇸 English](../../en-US/adr/0018-team-roles.md) | 🇧🇷 Português

# ADR 0018: Papéis no time (quem aprova, quem edita, quem só olha)

- **Status:** Aceito (decisão do mantenedor, 2026-12-03: opção B)
- **Data:** 2026-12-03
- **Backlog:** M "papéis de aprovação" (pool P2), a última parte que falta de "Edição multiusuário em tempo real"
- **Código hoje:** `crates/sync/src/team.rs` (arquivo do time, roster), `crates/sync/src/node.rs` (`on_envs`, `gate_versions`), `crates/sync/src/crdt.rs`, `server/internal/team` (`/api/team/*`), `apps/web/src/editor/regions/team.tsx`

## Contexto

O ADR 0004 deixou "papéis de aprovação" para depois. O que o arquivo do time permite hoje (main `fce8115`):

| Ação                                                       | Quem pode                                                    | Onde                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ |
| Convidar alguém (assinar a entrada de membro)              | **qualquer membro**                                          | `TeamFile::add`, resgate do convite em `node.rs` |
| Editar qualquer workspace compartilhado, pessoas e agentes | **qualquer membro**, e qualquer agente com certificado de um | `Roster::accepts` em `on_envs`                   |
| Compartilhar um workspace com o time                       | qualquer membro                                              | `POST /api/team/share`                           |
| Remover um membro                                          | **só o fundador** (a última chave da cadeia do fundador)     | `TeamFile::remove`                               |
| Sair                                                       | qualquer membro, menos o fundador                            | `TeamFile::leave`                                |
| Trocar a chave                                             | cada membro, para a própria chave                            | `TeamFile::rotate`                               |

Ou seja: um time tem uma pessoa com poder (o fundador), ninguém pode dividir esse poder, o fundador nunca pode
sair, e quem entra pode convidar mais gente e mudar tudo. Não há como trazer um cliente ou um revisor que só olha
ou só comenta.

Dois fatos moldam qualquer resposta:

1. **Não há servidor a quem perguntar.** Cada par decide sozinho se aceita um envelope. Uma regra só vale se todo
   par chega à mesma resposta a partir dos mesmos dados assinados, que hoje são o arquivo do time. Uma regra que só
   a instância do autor aplica é uma dica de interface, não uma permissão.
2. **Um CRDT nunca diz não depois.** O Loro não desfaz uma mudança importada. A remoção já convive com isso: ela
   leva um corte `upto` (por workspace e autor, o último número de sequência ainda aceito), e um par que importou
   envelopes posteriores antes de saber da remoção fica com eles (documentado em sincronizacao-time.md, Limites).
   Qualquer mudança de papel que tira direitos tem a mesma janela.

## Opções

### A. Vários admins, o resto edita

A cadeia do fundador continua, e o arquivo do time ganha admins. Um admin (o fundador ou alguém que um admin
nomeou) convida, remove, nomeia e tira admins. Os demais editam tudo, como hoje, mas não convidam mais.

- Resolve: o poder pode ser dividido, e o fundador pode sair quando houver outro admin.
- Não resolve: ninguém entra só para olhar ou comentar.
- Custo: pequeno. Concessões assinadas como as remoções, o `roster()` passa a conhecer admins, a interface leva
  **Convidar** e **Remover** só para admins.

### B. Papel por membro: admin, editor, comentarista, leitor (recomendada)

A mais um papel em cada membro, checado por todo par ao aceitar um envelope:

| Papel            | Edita o canvas | Comenta (pinos e respostas) | Convida, remove, muda papéis | Compartilha workspace |
| ---------------- | -------------- | --------------------------- | ---------------------------- | --------------------- |
| **admin**        | sim            | sim                         | sim                          | sim                   |
| **editor**       | sim            | sim                         | não                          | sim                   |
| **comentarista** | não            | sim                         | não                          | não                   |
| **leitor**       | não            | não                         | não                          | não                   |

- **Agentes** têm no máximo o papel do seu membro. Um membro também pode limitar os próprios agentes abaixo disso
  (por exemplo, um editor que deixa os agentes só comentarem), escrito no certificado de delegação do agente,
  para que os pares também confiram.
- **O convite leva o papel** escolhido pelo admin que cria o link; quem entra vê o papel na prévia.
- **O que um par impõe:** envelopes de um leitor são recusados; envelopes de um comentarista só são aceitos quando
  mexem em pinos e respostas. Na própria instância, leitor e comentarista recebem o canvas só leitura nos
  workspaces compartilhados (o servidor Go recusa a escrita com um erro claro, no canvas, no HTTP e no MCP), para
  ninguém desenhar algo que todos os outros vão recusar.
- Resolve tudo o que A resolve, mais clientes e revisores que só olham ou comentam.
- Custo: médio. Veja o desenho abaixo.

### C. B mais aprovação de mudanças (portão de revisão)

B, mais workspaces "protegidos" em que as mudanças de um editor não entram direto: viram uma proposta que um admin
(ou um papel novo, **revisor**) aprova ou recusa, como um pull request no canvas.

- Precisa de um ramo por proposta (um fork do Loro guardado ao lado do documento compartilhado), uma visão de diff
  no canvas, merge e tratamento de conflito quando o documento compartilhado andou, e um jeito de agentes
  trabalharem numa proposta.
- É uma funcionalidade à parte, maior que B. Se você quiser, a recomendação é B agora e C num ADR próprio depois,
  em cima dos papéis de B.

## Desenho de B

### Arquivo do time

```json
"roles": [{"key": "<chave>", "role": "commenter", "by": "<chave do admin>", "at": 1795300700,
           "upto": {"<doc>": {"<autor>": 12}}, "sig": "<hex>"}]
```

- Assinado por um admin sobre `paprika-role/1`, time, chave, papel, by, at e o JSON canônico de `upto`; faz merge
  por união, como remoções e rotações.
- **O papel de um membro** é o da sua concessão válida mais recente por `at`; uma concessão só conta se quem
  assinou era admin naquele `at`. Sem concessão: a cadeia do fundador é admin e todos os outros são **editor**, então
  todo time que já existe continua funcionando exatamente como hoje.
- **Entradas de membro** ganham `role` (o papel que o convite levava). Uma entrada só conta se quem assinou era admin
  no seu `at`, a partir da versão que traz os papéis; as entradas que já estão no arquivo continuam válidas.
- **Tirar direitos** (editor para comentarista, comentarista para leitor) leva um corte `upto` tirado do log de quem
  assina, como numa remoção: envelopes até o corte são julgados pelo papel antigo, os seguintes pelo novo. Dar
  direitos não precisa de corte.
- **Admins:** a cadeia do fundador é sempre admin e não pode ser rebaixada nem removida (como hoje). Qualquer admin
  pode nomear e tirar admins e remover quem não é admin. Um admin fora da cadeia do fundador pode sair sozinho.
- **O fundador sair** passa a ser possível quando há pelo menos outro admin: o fundador assina uma passagem (uma
  entrada parecida com a rotação, que move a cadeia do fundador para a chave desse admin) e depois sai. Sem outro
  admin, o fundador continua sem poder sair.

### Checagem dos envelopes

- `Roster::accepts` devolve o papel em vigor para aquele autor e número de sequência; agentes são checados pelo
  menor entre o papel do membro e o limite do certificado.
- **Leitor:** recusado, contado em `rejected` com o motivo `viewer`.
- **Comentarista:** pinos e respostas vão para um documento Loro próprio por workspace (`<doc>/pins`), com
  envelopes e números de sequência próprios. Aí a checagem é uma comparação de texto no `doc` do envelope, sem
  importar o blob num fork para ver o que ele toca. Um envelope de comentarista para o documento do canvas é
  recusado.
- A migração dos pinos para o documento próprio roda uma vez por workspace compartilhado em cada instância, como
  commit dessa instância, e é idempotente. *Nota de implementação (parte 2):* não há commit de migração. O sidecar
  sobrepõe `<doc>/pins` ao documento do canvas, então pinos antigos continuam aparecendo a partir do documento do
  canvas até alguém mudá-los, e toda mudança nova vai para `<doc>/pins` (ver [sincronização de
  time](../sincronizacao-time.md)).

### Versões

Papéis mudam o que todo par aceita, então um par que não os conhece aceitaria o que os outros recusam e divergiria.
As mensagens `hello` e de entrada ganham o formato de time `paprika-team/2`. Um par em `paprika-team/1` é recusado
com o mesmo tipo de erro acionável de um formato de documento diferente (a tabela "Compatibilidade de versões" em
sincronizacao-time.md). Todo mundo do time atualiza junto, como numa troca de formato.

### HTTP, MCP e interface

- `POST /api/team/invites` aceita `role` (padrão `editor`). Novo `PUT /api/team/members/{key}/role` `{role}`.
  `POST /api/team/handover` `{key}` para o fundador. `GET /api/team` informa o papel de cada membro e o desta
  instância.
- Uma escrita que o papel da instância não permite é recusada antes do `applyOps`: HTTP 403, erro de ferramenta no
  MCP dizendo o papel, e o canvas passa para o modo de visualização com um aviso. Workspaces locais, não
  compartilhados, não mudam.
- Aba **Time**: o papel ao lado de cada pessoa, seletor de papel em **Convidar**, **Mudar papel** e **Tornar
  admin** em cada linha para admins, **Passar a fundação** na linha do fundador. A chave atual da cadeia do fundador mostra a etiqueta **Fundador** ao lado do papel **admin**. Desenhado antes de construir
  (regra 6 do AGENTS).

### Entrega

1. Papéis no arquivo do time, checagem no `accepts`, formato de time 2, testes em `crates/sync` (sem mudança de
   interface; todo membro é editor ou admin).
2. Pinos em documento próprio, comentarista e leitor impostos, guarda no Go para escritas, HTTP.
3. Prancha, depois a aba Time e o canvas só leitura.
4. Limite de agentes no certificado, mensagens de erro no MCP, docs.

## Decisões do mantenedor (2026-12-03)

1. **Opção B.** C fica de fora; se quiser um portão de revisão, ele ganha um ADR próprio em cima dos papéis de B.
2. **Só admins convidam.** Um convite assinado por quem não é admin não conta, e a interface só oferece
   **Convidar** para admins.
3. **O fundador continua admin permanente e pode passar a fundação e então sair**, como no desenho acima.
4. **O fundador ganha uma etiqueta extra** (**Fundador**) ao lado do papel **admin**, na aba Time e na lista de
   chaves do time, para todos saberem quem detém a cadeia do fundador.

## Consequências

- Um time pode trazer gente que só olha ou só comenta, dividir o poder de admin e perder o fundador.
- Todos os membros de um time precisam atualizar ao mesmo tempo (formato de time 2).
- Tirar direitos tem a mesma janela da remoção: um par que importou envelopes depois do corte antes de saber da
  mudança fica com eles. As datas vêm do relógio de quem assina, então um admin poderia antedatar uma concessão.
- Os pinos passam para um documento próprio por workspace, o que muda o protocolo de sincronização do time e o
  armazenamento do sidecar (uma migração única).
- Papéis não impedem um membro de ler: todos do time, leitores incluídos, recebem todo workspace compartilhado.
  Esconder um workspace de alguém é não compartilhá-lo com o time.
