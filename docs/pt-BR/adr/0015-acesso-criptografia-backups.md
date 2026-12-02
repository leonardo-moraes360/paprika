[🇺🇸 English](../../en-US/adr/0015-access-encryption-backups.md) | 🇧🇷 Português

# ADR 0015: Controle de acesso, criptografia em repouso e backups criptografados

- **Status:** Proposto (estudo de viabilidade, 2026-12-02; nada implementado). Ordem dos passos escolhida pelo mantenedor em 2026-12-02 (brecha, backups, login, criptografia); as outras perguntas seguem pendentes.
- **Data:** 2026-12-02
- **Código hoje:** `server/internal/server/http.go` (`AllowedRequest`, `/mcp`), `server/internal/server/mcp_token.go`, `server/cmd/paprika/serve.go`, `server/internal/team/team.go` (`/api/team/*`), `crates/sync/src/keys.rs`, `compose*.yaml`

## Contexto

O Paprika nasceu como ferramenta 100% local e sem autenticação ([SECURITY.md](../SECURITY.md)). A sincronização
de time (ADR 0004) e as imagens Docker mudaram quem consegue alcançar uma instância. O mantenedor perguntou o
quanto é viável:

- login com usuário e senha;
- chaves assimétricas derivadas da senha;
- segundo fator para recuperar a senha;
- banco local criptografado;
- backups criptografados para object storage ou outro destino.

### O que o código faz hoje (main `5c2ec6c`)

| Superfície | Proteção |
| --- | --- |
| `/api/*`, `/ws`, app estático | `Host` e `Origin` precisam ser `localhost`/`127.0.0.1`/`[::1]` ou o host do bind, na porta do servidor. **Nenhuma credencial.** |
| `/mcp` (HTTP) | A mesma checagem, mais `Authorization: Bearer` **só se** `PAPRIKA_MCP_TOKEN` estiver definido. Vazio por padrão. |
| `/api/team/*` (modo time) | Só a checagem de Host/Origin. Criar convite, remover membro, girar a chave e sair do time são chamadas HTTP comuns. |
| `paprika mcp` (stdio) | Abre o arquivo SQLite direto, como o usuário do SO. |
| SQLite (`modernc.org/sqlite` 1.63, Go puro, `CGO_ENABLED=0`) | Só permissão de arquivo. Texto claro. |
| `<db>.team/` (sidecar) | `key` (ed25519, identidade Iroh e chave de membro) com modo `0600`; arquivo de time, convites e log de operações do Loro em texto claro. |
| Iroh entre pares | Forte: QUIC ponta a ponta, allowlist de chaves de membros, envelopes assinados, convites de uso único que expiram. |

Achado: `PAPRIKA_MCP_TOKEN` dá uma falsa sensação de segurança. Com `--host 0.0.0.0` (o `CMD` do Docker) e a porta
publicada além do loopback, o token protege o `/mcp`, mas qualquer um na rede ainda lê e edita tudo por `/api/ops`
e `/ws` e, no modo time, emite um convite para si mesmo por `/api/team/invites`. O Compose publica em
`127.0.0.1` por padrão, então a instalação padrão não fica exposta.

## Modelo de ameaça

| Onde está o atacante | O que consegue hoje | O que ajuda |
| --- | --- | --- |
| Uma página aberta no navegador do usuário | Bloqueado por Host/Origin (DNS rebinding, CSRF). | Já coberto. |
| Outro usuário do SO, ou um container no mesmo host, alcançando `127.0.0.1:4777` | Leitura/escrita total, administração do time. | Uma credencial em toda superfície HTTP. |
| Um processo rodando como o mesmo usuário (malware, agente malicioso) | Tudo: lê o arquivo do banco, a chave Iroh e a memória do servidor em execução. | Nada no Paprika impede. Criptografia em repouso só ajuda com a instância trancada ou parada. Fora de escopo, como hoje. |
| A rede local, com a porta exposta (`--host`, Docker sem `127.0.0.1:`) | Leitura/escrita total e administração do time, mesmo com `PAPRIKA_MCP_TOKEN`. | Login ou token em toda superfície; TLS (ou proxy reverso) se a rede não for confiável. |
| Um par via Iroh | Só o que o protocolo do time permite; quem não é membro é desconectado antes do sync. | Já coberto pelo ADR 0004. |
| Quem tem o disco, um notebook perdido, um volume Docker copiado | O banco inteiro, a chave Iroh (pode se passar pelo membro) e o log de operações. | Criptografia em repouso (do SO ou do próprio Paprika). |
| O provedor de armazenamento de um backup | O que o backup contiver. | Criptografia no cliente antes do envio. |
| Um agente via MCP | Edição total, por desenho. | Tokens por agente: revogáveis, atribuíveis e, depois, com escopo (só leitura). |

