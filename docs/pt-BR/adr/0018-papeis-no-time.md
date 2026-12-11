[🇺🇸 English](../../en-US/adr/0018-team-roles.md) | 🇧🇷 Português

# ADR 0018: Papéis no time (quem aprova, quem edita, quem só olha)

- Status: Aceito (decisão do mantenedor, 2026-12-03: opção B)
- Data: 2026-12-03
- Backlog: M "papéis de aprovação" (pool P2), o último item pendente de "Edição multiusuário em tempo real"
- Código hoje: `crates/sync/src/team.rs` (arquivo do time, roster), `crates/sync/src/node.rs` (`on_envs`, `gate_versions`), `crates/sync/src/crdt.rs`, `server/internal/team` (`/api/team/*`), `apps/web/src/editor/regions/team.tsx`

## Contexto

O ADR 0004 deixou "papéis de aprovação" para depois. No estado atual da `main` (`fce8115`), o arquivo do time define estas permissões:

| Ação | Quem pode | Onde |
| --- | --- | --- |
| Convidar alguém (assinar a entrada de membro) | Qualquer membro | `TeamFile::add`, resgate do convite em `node.rs` |
| Editar qualquer workspace compartilhado, pessoas e agentes | Qualquer membro, e qualquer agente com certificado de um membro | `Roster::accepts` em `on_envs` |
| Compartilhar um workspace com o time | Qualquer membro | `POST /api/team/share` |
| Remover um membro | Só o fundador (a última chave da cadeia do fundador) | `TeamFile::remove` |
| Sair | Qualquer membro, menos o fundador | `TeamFile::leave` |
| Trocar a chave | Cada membro, para a própria chave | `TeamFile::rotate` |

Com essas regras, uma única pessoa concentra todo o poder administrativo (o fundador) e nunca pode sair, enquanto qualquer participante pode convidar mais gente e mudar tudo. Não há como trazer um cliente ou um revisor que só olha ou só comenta.

### Restrições do desenho

Duas propriedades da sincronização de time restringem qualquer solução:

1. Não há servidor central a quem perguntar. Cada par decide sozinho se aceita um envelope. Uma regra de permissão só vale se todo par chegar à mesma resposta a partir dos mesmos dados assinados, que hoje estão no arquivo do time. Uma regra aplicada apenas na instância do autor funciona apenas como dica de interface, porque os demais pares continuariam aceitando o envelope.
2. Um CRDT não recusa mudanças depois de importadas. O Loro não desfaz uma mudança já importada. A remoção de membros já convive com isso usando um corte `upto` (por workspace e autor, o último número de sequência ainda aceito), e um par que importou envelopes posteriores antes de saber da remoção fica com eles (documentado em `sincronizacao-time.md`, Limites). Qualquer mudança de papel que tira direitos tem a mesma janela.

## Opções

### A. Vários admins, o resto edita

A cadeia do fundador continua, e o arquivo do time ganha admins. Um admin (o fundador ou alguém que um admin nomeou) pode convidar membros, remover membros, nomear admins e retirar esse papel. Os demais continuam editando tudo, mas perdem a permissão de convidar.

- Resolve: o poder administrativo pode ser dividido, e o fundador pode sair quando houver outro admin.
- Não resolve: ninguém consegue entrar apenas para olhar ou comentar.
- Custo: pequeno. Concessões são assinadas como remoções, `roster()` passa a reconhecer admins e a interface move **Convidar** e **Remover** para admins.

### B. Papel por membro: admin, editor, comentarista, leitor (recomendada)

Tudo o que está na opção A, somado a um papel em cada membro, checado por todo par ao aceitar um envelope:

| Papel | Edita o canvas | Comenta (pinos e respostas) | Convida, remove, muda papéis | Compartilha workspace |
| --- | --- | --- | --- | --- |
| admin | sim | sim | sim | sim |
| editor | sim | sim | não | sim |
| comentarista | não | sim | não | não |
| leitor | não | não | não | não |

Como os papéis funcionam para agentes, convites e instâncias locais:

