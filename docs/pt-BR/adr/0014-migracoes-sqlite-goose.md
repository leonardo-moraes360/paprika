[🇺🇸 English](../../en-US/adr/0014-sqlite-migrations-goose.md) | 🇧🇷 Português

# ADR 0014: Migrações do SQLite com goose

- **Status:** Aceito (escolha do mantenedor, 2026-12-02: goose em vez de golang-migrate e de um runner próprio)
- **Data:** 2026-12-02
- **Código:** `server/internal/server/migrate.go`, `server/internal/server/migrations/`, `server/go.mod`

## Contexto

Antes deste ADR, o `OpenDB` executava o esquema inteiro com `CREATE TABLE/INDEX IF NOT EXISTS` a cada abertura, depois três `ALTER TABLE ADD COLUMN` protegidos por `pragma_table_info` (`history.meta`, `documents.archived`, `documents.folder_id`), e gravava `meta.schema_version = '3'`. Nada lia esse valor. As tabelas de pinos ficavam num segundo bloco (`pinsSQL`). O resultado:

1. Um binário antigo abrindo um banco mais novo passava sem aviso.
2. Uma migração de dados (reescrever o JSON de `nodes.data`, as linhas de camada de sprite do PAP-A-124) não tinha lugar.
3. Uma falha no meio mantinha o que já tinha rodado.
4. `paprika serve` e `paprika mcp` no mesmo arquivo podiam checar e alterar a mesma coluna ao mesmo tempo.

O mantenedor pediu uma avaliação do golang-migrate. Um spike numa cópia do `server` (go 1.26, `CGO_ENABLED=0`, binário sem símbolos) mediu três opções:

| | golang-migrate v4.20.1 | goose v3 | Runner próprio |
|---|---|---|---|
| Go puro sobre `modernc.org/sqlite` | Sim (`database/sqlite`) | Sim (`DialectSQLite3`, qualquer driver) | Sim |
| Tamanho do binário | +0,5 MB | +1,1 MB (v3.30.2) | 0 |
| Migração que falha | Desfeita, mas a versão fica `dirty`; a próxima abertura falha até um `migrate force` manual | Desfeita; a versão fica; a próxima abertura tenta de novo | Desfeita; tenta de novo |
| Migrações em Go | Não | Sim | Sim |
| Binário antigo, banco mais novo | Recusa com erro cru | Não detecta | Recusa |
| Trava entre processos no SQLite | Só em memória | Nenhuma (lockers só para Postgres e MySQL) | Pelo SQLite |

## Decisão

O mantenedor escolheu o **goose** (`github.com/pressly/goose/v3`, API de Provider).

- As migrações ficam em `server/internal/server/migrations/`, embutidas com `embed.FS`, então o binário e a imagem `FROM scratch` não precisam de arquivos. Migrações SQL são `NNNNN_nome.sql` com `-- +goose Up`; migrações em Go são registradas em `goMigrations` com `goose.NewGoMigration` e rodam numa transação. As versões são inteiros sequenciais.
- **Migração 1** (`00001_baseline.sql`) é o esquema completo de 2026-12-02, todo `IF NOT EXISTS`. **Migração 2** (Go, `legacyColumns`) adiciona as três colunas que bancos antigos podem não ter. Um banco da v0.1.0 (sem `goose_db_version`) roda as duas e mantém os dados; um banco criado por esta versão roda as duas sobre um arquivo vazio.
- O `migrateDB` compara a maior versão aplicada com a maior embutida. Iguais: nada mais roda (sem trava, sem chamar o goose). Maior no banco: o `OpenDB` falha com `ErrNewerDatabase` e pede para atualizar o Paprika ou restaurar um backup. Menor: pega a trava, confere de novo, faz backup e roda `Provider.Up`.
- **Trava.** O goose não tem locker para SQLite, então `paprika_migration_lock` guarda uma linha com dono e validade (2 min). Pegar a trava é um `INSERT … ON CONFLICT DO UPDATE … WHERE expires_at < agora`, serializado pelo próprio SQLite; um processo espera até 30 s. Uma validade vencida (processo que morreu) é assumida.
- **Sem migrações de descida.** Antes de migrar um banco que já tem `documents`, o `OpenDB` roda `VACUUM INTO <db>.v<de>-to-v<para>.<hora UTC>.bak`. Se o backup falhar, nada migra. Voltar de versão é restaurar esse arquivo. O passo de descida é opcional no goose e não é escrito.
- `meta.schema_version` deixa de ser gravado; linhas existentes ficam. `goose_db_version` é a fonte da versão do esquema.
- **goose fixado na v3.29.0.** A v3.30.x exige `modernc.org/libc` v1.80.2, enquanto `modernc.org/sqlite` v1.63/v1.64 é compilado contra a v1.80.1, e o modernc pede exatamente o libc que a versão do sqlite indica. A v3.29.0 exige versões mais antigas dos dois, então as nossas prevalecem. Antes de subir o goose, confira que o `go mod tidy` mantém o `modernc.org/libc` na versão do `go.mod` do `modernc.org/sqlite`.

## Consequências

- O modo time não muda: cada par migra o próprio banco; os pares trocam ops Loro, não SQL.
- Abrir um banco em dia ficou mais rápido: `OpenDB` num arquivo migrado foi de 0,74 ms para 0,47 ms (mediana de 5 × 300 aberturas), porque o esquema não é mais reexecutado.
- A primeira abertura depois de uma atualização copia o banco: 330 ms e 104 MB de disco para um arquivo de 104 MB (contra 2,5 ms antes). Acontece uma vez por mudança de esquema.
- Dependências novas: goose e suas `mfridman/interpolate`, `sethvargo/go-retry`, `go.uber.org/multierr`, `golang.org/x/sync`; `google.golang.org/genproto/googleapis/rpc` avança.
- Como escrever uma migração: `server/README.pt-BR.md`, "Migrações".

## Alternativas consideradas

- **golang-migrate.** Rejeitado: uma migração que falha deixa o banco `dirty` e o Paprika não abriria sem um comando no terminal; sem migrações em Go para dados JSON; sem trava entre processos.
- **Runner próprio sobre `PRAGMA user_version`** (recomendado na avaliação). Cerca de 100 linhas, sem dependências, o lote inteiro num `BEGIN IMMEDIATE`. Não escolhido pelo mantenedor; o goose traz formato de arquivo e CLI conhecidos.
- **Manter `IF NOT EXISTS` e `ALTER`s protegidos.** Rejeitado pelos quatro problemas do contexto.