## Viabilidade, item a item

### 1. Login com usuário e senha: viável, esforço médio

Cada pessoa roda a própria instância, então é uma **conta de dono por instância**, não um servidor multiusuário.

- Senha guardada como hash Argon2id (`golang.org/x/crypto/argon2`, Go puro). Sessão em cookie `HttpOnly`,
  `SameSite=Strict`, checada em `/api/*`, `/ws` e no app; rotas de login e logout; limite de tentativas.
- **Agente não digita senha.** O MCP precisa de **tokens por agente**, criados no app (nome, validade e, depois,
  escopo só leitura), mostrados uma vez e guardados como hash. O token vira também a identidade do agente no
  histórico e nas assinaturas do time (hoje ela vem do `User-Agent`). `PAPRIKA_MCP_TOKEN` vira um desses tokens,
  por compatibilidade.
- `paprika mcp` por stdio é o próprio usuário do SO, que já consegue ler o arquivo: segue sem login enquanto o banco
  estiver em texto claro. Com criptografia em repouso ele precisa da chave (ver item 4).
- A interface (tela de login, configuração inicial, lista de tokens) precisa ser desenhada antes no Paprika (regra
  design-first).
- Esforço: cerca de 4 a 6 dias, incluindo as suítes E2E, que hoje assumem que não há login.

### 2. Chaves assimétricas derivadas da senha: viável, mas **não diretamente**

Derivar a chave ed25519 direto da senha (`Argon2id(senha, sal)` → semente) tem três problemas:

1. Trocar a senha troca a chave, que é o id do endpoint Iroh e a chave de membro: toda troca de senha viraria uma
   rotação de chave no arquivo do time.
2. A chave fica só tão forte quanto a senha, e o sal mais a chave pública permitem adivinhação offline por quem vir
   um envelope assinado.
3. Esquecer a senha perde a identidade no time, sem volta.

O desenho usual e recomendado é **embrulhar chaves** (key wrapping):

- Chaves aleatórias: a chave de dados (DEK, 256 bits) e a chave Iroh aleatória que já existe.
- Um arquivo **keystore** guarda as duas cifradas (XChaCha20-Poly1305) com uma chave de cifragem de chaves (KEK)
  derivada da senha por Argon2id, e uma segunda cópia com uma **chave de recuperação** mostrada uma única vez na
  configuração.
- Trocar a senha só reembrulha o keystore; a identidade no time e os dados não mudam.
- As chaves dos agentes continuam derivadas da chave de membro, como no ADR 0004.

Ou seja, "chaves derivadas da senha" vale no sentido de que a senha destranca as chaves, sem amarrar a identidade à
senha. Esforço: 2 a 3 dias além do item 1, mais a mudança no sidecar para receber a chave pelo stdin em vez de ler
`key` do disco.

### 3. Segundo fator para recuperar a senha: o conceito precisa mudar

Não existe servidor para mandar código nem para guardar cópia da chave. Duas coisas diferentes estão misturadas:

- **2FA no login** (TOTP, ou passkey) protege o **acesso online** a uma instância exposta. Viável: TOTP leva cerca de
  2 dias, em Go puro. Passkey exige contexto seguro: funciona em `localhost`, não em `http://<IP da rede>` sem TLS.
- **Recuperar o acesso a dados cifrados** não pode vir de um segundo fator: um segredo TOTP guardado ao lado dos dados
  não acrescenta força criptográfica. Só pode vir de **outra chave** que também embrulha a DEK: a chave de
  recuperação (24 palavras ou um código imprimível), guardada offline pelo usuário.