- Agentes têm no máximo o papel do seu membro. Cada membro também pode limitar os próprios agentes a um papel menor (por exemplo, um editor que deixa os agentes só comentarem). Esse limite fica gravado no certificado de delegação do agente para que todos os pares também confiram.
- Convites carregam o papel escolhido pelo admin que cria o link, e quem entra vê esse papel na prévia.
- Os pares recusam envelopes de leitores e aceitam envelopes de comentaristas apenas quando mexem em pinos e respostas.
- Na própria instância, leitores e comentaristas recebem o canvas somente leitura nos workspaces compartilhados. O servidor Go recusa escritas proibidas com um erro claro no canvas, no HTTP e no MCP, para que ninguém desenhe algo que os outros pares recusariam.

A opção B resolve tudo o que a opção A resolve e atende clientes e revisores que só olham ou comentam. O custo de implementação é médio.

### C. B mais aprovação de mudanças (portão de revisão)

A opção B somada a workspaces "protegidos", em que as mudanças de um editor viram uma proposta em vez de entrar direto. Um admin (ou um papel novo de revisor) aprova ou recusa a proposta, como um pull request no canvas.

Essa abordagem precisa de um ramo por proposta (um fork do Loro guardado ao lado do documento compartilhado), uma visão de diff no canvas, merge e tratamento de conflito quando o documento compartilhado avança, e um jeito de agentes trabalharem numa proposta.

É uma funcionalidade à parte, maior que a opção B. Se for necessária no futuro, a recomendação é implementar a opção B agora e tratar a opção C em um ADR próprio, em cima dos papéis de B.

## Desenho de B

### Arquivo do time

As concessões de papel ficam num array `roles` no arquivo do time:

```json
"roles": [{"key": "<chave>", "role": "commenter", "by": "<chave do admin>", "at": 1795300700,
           "upto": {"<doc>": {"<autor>": 12}}, "sig": "<hex>"}]
```

#### Formato da entrada e assinatura

Um admin assina cada concessão sobre `paprika-role/1`, o time, a chave (`key`), o papel (`role`), `by`, `at` e o JSON canônico de `upto`. As entradas de papel fazem merge por união, como remoções e rotações de chave.

As entradas de membro ganham o campo `role` com o papel trazido pelo convite. A partir da versão que introduz os papéis, uma entrada de membro só conta se quem assinou era admin no seu `at`. Entradas que já estão no arquivo continuam válidas.

#### Resolução do papel de um membro

O papel ativo de um membro vem da sua concessão válida mais recente por `at`. Uma concessão só conta se quem assinou era admin naquele `at`. Sem concessão, a cadeia do fundador é `admin` e todos os outros são `editor`, então os times existentes continuam funcionando como hoje.

#### Retirada de direitos

Rebaixar um membro (de editor para comentarista, ou de comentarista para leitor) leva um corte `upto` tirado do log de quem assina, como numa remoção. Envelopes até o corte são julgados pelo papel antigo, e os seguintes pelo novo. Dar mais direitos não precisa de corte.

#### Admins e passagem da fundação

A cadeia do fundador continua sendo admin permanente e não pode ser rebaixada nem removida. Qualquer admin pode nomear ou tirar outros admins e remover quem não é admin. Um admin fora da cadeia do fundador pode sair sozinho.

O fundador passa a poder sair quando há pelo menos outro admin. Para isso, ele assina uma passagem (uma entrada parecida com a rotação, que move a cadeia do fundador para a chave desse admin) e depois sai. Sem outro admin, o fundador continua sem poder sair.

### Checagem dos envelopes

`Roster::accepts` devolve o papel em vigor para aquele autor e número de sequência. Para agentes, a checagem considera o menor entre o papel do membro e o limite no certificado de delegação.

- Leitor: os envelopes são recusados e contados em `rejected` com o motivo `viewer`.
- Comentarista: pinos e respostas passam para um documento Loro próprio por workspace (`<doc>/pins`), com envelopes e números de sequência próprios. A checagem de um envelope de comentarista se resume a uma comparação de texto no campo `doc` do envelope, sem importar o blob num fork para ver o que ele toca. Qualquer envelope de comentarista destinado ao documento do canvas é recusado.

