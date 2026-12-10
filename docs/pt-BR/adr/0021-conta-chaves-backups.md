[🇺🇸 English](../../en-US/adr/0021-account-keys-backups.md) | 🇧🇷 Português

# ADR 0021: Conta, chaves e backups no app desktop, no modo time e na federação

- **Status:** Aceito (2026-12-10, PAP-A-177). O mantenedor escolheu D1 a D4 em 2026-12-04; os PAP-A-178..189 estão implementados. Onde o código difere do texto, ver [Notas de implementação](#notas-de-implementação-2026-12-10)
- **Data:** 2026-12-04
- **Backlog:** PAP-A-177 (este ADR) a PAP-A-189, seção AK
- **Parte de:** [ADR 0015](0015-acesso-criptografia-backups.md) (aceito em 2026-12-02), que continua valendo. Este ADR não reabre as decisões dele; completa o que mudou depois.
- **Relacionados:** [ADR 0017](0017-app-desktop-tauri.md) (app desktop), [ADR 0018](0018-papeis-no-time.md) (papéis), [ADR 0020](0020-comunidade-e-federacao.md) (comunidade e federação), [ADR 0014](0014-migracoes-sqlite-goose.md) (`VACUUM INTO`)

## Contexto

O ADR 0015 decidiu login, keystore com slots, códigos de recuperação, VFS cifrada no `ncruces/go-sqlite3`, backups
cifrados com age e a ordem do trabalho. Nada disso está implementado na main `46fb603`: só o `/mcp` aceita credencial,
e só quando `PAPRIKA_MCP_TOKEN` está definido; `/api/*`, `/ws` e `/api/team/*` continuam checando só Host e Origin. Não
havia itens no backlog para isso.

Três ADRs vieram depois e tocam nele:

| ADR | O que muda aqui |
| --- | --- |
| [0017](0017-app-desktop-tauri.md) App desktop (aceito) | O shell sobe o `paprika serve` sozinho, na pasta de dados do app, na 4777 ou numa porta livre. Com a instância sempre trancada, cada abertura do app pede a senha. Outros usuários do SO alcançam `127.0.0.1`. |
| [0018](0018-papeis-no-time.md) Papéis (aceito) | Cada instância é um membro com papel. Agentes ficam limitados pelo papel do membro e por um limite por instância. O `/api/team/*` ganhou mudar papel, passar a fundação e limite de agentes, então a brecha aberta custa mais. |
| [0020](0020-comunidade-e-federacao.md) Comunidade e F2P (proposto) | Uma chave de publicador (ed25519) "guardada no volume de dados, 0600", chaves de HTTP Signatures, lista de seguidores e fila de entrega. O listener de federação espera o passo 1 do ADR 0015. |

O app desktop também traz uma pergunta que o ADR 0015 não precisava responder: a mesma pessoa pode ter duas instâncias
(o app no notebook e o Docker num servidor).

## Decisões (mantenedor, 2026-12-04)

| | Pergunta | Escolha |
| --- | --- | --- |
| D1 | O que basta para restaurar um backup num computador novo | **A senha ou um código de recuperação** |
| D2 | Como a mesma pessoa usa o Paprika em vários computadores | **Um perfil por instância** (mantém o ADR 0015) |
| D3 | O app desktop pode lembrar a chave no chaveiro do sistema | **Opt-in, só no desktop** |
| D4 | Em que horizonte do roadmap isso entra | **Fechar a brecha agora; o resto escalonado** |

## 1. Restaurar um backup (D1)

- Um backup é um tar com o `VACUUM INTO` do banco, a `<db>.team/` e o estado de federação (seguidores, consentimentos,
  fila de entrega), cifrado com age para a **chave pública de backup** da instância (X25519), então o backup agendado
  roda sem senha.
- O cabeçalho do arquivo leva a **chave privada do backup embrulhada nos mesmos slots do keystore**: um slot sob
  `Argon2id(senha)` e um slot por código de recuperação. Num computador novo, o `paprika restore` pede a senha ou um
  código; não há mais nada para guardar.
- Restaurar com um código gasta o código, como qualquer destrancamento com código no ADR 0015: a instância restaurada
  pede uma senha nova e remove o slot daquele código.
- Troca aceita: quem tem o arquivo (o provedor do S3) pode tentar adivinhar a senha offline. Mitigações: Argon2id com
  custo alto (os mesmos parâmetros do keystore, medidos no PAP-A-182) e senha com no mínimo 12 caracteres. Os códigos têm
  pelo menos 100 bits cada e não dá para adivinhar.
- Antes do passo 4 não existe senha. O primeiro `paprika backup` cria a identidade age, grava ao lado do banco
  (`<db>.backup-key`, modo 0600) e avisa para guardar uma cópia em outro lugar. Quando o keystore chegar, a identidade
  vai para ele e para os slots do arquivo, e o arquivo é apagado depois de confirmar.
- `paprika backup export-key` continua mostrando a identidade age para quem quiser um terceiro segredo, offline.

## 2. Um perfil por instância (D2)

- O ADR 0015 continua: um perfil de dono por instância, com senha, keystore e chave de membro próprios.
- Para trabalhar no notebook e num servidor, a pessoa junta as duas pelo modo time: cada instância é um membro com seu
  papel (ADR 0018). Trocar de computador é restaurar.
- Não adotado agora: uma "pessoa" com várias chaves de dispositivo no arquivo do time (mudaria o `paprika-team/2` e o
  ADR 0018) e qualquer servidor central de contas (contraria o local-first). A primeira pode voltar como item P3.

## 3. O app desktop (D3)

- A janela abre na tela de destrancar do servidor que está rodando; na primeira vez, no onboarding. O shell entrega a
  credencial de primeiro acesso ao `paprika serve` por stdin, então a reivindicação do onboarding do ADR 0015 fica presa
  à janela do app, e não ao primeiro navegador que abrir a porta.
- **Lembrar neste computador** vem desligado, só existe no app desktop e pede a senha para ligar. Guarda a chave do
  banco no chaveiro do SO: Keychain no macOS, Credential Manager no Windows, Secret Service no Linux. A tela diz que
  qualquer pessoa com a sessão do SO passa a abrir os dados. Desligar apaga a entrada.
- Docker e `paprika serve` seguem a regra do ADR 0015: sempre trancado, `--key-file` só para instância já configurada.
  Sem chaveiro ali. O arquivo de chave guarda a chave do cofre, não só a do banco, então o time e os backups também
  sobem sem ninguém (PAP-A-186).
- Sem chaveiro disponível (Linux sem Secret Service), a opção aparece desabilitada com o motivo.

## 4. Papéis, agentes e chaves (ADR 0018 e 0020)

- **Tokens por agente** (ADR 0015) ganham escopo: leitor, comentarista ou editor, nunca acima do papel do membro. O
  escopo vai no certificado de delegação do agente, então os pares também checam, e substitui o limite único por
  instância para agentes com token. O limite da instância fica como padrão para tokens novos.
- **Toda chave privada mora no keystore:** a chave de membro Iroh, a chave de publicador do ADR 0020 e a chave das HTTP
  Signatures. A "chave de publicador guardada no volume, 0600" do ADR 0020 passa a ficar no keystore quando o PAP-A-182
  entrar; antes disso, fica num arquivo 0600 como a chave Iroh hoje.
- **Restaurar no modo time:** se a chave de membro foi girada depois do backup, a chave restaurada já não está na
  allowlist; a pessoa pede um convite novo a um admin. Um fundador que perde todas as chaves e todos os códigos não
  consegue passar a fundação; a documentação recomenda um segundo admin.
- O listener de federação (PAP-A-169) depende do PAP-A-178 pelo id.

## 5. Ordem (D4)

| Horizonte | Itens |
| --- | --- |
| Agora (P1) | PAP-A-178 fechar a brecha |
| Próximo (P2) | PAP-A-179, 180 backups; PAP-A-181 troca do driver; PAP-A-182..185 perfil, keystore, login, tokens por agente, painel de configurações, primeira configuração |
| Depois (P3) | PAP-A-186 criptografia ligada; PAP-A-187 migração das imagens antigas; PAP-A-188 TOTP; PAP-A-189 destrancar e chaveiro no desktop (depois do PAP-A-135) |

Os backups entram antes da criptografia porque o passo 5 muda o formato do arquivo. Se a troca do driver estourar os
orçamentos de desempenho, o passo 5 para e volta como decisão.

## Interface

Todo item (UI) é desenhado antes no Paprika local, pelo MCP, com os componentes do guia da marca, e aprovado antes do
código: PAP-A-184, 185, 187, 188 e 189. O PAP-A-178 não tem tela nova.

## Notas de implementação (2026-12-10)

Conferidas na main `a4fae5f` quando o ADR foi aceito. São os pontos em que o código difere do texto acima. O código é a referência:

- **Chave de publicador (ADR 0020):** quando o ADR foi aceito ela ainda era o arquivo `<db>.publisher-key` (ed25519, 0600), fora do keystore e fora do backup, então um restore em outro computador a perdia, contra o D1. O PAP-A-211 corrigiu: com login a chave mora no keystore (um arquivo antigo é copiado no primeiro destravamento e fica até a pessoa apagá-lo), sem login continua arquivo, e todo backup a leva. Trocá-la com login ainda não dá, porque só o servidor grava no keystore (PAP-A-212).
- **Chaves de HTTP Signatures:** as chaves RSA-2048 dos atores (Mastodon e GoToSocial recusam ed25519) ficam na tabela `federation_keys`, não no keystore. Elas ficam cifradas em repouso junto com o banco quando a criptografia está ligada (PAP-A-186) e vão em todo backup.
- **Chaveiro do desktop (§3):** "Lembrar neste computador" guarda a chave do cofre, e não só a do banco, como o `--key-file` (PAP-A-189). O shell do desktop grava e apaga a entrada quando o servidor pede pelo stdout, e devolve a chave pelo stdin na próxima inicialização.
- **`<db>.backup-key` (§1):** com o login, a identidade vai para o keystore e a metade pública vai para `<db>.backup-pub`. O arquivo antigo não é apagado automaticamente, porque os backups feitos antes ainda precisam dele. O CLI avisa para apagá-lo quando eles não forem mais necessários.
- **Código de recuperação no restore (§1):** o `paprika restore` aceita um código mas não o gasta. O código é gasto no primeiro destravamento da instância restaurada, que pede uma senha nova.

## Consequências

- Um arquivo novo ao lado do banco antes do passo 4 (`<db>.backup-key`). Depois do passo 4 o keystore guarda a identidade e o arquivo fica até a pessoa apagá-lo (ver Notas de implementação).
- Retenção padrão: 7 backups diários e 4 semanais (PAP-A-179).
- O `paprika restore` precisa ler arquivos antigos: o formato do backup é versionado (`paprika-backup/1`).
- O app desktop depende de uma biblioteca de chaveiro no shell Tauri (Rust), não no servidor Go.
- O SECURITY.md muda duas vezes: depois do PAP-A-178 (toda superfície pede credencial) e depois do PAP-A-186 (dados
  cifrados em repouso).

## Em aberto

- Os parâmetros do Argon2id, medidos em hardware modesto no PAP-A-182 (ainda não medidos em 2026-12-10). A parte 1 parte da segunda recomendação da RFC 9106 (t=3, 64 MiB, 4 faixas): cerca de 50 ms em 4 vCPUs da nuvem, 150 ms com uma faixa. O keystore guarda os parâmetros, então eles podem subir sem quebrar arquivos existentes; `go test ./internal/keystore -bench Argon2id` mede em outra máquina.