Uma opção futura é a recuperação assistida pelo time (dividir a chave de recuperação entre membros com o
compartilhamento de segredo de Shamir). Acrescenta complexidade para pouco ganho no tamanho de time de hoje; não é
proposta agora.

**Risco material:** com criptografia em repouso, perder a senha e a chave de recuperação significa perder os dados
locais. Mitigações: chave de recuperação obrigatória na configuração (confirmar antes de seguir), backups
criptografados (item 5) e, no modo time, os outros pares ainda guardam os workspaces compartilhados.

### 4. Criptografar o banco local: viável, três opções reais

| Opção | Como | Prós | Contras |
| --- | --- | --- | --- |
| **A. Criptografia do SO ou do volume** (LUKS, FileVault, BitLocker, volume Docker cifrado) | Documentada, sem código. | Zero código, cobre banco, pasta do time e temporários, sem custo de desempenho. | Depende do usuário; não protege um volume copiado para uma máquina sem ela. |
| **B. VFS com criptografia do `ncruces/go-sqlite3`** (`vfs/adiantum` ou `vfs/xts`) | Trocar o driver: SQLite compilado para WASM e executado pelo wazero, ainda **sem CGO**; a VFS cifra cada página. | Arquivo inteiro cifrado, inclusive índices e WAL; mantém `CGO_ENABLED=0` e a imagem `FROM scratch`; chave passada na abertura. | Troca de driver: goose, todo o SQL e os orçamentos de desempenho precisam ser revalidados (SQLite em WASM é mais lento que o modernc em algumas cargas); o formato não é o do SQLCipher (ferramentas como `sqlite3` não abrem). |
| **C. SQLCipher ou SQLite3 Multiple Ciphers via CGO** | `mattn/go-sqlite3` com build SQLCipher, ou um fork. | Formato padrão e muito auditado. | Abre mão do `CGO_ENABLED=0` (ADR 0001 e ADR 0004 dependem dele); compilação cruzada e imagem estática ficam mais difíceis. |
| D. Criptografia de colunas JSON na aplicação | Cifrar valores antes do `INSERT`. | Mantém o modernc. | Vaza estrutura (ids, tamanhos, formato das tabelas), quebra qualquer consulta sobre conteúdo e mexe em todo caminho de escrita do `store.go`. Não recomendada. |

O `modernc.org/sqlite` não tem criptografia embutida; os forks que acrescentam são de terceiros e pouco usados.

Seja qual for a opção, a **pasta do time** também precisa ser cifrada: a chave Iroh passa para o keystore, e o
sidecar precisa cifrar o log de operações e o estado do Loro com a DEK (lado Rust, `chacha20poly1305`); senão a
proteção é parcial.

Consequência operacional: uma instância cifrada não sobe sozinha (`restart: unless-stopped`) sem a chave.
Comportamento proposto: o servidor sobe **trancado**, serve só a tela de destrancar, e agentes recebem
`423 Locked` até o dono destrancar. Um `--key-file` ou o chaveiro do SO permitiriam subir sem ninguém, ao custo de
guardar a chave junto dos dados.

Esforço: opção A cerca de 1 dia (documentação); opção B cerca de 6 a 10 dias (troca de driver, keystore, sidecar,
migração de um banco existente em texto claro com `VACUUM INTO` para o cifrado, desempenho).

### 5. Backups criptografados: viável e o melhor retorno por esforço

- **Snapshot:** `VACUUM INTO` (já usado pelas migrações, ADR 0014) dá uma cópia consistente sem parar o servidor; a
  pasta do time vai no mesmo pacote.
