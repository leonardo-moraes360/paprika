[🇺🇸 English](../../en-US/adr/0021-account-keys-backups.md) | 🇧🇷 Português

# ADR 0021: Conta, chaves e backups no app desktop, no modo time e na federação

| Campo | Valor |
| --- | --- |
| Status | Aceito (2026-12-10, PAP-A-177). O mantenedor escolheu D1 a D4 em 2026-12-04, e os PAP-A-178..189 estão implementados. Onde o código difere do texto original, veja [Notas de implementação](#notas-de-implementação-2026-12-10). |
| Data | 2026-12-04 |
| Backlog | PAP-A-177 (este ADR) a PAP-A-189, seção AK |
| Parte de | [ADR 0015](0015-acesso-criptografia-backups.md) (aceito em 2026-12-02), que continua valendo. Este ADR mantém as decisões dele intactas e completa o que mudou depois. |
| Relacionados | [ADR 0017](0017-app-desktop-tauri.md) (app desktop), [ADR 0018](0018-papeis-no-time.md) (papéis), [ADR 0020](0020-comunidade-e-federacao.md) (comunidade e federação), [ADR 0014](0014-migracoes-sqlite-goose.md) (`VACUUM INTO`) |

## Contexto

O ADR 0015 definiu login, keystore com slots, códigos de recuperação, VFS cifrada no `ncruces/go-sqlite3`, backups cifrados com age e a ordem do trabalho. Na main `46fb603`, nada disso estava implementado nem havia itens no backlog para o trabalho. Só `/mcp` aceita credencial (e só quando `PAPRIKA_MCP_TOKEN` está definido), enquanto `/api/*`, `/ws` e `/api/team/*` continuam checando apenas Host e Origin.

Três ADRs posteriores interferem nesse desenho:

| ADR | O que muda aqui |
| --- | --- |
| [0017](0017-app-desktop-tauri.md) App desktop (aceito) | O shell sobe o `paprika serve` sozinho na pasta de dados do app, na porta 4777 ou em uma porta livre. Se a instância sempre subir trancada, toda abertura do app pede a senha. Outros usuários do SO alcançam `127.0.0.1`. |
| [0018](0018-papeis-no-time.md) Papéis (aceito) | Cada instância é um membro com papel. Agentes ficam limitados pelo papel do membro e por um limite por instância. O `/api/team/*` ganhou troca de papel, passagem de fundação e limite de agentes, o que aumenta o custo de manter essas rotas abertas. |
| [0020](0020-comunidade-e-federacao.md) Comunidade e F2P (proposto) | Traz uma chave de publicador (ed25519) descrita como "guardada no volume de dados, 0600", chaves de HTTP Signatures, lista de seguidores e fila de entrega. O listener de federação espera o passo 1 do ADR 0015. |

O app desktop também abre um cenário que o ADR 0015 não precisava cobrir: a mesma pessoa rodando duas instâncias, como o app no notebook e o Docker em um servidor.

## Decisões (mantenedor, 2026-12-04)

| | Pergunta | Escolha |
| --- | --- | --- |
| D1 | O que basta para restaurar um backup em um computador novo | A senha ou um código de recuperação |
| D2 | Como a mesma pessoa usa o Paprika em vários computadores | Um perfil por instância (mantém o ADR 0015) |
| D3 | O app desktop pode lembrar a chave no chaveiro do sistema | Opt-in, só no desktop |
| D4 | Em que horizonte do roadmap isso entra | Fechar a brecha agora; o resto escalonado |

## 1. Restaurar um backup (D1)

Em um computador novo, o `paprika restore` pede apenas a senha da instância ou um código de recuperação, e nada mais precisa ser guardado à parte. Restaurar com um código gasta esse código, como em qualquer destrancamento por código no ADR 0015: a instância restaurada pede uma senha nova e remove o slot daquele código. Para quem quiser um terceiro segredo offline, o `paprika backup export-key` continua exibindo a identidade age.

### Formato do arquivo e criptografia

Um backup é um arquivo tar com o `VACUUM INTO` do banco, o diretório `<db>.team/` e o estado de federação (seguidores, consentimentos e fila de entrega). O Paprika cifra o arquivo com age para a chave pública de backup da instância (X25519), assim backups agendados rodam sem senha.

O cabeçalho do arquivo carrega a chave privada do backup embrulhada nos mesmos slots do keystore: um slot sob `Argon2id(senha)` e um slot por código de recuperação.

### Tentativas offline de senha

Quem tem acesso ao arquivo de backup, como o provedor de S3, pode tentar adivinhar a senha offline. Duas mitigações reduzem esse risco: o Argon2id roda com custo alto (os mesmos parâmetros do keystore, medidos no PAP-A-182) e a senha exige no mínimo 12 caracteres. Os códigos de recuperação têm pelo menos 100 bits cada e não podem ser adivinhados.

### Antes da existência de senhas (antes do passo 4)

Antes do passo 4 introduzir senhas, o primeiro `paprika backup` cria a identidade age, grava o arquivo ao lado do banco (`<db>.backup-key`, modo 0600) e avisa para guardar uma cópia em outro lugar. Quando o keystore entrar, a identidade vai para o keystore e para os slots do arquivo, e o arquivo original é apagado após confirmação.

## 2. Um perfil por instância (D2)

O ADR 0015 continua valendo: cada instância tem um perfil de dono, com senha, keystore e chave de membro próprios. Para trabalhar no notebook e em um servidor, a pessoa junta as duas instâncias pelo modo time, onde cada uma é um membro com seu papel (ADR 0018). Trocar de computador equivale a restaurar um backup.

Duas alternativas ficaram de fora agora: modelar uma "pessoa" com várias chaves de dispositivo no arquivo do time (o que mudaria o `paprika-team/2` e o ADR 0018, e pode voltar como item P3) e criar um servidor central de contas (o que contraria o desenho local-first).

## 3. O app desktop (D3)

A janela abre na tela de destrancar do servidor em execução ou, na primeira vez, no onboarding. O shell entrega a credencial de primeiro acesso ao `paprika serve` por stdin. Isso prende a reivindicação do onboarding do ADR 0015 à janela do app e impede que outro navegador abra a porta primeiro.

### Chaveiro do sistema (opt-in)

**Lembrar neste computador** vem desligado por padrão, existe apenas no app desktop e pede a senha para ser ativado. Ligá-lo grava a chave do banco no chaveiro do SO: Keychain no macOS, Credential Manager no Windows ou Secret Service no Linux.

A tela avisa que qualquer pessoa com acesso à sessão do SO passa a abrir os dados. Desligar a opção apaga a entrada do chaveiro. Quando não há chaveiro disponível (como Linux sem Secret Service), a opção aparece desabilitada com o motivo.

### Docker e servidor avulso

Docker e `paprika serve` seguem a regra do ADR 0015: sobem sempre trancados, sem uso de chaveiro do SO, e aceitam `--key-file` apenas em instâncias já configuradas. O arquivo de chave guarda a chave completa do cofre (que inclui o modo time e os backups além do banco), para que tudo suba sem intervenção manual (PAP-A-186).

## 4. Papéis, agentes e chaves (ADR 0018 e 0020)

### Escopo de tokens por agente

Os tokens por agente do ADR 0015 ganham escopo: leitor, comentarista ou editor, nunca acima do papel do membro. O escopo entra no certificado de delegação do agente para que os pares também façam a checagem. Para agentes com token, o escopo do token substitui o limite único por instância, enquanto o limite da instância continua como padrão para novos tokens.

### Chaves privadas no keystore

Toda chave privada mora no keystore: a chave de membro Iroh, a chave de publicador do ADR 0020 e a chave das HTTP Signatures. A "chave de publicador guardada no volume, 0600" do ADR 0020 passa a morar no keystore quando o PAP-A-182 entrar. Antes disso, continua em um arquivo 0600, como a chave Iroh hoje.

### Restauração no modo time e federação

Se a chave de membro foi girada depois do backup, a chave restaurada já não está na allowlist e a pessoa precisa pedir um convite novo a um admin. Um fundador que perde todas as chaves e todos os códigos de recuperação não consegue passar a fundação, por isso a documentação recomenda ter um segundo admin.

O listener de federação (PAP-A-169) depende do PAP-A-178 pelo id.

## 5. Ordem (D4)

| Horizonte | Itens |
| --- | --- |
| Agora (P1) | PAP-A-178 fechar a brecha |
| Próximo (P2) | PAP-A-179, 180 backups; PAP-A-181 troca do driver; PAP-A-182..185 perfil, keystore, login, tokens por agente, painel de configurações, primeira configuração |
| Depois (P3) | PAP-A-186 criptografia ligada; PAP-A-187 migração das imagens antigas; PAP-A-188 TOTP; PAP-A-189 destrancar e chaveiro no desktop (depois do PAP-A-135) |

Os backups entram antes da criptografia porque o passo 5 muda o formato do arquivo. Se a troca do driver estourar os orçamentos de desempenho, o passo 5 para e volta como decisão.

## Interface

Todo item de UI é desenhado antes no Paprika local, pelo MCP, com os componentes do guia da marca, e aprovado antes do código: PAP-A-184, 185, 187, 188 e 189. O PAP-A-178 não tem tela nova.

## Notas de implementação (2026-12-10)

Conferidas na main `a4fae5f` quando o ADR foi aceito. Nos pontos em que a implementação difere do texto original acima, o código é a referência.

### Chave de publicador (ADR 0020)

Quando este ADR foi aceito, a chave de publicador ainda ficava no arquivo `<db>.publisher-key` (ed25519, 0600), fora do keystore e fora dos backups, então um restore em outro computador a perdia (o que violava D1). O PAP-A-211 corrigiu isso: com login ativo, a chave mora no keystore (um arquivo antigo é copiado no primeiro destravamento e fica no disco até a pessoa apagá-lo); sem login, continua como arquivo; todo backup agora a leva. O PAP-A-212 adicionou a rotação com login ativo via `POST /api/auth/publisher-key/rotate` e `paprika lib rotate-key` (falando com o servidor ligado no loopback), mantendo a chave anterior no keystore (`publisher.prev`) e a cadeia pública de rotações em `<db>.publisher-key.rotations`.

### Chaves de HTTP Signatures

As chaves RSA-2048 dos atores (usadas porque Mastodon e GoToSocial recusam ed25519) ficam na tabela `federation_keys`, fora do keystore. Elas ficam cifradas em repouso junto com o banco quando a criptografia está ligada (PAP-A-186) e vão em todo backup.

### Chaveiro do desktop (§3)

Diferente do plano da §3 (que previa só a chave do banco), **Lembrar neste computador** guarda a chave completa do cofre, igual ao `--key-file` (PAP-A-189). O shell do desktop grava e apaga a entrada quando o servidor pede pelo stdout, e devolve a chave pelo stdin na próxima inicialização.

### `<db>.backup-key` (§1)

Com o login ativo, a identidade de backup vai para o keystore e a metade pública vai para `<db>.backup-pub`. O Paprika não apaga o arquivo `<db>.backup-key` antigo automaticamente, porque backups feitos antes ainda precisam dele. O CLI avisa para apagá-lo quando esses backups não forem mais necessários.

### Código de recuperação no restore (§1)

O `paprika restore` aceita um código de recuperação sem gastá-lo imediatamente. O código é gasto no primeiro destravamento da instância restaurada, que pede uma senha nova.

## Consequências

- Antes do passo 4, surge um arquivo novo ao lado do banco (`<db>.backup-key`). Depois do passo 4, o keystore guarda a identidade e o arquivo fica no disco até a pessoa apagá-lo (veja [Notas de implementação](#notas-de-implementação-2026-12-10)).
- A retenção padrão é de 7 backups diários e 4 semanais (PAP-A-179).
- O formato do backup é versionado (`paprika-backup/1`) para que o `paprika restore` consiga ler arquivos antigos.
- A integração de chaveiro do app desktop vive no shell Tauri (Rust), sem adicionar dependências de chaveiro do SO ao servidor Go.
- O SECURITY.md muda duas vezes: depois do PAP-A-178 (toda superfície pede credencial) e depois do PAP-A-186 (dados cifrados em repouso).

## Em aberto

Os parâmetros do Argon2id ainda precisam ser medidos em hardware modesto no PAP-A-182 (ainda sem medição em 2026-12-10). A parte 1 usa como base a segunda recomendação da RFC 9106 (t=3, 64 MiB, 4 faixas): cerca de 50 ms em 4 vCPUs na nuvem, ou 150 ms com uma faixa. Como o keystore guarda seus próprios parâmetros, eles podem subir depois sem quebrar arquivos existentes. Use `go test ./internal/keystore -bench Argon2id` para medir em outra máquina.
