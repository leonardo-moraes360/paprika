[🇺🇸 English](../../en-US/adr/0014-sqlite-migrations-goose.md) | 🇧🇷 Português

# ADR 0014: Migrações do SQLite com goose

- Status: Aceito (escolha do mantenedor, 2026-12-02: goose em vez de golang-migrate e de um runner próprio)
- Data: 2026-12-02
- Código: `server/internal/server/migrate.go`, `server/internal/server/migrations/`, `server/go.mod`

## Contexto

Antes deste ADR, o `OpenDB` executava o esquema inteiro com `CREATE TABLE/INDEX IF NOT EXISTS` a cada abertura e rodava três `ALTER TABLE ADD COLUMN` protegidos por `pragma_table_info` (`history.meta`, `documents.archived` e `documents.folder_id`). Ele também gravava `meta.schema_version = '3'`, embora nada lesse esse valor, e mantinha as tabelas de pinos em um segundo bloco (`pinsSQL`).

Esse modelo trazia quatro problemas:

1. Um binário antigo conseguia abrir um banco mais novo sem aviso.
2. Não havia onde colocar migrações de dados, como reescrever o JSON de `nodes.data` ou migrar as linhas de camada de sprite do PAP-A-124.
3. Uma falha no meio mantinha o que já tinha rodado.
4. Rodar `paprika serve` e `paprika mcp` sobre o mesmo arquivo podia checar e alterar a mesma coluna ao mesmo tempo.

### Opções avaliadas

O mantenedor pediu uma avaliação do golang-migrate. Um spike numa cópia do `server` (go 1.26, `CGO_ENABLED=0`, binário sem símbolos) mediu três opções:

| Critério | golang-migrate v4.20.1 | goose v3 | Runner próprio |
|---|---|---|---|
| Go puro sobre `modernc.org/sqlite` | Sim (`database/sqlite`) | Sim (`DialectSQLite3`, qualquer driver) | Sim |
| Tamanho do binário | +0,5 MB | +1,1 MB (v3.30.2) | 0 |
| Migração que falha | Desfeita, mas a versão fica `dirty`; a próxima abertura falha até um `migrate force` manual | Desfeita; a versão permanece igual; a próxima abertura tenta de novo | Desfeita; tenta de novo na próxima abertura |
| Migrações em Go | Não | Sim | Sim |
| Binário antigo, banco mais novo | Recusa com erro cru | Não detecta | Recusa |
| Trava entre processos no SQLite | Só em memória | Nenhuma (lockers só para Postgres e MySQL) | Pelo SQLite |

## Decisão

O mantenedor escolheu o goose (`github.com/pressly/goose/v3`), usando a API de Provider.

### Migrações embutidas e esquema base

As migrações ficam em `server/internal/server/migrations/` e são embutidas com `embed.FS`, então o binário e a imagem `FROM scratch` não precisam de arquivos externos. As versões são inteiros sequenciais. Migrações SQL usam o formato `NNNNN_nome.sql` com `-- +goose Up`; migrações em Go são registradas em `goMigrations` com `goose.NewGoMigration` e rodam dentro de uma transação.

A Migração 1 (`00001_baseline.sql`) contém o esquema completo de 2026-12-02, todo com `IF NOT EXISTS`. A Migração 2 (Go, `legacyColumns`) adiciona as três colunas que bancos antigos podem não ter. Um banco da v0.1.0 (sem `goose_db_version`) roda as duas migrações e mantém os dados; um banco criado por esta versão roda as duas sobre um arquivo vazio.

`meta.schema_version` deixa de ser gravado, embora as linhas existentes continuem lá. `goose_db_version` passa a ser a fonte da versão do esquema.

### Verificação de versão na abertura

Ao abrir o banco, o `migrateDB` compara a maior versão aplicada com a maior versão embutida:

- Iguais: nada mais roda (sem trava e sem chamar o goose).
- Maior no banco: o `OpenDB` falha com `ErrNewerDatabase` e pede para atualizar o Paprika ou restaurar um backup.
- Menor no banco: o `migrateDB` pega a trava, confere a versão de novo, faz backup do arquivo e roda `Provider.Up`.

### Trava entre processos

O goose não tem locker para SQLite, então a tabela `paprika_migration_lock` guarda uma única linha com dono e validade de 2 min. Um processo pega a trava com um único `INSERT … ON CONFLICT DO UPDATE … WHERE expires_at < agora`, serializado pelo próprio SQLite.

Um processo em espera tenta por até 30 s. Se o processo dono morrer e a validade vencer, outro processo assume a trava.

### Backups em vez de migrações de descida

O passo de descida é opcional no goose, e o Paprika não o escreve. Antes de migrar um banco que já tem `documents`, o `OpenDB` roda `VACUUM INTO <db>.v<de>-to-v<para>.<hora UTC>.bak`.

Se o backup falhar, nada migra. Voltar de versão significa restaurar esse arquivo de backup.

### Versão fixa do goose

O goose fica fixado na v3.29.0. A série v3.30.x exige `modernc.org/libc` v1.80.2, enquanto `modernc.org/sqlite` v1.63/v1.64 é compilado contra a v1.80.1, e o modernc exige exatamente a versão de libc que o sqlite indica. Como a v3.29.0 pede versões mais antigas dos dois, as versões do projeto prevalecem.

Antes de subir o goose, confira se o `go mod tidy` mantém o `modernc.org/libc` na versão indicada no `go.mod` do `modernc.org/sqlite`.

## Consequências

- O modo time não muda: cada par migra o próprio banco, já que os pares trocam ops Loro em vez de SQL.
- Abrir um banco em dia ficou mais rápido: o `OpenDB` num arquivo migrado caiu de 0,74 ms para 0,47 ms (mediana de 5 × 300 aberturas) porque o esquema não é mais reexecutado.
- A primeira abertura depois de uma atualização copia o banco: 330 ms e 104 MB de disco para um arquivo de 104 MB (contra 2,5 ms antes). Isso acontece uma vez por mudança de esquema.
- Dependências novas no `server/go.mod`: goose, `mfridman/interpolate`, `sethvargo/go-retry`, `go.uber.org/multierr` e `golang.org/x/sync`; `google.golang.org/genproto/googleapis/rpc` também avança.
- Para escrever uma migração, consulte a seção "Migrações" em `server/README.pt-BR.md`.

## Alternativas consideradas

### golang-migrate

Rejeitado porque uma migração que falha deixa o banco marcado como `dirty`, o que impede o Paprika de abrir sem um comando manual no terminal. Também não tem migrações em Go para dados JSON nem trava entre processos no SQLite.

### Runner próprio sobre `PRAGMA user_version`

Recomendado na avaliação: cerca de 100 linhas, sem dependências externas, com o lote inteiro dentro de um único `BEGIN IMMEDIATE`. O mantenedor não o escolheu porque o goose traz um formato de arquivo e uma CLI conhecidos.

### Manter `IF NOT EXISTS` e `ALTER`s protegidos

Rejeitado porque mantém sem solução os quatro problemas descritos no contexto.