- **Criptografia:** [age](https://age-encryption.org) (`filippo.io/age`, Go puro) para uma **chave pública X25519**.
  É onde chaves assimétricas se encaixam melhor: o servidor só precisa da chave pública para fazer backup, então
  backups agendados rodam sem a senha; a chave privada só é necessária para restaurar e pode ficar offline ou
  embrulhada pela chave de recuperação.
- **Destinos:** uma pasta local (outro disco, uma pasta sincronizada) e armazenamento compatível com S3 (AWS S3,
  Cloudflare R2, Backblaze B2, MinIO) com `minio-go` ou `aws-sdk-go-v2`. Outros destinos (WebDAV, SFTP, Google
  Drive) depois, ou pelo `rclone` como comando externo. Um banco de dados como destino não é recomendado: backup é
  arquivo.
- **Operação:** `paprika backup` e `paprika restore`, agendamento opcional no `serve`, retenção (N diários e M
  semanais), indicador de "último backup" no app e um teste de restauração na CI.
- Credenciais do destino (chaves S3) são segredos: variáveis de ambiente ou o keystore, nunca o banco em texto claro.
- Esforço: cerca de 3 a 5 dias para pasta + S3 + age + agendamento + restauração.

Backups não dependem de login nem de criptografia em repouso, e reduzem o risco que esses dois acrescentam (senha
perdida).

### 6. Fechar a brecha do token atual: pequeno, urgente se alguém expõe a porta

- Uma única checagem de acesso para toda superfície HTTP (`/api/*`, `/ws`, `/mcp`, `/api/team/*`), não só o `/mcp`.
- O `serve` recusa `--host` fora do loopback (e `--team`) sem credencial, a menos que se passe um
  `--insecure-no-auth` explícito. No Docker o container faz bind em `0.0.0.0` mas é publicado em `127.0.0.1`, então a
  regra precisa saber disso (uma variável de ambiente definida na imagem, ou aceitar quando o token existir).
- Esforço: 1 a 2 dias, quase tudo de teste (o navegador também precisa da credencial: um cookie definido por um link
  de uso único impresso no log, como faz o Jupyter, até o item 1 existir).

## Decisão (proposta)

Adotar, nesta ordem, cada passo num PR separado (passos de interface desenhados antes no Paprika):

1. **Fechar a brecha** (item 6): uma credencial em toda superfície HTTP; recusar bind exposto sem ela.
2. **Backups criptografados** (item 5): `VACUUM INTO` + pasta do time, cifrados com age para uma chave pública, numa
   pasta ou em armazenamento compatível com S3, com restauração.
3. **Login do dono e tokens por agente** (item 1), substituindo o token único.
4. **Keystore** (item 2): senha e chave de recuperação embrulham chaves aleatórias; a chave Iroh passa para ele.
5. **Criptografia em repouso** (item 4): documentar a opção A já; implementar a opção B (`ncruces/go-sqlite3` com VFS
   cifrada) só depois de um spike que meça `pnpm test:perf` com o driver trocado.
6. **TOTP no login** (item 3), opcional, recomendado só para instâncias expostas.

Não adotados: derivar a chave de identidade direto da senha; "2FA para recuperar a senha" no sentido literal;
criptografia de colunas na aplicação; banco de dados como destino de backup.

## Perguntas em aberto para o mantenedor

1. ~~A ordem acima está certa?~~ Respondida em 2026-12-02: sim, brecha → backups → login → criptografia.
2. Login sempre ligado (também em `localhost`) ou só quando a instância está exposta (`--host`, `--team`)?
3. Criptografia em repouso: só a opção A (documentação), B (troca de driver em Go puro depois de um spike) ou C
   (SQLCipher com CGO)?
4. Subida sem ninguém de uma instância cifrada: trancada até destrancar na interface, ou permitir `--key-file` /
   chaveiro do SO?
5. Destinos de backup da primeira versão: pasta + compatível com S3 bastam?
6. Recuperação: só chave de recuperação, ou estudar depois a recuperação assistida pelo time (Shamir)?

## Consequências

- Cada passo é independente e reversível até o passo 5, que muda o formato do arquivo: a partir dele, senha perdida
  mais chave de recuperação perdida significa dados locais perdidos, então o passo 2 precisa sair antes.
- As suítes E2E e de API ganham uma fixture de login; a documentação de configuração de agentes
  (`docs/*/mcp.md`, `connect-agent.md`) ganha um passo "criar um token".
- O SECURITY.md muda o modelo de ameaça: "sem autenticação" vira "autenticação obrigatória quando exposto".