O desenho inicial previa migrar os pinos para o documento próprio uma vez por workspace compartilhado em cada instância, como um commit idempotente dessa instância.

Nota de implementação (parte 2): não há commit de migração. O sidecar sobrepõe `<doc>/pins` ao documento do canvas, então pinos antigos continuam aparecendo a partir do documento do canvas até alguém mudá-los, e toda mudança nova vai para `<doc>/pins` (ver [sincronização de time](../sincronizacao-time.md)).

### Versões

Como os papéis mudam o que todo par aceita, um par que não os conhece aceitaria o que os outros recusam e divergiria.

As mensagens `hello` e de entrada ganham o formato de time `paprika-team/2`. Pares em `paprika-team/1` são recusados com o mesmo tipo de erro acionável usado para um formato de documento diferente (ver a tabela "Compatibilidade de versões" em `sincronizacao-time.md`). Todo mundo do time atualiza junto, como em qualquer troca de formato.

### HTTP, MCP e interface

#### API HTTP

- `POST /api/team/invites`: aceita `role` (padrão `editor`).
- `PUT /api/team/members/{key}/role`: altera o papel de um membro com `{role}` (novo endpoint).
- `POST /api/team/handover`: transfere a cadeia do fundador com `{key}` (somente fundador).
- `GET /api/team`: informa o papel de cada membro e o papel desta instância.

#### Bloqueio de escritas

O servidor recusa antes do `applyOps` qualquer escrita que o papel da instância não permite:

- HTTP devolve status 403.
- MCP devolve um erro de ferramenta indicando o papel.
- O canvas muda para o modo de visualização com um aviso.

Workspaces locais, não compartilhados, não mudam.

#### Interface (aba Time)

- Exibe o papel ao lado de cada pessoa, com a etiqueta **Fundador** junto ao papel **admin** na chave atual da cadeia do fundador.
- Inclui um seletor de papel em **Convidar**.
- Disponibiliza **Mudar papel** e **Tornar admin** em cada linha para admins.
- Coloca **Passar a fundação** na linha do fundador.

A interface é desenhada antes da implementação (regra 6 do AGENTS).

### Entrega

1. Papéis no arquivo do time, checagem em `accepts`, formato de time 2 e testes em `crates/sync` (sem mudança de interface; todo membro é editor ou admin).
2. Pinos em documento próprio, aplicação das regras de comentarista e leitor, guarda no Go para escritas e endpoints HTTP.
3. Prancha de desenho, depois a aba **Time** e o canvas somente leitura.
4. Limite de agentes nos certificados de delegação, mensagens de erro no MCP e documentação.

## Decisões do mantenedor (2026-12-03)

1. A opção B foi aceita. A opção C fica de fora; se um portão de revisão for necessário no futuro, ele ganha um ADR próprio em cima dos papéis de B.
2. Só admins convidam. Um convite assinado por quem não é admin não conta, e a interface mostra **Convidar** apenas para admins.
3. O fundador continua como admin permanente e pode passar a fundação antes de sair.
4. O fundador ganha a etiqueta extra **Fundador** ao lado do papel **admin**, na aba **Time** e na lista de chaves do time, para todos saberem quem detém a cadeia do fundador.

## Consequências

- Um time pode trazer pessoas que só olham ou só comentam, dividir o poder de admin e continuar depois que o fundador sair.
- Todos os membros de um time precisam atualizar ao mesmo tempo (formato de time 2).
- Tirar direitos tem a mesma janela da remoção: um par que importou envelopes depois do corte antes de saber da mudança fica com eles. As datas vêm do relógio de quem assina, então um admin poderia antedatar uma concessão.
- Os pinos passam para um documento próprio por workspace, o que muda o protocolo de sincronização do time e o armazenamento do sidecar (uma migração única).
- Papéis não impedem um membro de ler: todos do time, leitores incluídos, recebem todo workspace compartilhado. Para esconder um workspace de alguém, não o compartilhe com o time.
