[🇺🇸 English](../../en-US/adr/0015-access-encryption-backups.md) | 🇧🇷 Português

# ADR 0015: Controle de acesso, criptografia em repouso e backups criptografados

- **Status:** Aceito (decisões do mantenedor, 2026-12-02); implementado pelo [ADR 0021](0021-conta-chaves-backups.md) (PAP-A-178..189), que revisou o plano
- **Data:** 2026-12-02
- **Seguido por:** [ADR 0021](0021-conta-chaves-backups.md) (2026-12-04): restaurar backup, chaveiro no desktop, escopo dos tokens por agente e os itens do backlog (seção AK).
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
- Esforço: 1 a 2 dias, quase tudo de teste (o navegador também precisa da credencial: um cookie definido no primeiro
  acesso ao endereço local, a mesma reivindicação do onboarding abaixo, até o item 1 existir).

## Decisões do mantenedor (2026-12-02)

- **Ordem:** fechar a brecha → backups → login → criptografia.
- **As chaves ficam separadas da senha**, cada uma no seu lugar: chaves aleatórias num keystore que a senha (e os
  códigos de recuperação) só destrancam. A chave de identidade nunca é derivada da senha.
- **2FA (TOTP) é opcional** (opt-in), nunca obrigatório.
- **Criptografia em repouso: migrar para o `ncruces/go-sqlite3`** com VFS cifrada (opção B). As opções A, C e D não
  são adotadas (a A fica como conselho extra na documentação).
- **Os backups continuam cifrados** (age, no cliente).
- **Perfil de usuário** vira um conceito próprio, com um **painel de configurações/administração**.
- **Onboarding** atende tanto a primeira configuração quanto quem vem das imagens antigas (sem login, banco em texto
  claro).
- **Recuperação: 6 códigos de recuperação** mostrados uma vez; guardá-los é responsabilidade do usuário.

## Desenho que decorre

### Perfil e painel de configurações

- Um **perfil de dono por instância** (escolha do mantenedor, 2026-12-02): nome de exibição (hoje `--team-name`),
  avatar, senha, TOTP opcional, códigos de recuperação, tokens de agentes e a chave pública de membro (Iroh) só para
  leitura.
- O perfil fica no banco cifrado; o **keystore** é um arquivo separado ao lado dele (`<db>.keys`, modo `0600`),
  porque precisa ser lido antes de o banco poder ser aberto.
- Seções do painel: **Perfil**, **Segurança** (trocar senha, ligar/desligar 2FA, gerar novos códigos de recuperação,
  sessões ativas), **Agentes** (criar, nomear, dar validade e revogar tokens MCP; mostrar a configuração MCP para
  colar), **Backups** (destino, agenda, retenção, chave pública do backup, último resultado, instruções de
  restauração), **Time** (o que já existe). Desenhado antes no Paprika (design-first).

### Keystore e códigos de recuperação

- Chaves aleatórias: a chave do banco (DEK) usada pela VFS cifrada, a chave que cifra o estado do sidecar e a chave
  de membro Iroh.
- O keystore guarda as três cifradas (XChaCha20-Poly1305) em **slots**: um slot embrulhado por `Argon2id(senha)` e
  **um slot por código de recuperação**. Trocar a senha reescreve um slot; nada mais muda.
- **6 códigos**, cada um com pelo menos 100 bits de entropia (por exemplo 20 caracteres base32,
  `XXXXX-XXXXX-XXXXX-XXXXX`), para que cada um destranque os dados sozinho. Mostrados uma vez na configuração, com
  copiar, baixar (`.txt`) e imprimir, e a configuração só segue depois que o usuário digita um deles de volta.
- Cada código é de **uso único**: destrancar com ele exige escolher uma senha nova, e o slot dele é removido. O
  painel mostra quantos restam e gera 6 novos (pede a senha; os antigos deixam de valer).
- Perder a senha **e** todos os códigos significa perder os dados locais. O onboarding diz isso com todas as letras;
  as mitigações são os backups cifrados e, num time, as cópias que os outros pares guardam.

### Login, sessões e agentes

- Login sempre ligado, também em `localhost`: com o banco cifrado, é a senha que abre o banco.
- O servidor sobe **trancado**: só a tela de destrancar responde, a API devolve `423 Locked` e o MCP devolve um erro
  dizendo ao agente que a instância está trancada. Depois de destrancar, o navegador recebe um cookie de sessão
  `HttpOnly`, `SameSite=Strict`.
- **Subida sem ninguém** (escolha do mantenedor, 2026-12-02): sempre trancada por padrão. `--key-file <caminho>` só é
  aceito quando o keystore e o banco cifrado **já existem** (destranca uma instância já configurada; nunca cria uma,
  então a primeira configuração sempre passa pelo onboarding). O arquivo guarda a chave do banco desembrulhada, precisa
  ter modo `0600` (o servidor recusa caso contrário), e a documentação diz que ele troca a proteção em repouso por
  reinícios sem ninguém. Sem chaveiro do SO na primeira versão.
- Agentes usam **tokens por agente** criados no painel (guardados como hash, mostrados uma vez). O
  `PAPRIKA_MCP_TOKEN` é importado como primeiro token na migração.
- `paprika mcp` (stdio) vira um cliente do servidor em execução, autenticado com um token, em vez de abrir o arquivo
  do banco por conta própria.

### Onboarding

- **Primeira configuração** (instância vazia): criar perfil e senha → mostrar os 6 códigos e confirmar um → 2FA
  opcional → destino de backup opcional → criar o primeiro token de agente e mostrar a configuração MCP.
- **Vindo de uma imagem antiga** (banco em texto claro, sem keystore): o servidor sobe no modo *configuração
  necessária*. Os mesmos passos, mais: um backup em texto claro automático com `VACUUM INTO` antes de qualquer
  mudança, a cópia do banco em texto claro para o cifrado (`VACUUM INTO` pela VFS cifrada), a chave Iroh levada para
  o keystore e o estado do sidecar cifrado de novo, e o `PAPRIKA_MCP_TOKEN` importado. A cópia em texto claro fica
  até o usuário confirmar que a nova abre, e então é apagada (a documentação avisa que apagar um arquivo num SSD não
  garante que ele sumiu).
- **Quem pode fazer a configuração (escolha do mantenedor, 2026-12-02): o primeiro acesso ao endereço local.** Usuário
  não técnico não lê log, então nada é impresso lá. Enquanto a instância não tem perfil, o primeiro navegador que abre
  `http://localhost:4777` recebe um **link de onboarding de uso único** (um token de configuração aleatório num cookie
  `HttpOnly`), e a configuração fica presa a esse navegador: um segundo visitante vê "configuração em andamento". O
  link expira (proposta: 30 minutos sem terminar); depois disso a instância recusa qualquer configuração nova até o
  servidor ser reiniciado (derrubar o container e subir de novo), o que abre uma nova janela de primeiro acesso.
- Por que é aceitável: o Compose padrão publica só no `127.0.0.1` do host, então o primeiro visitante é alguém naquela
  máquina. O risco é uma instância exposta na rede (`--host`, porta publicada além do loopback) antes de ser
  configurada: outra pessoa na rede poderia reivindicá-la primeiro. Mitigações: o servidor registra e mostra na tela de
  onboarding que a configuração foi reivindicada e de qual endereço, o `serve` recusa bind exposto antes da primeira
  configuração (regra do passo 1), e uma configuração reivindicada e não terminada não mexe nos dados (a migração só
  começa no último passo).
- O mantenedor aceitou esse risco em 2026-12-02 como responsabilidade do usuário: a documentação diz isso, e as
  mitigações acima ficam como salvaguardas, não como garantias.

## Plano revisado

Cada passo num PR separado; passos de interface desenhados antes no Paprika.

1. **Fechar a brecha** (item 6): uma credencial em toda superfície HTTP; recusar bind exposto sem ela.
2. **Backups cifrados** (item 5): `paprika backup`/`restore`, `VACUUM INTO` + pasta do time, age para uma chave
   pública, destinos pasta e compatível com S3, agenda e retenção (primeiro pela CLI; a seção do painel vem no
   passo 4).
3. **Troca do driver para o `ncruces/go-sqlite3`, ainda sem criptografia**: goose, todas as consultas e o
   `pnpm test:perf` revalidados sozinhos, para que um problema de desempenho ou compatibilidade apareça antes de a
   criptografia entrar.
4. **Perfil, keystore, login, tokens de agentes, painel de configurações e onboarding da primeira configuração.**
5. **Criptografia ligada** (VFS cifrada + estado do sidecar) e o **onboarding de migração** das imagens antigas.
6. **TOTP opcional.**

Não adotados: derivar a chave de identidade da senha; "2FA para recuperar a senha" no sentido literal; criptografia de
colunas na aplicação; SQLCipher com CGO; banco de dados como destino de backup.

## Destinos de backup

Pasta e armazenamento compatível com S3 (AWS S3, Cloudflare R2, Backblaze B2, MinIO) bastam na primeira versão
(escolha do mantenedor, 2026-12-02). Outros destinos depois.

## Consequências

- Os passos 1 a 4 são reversíveis; o passo 5 muda o formato do arquivo, então o passo 2 precisa sair antes.
- As suítes E2E e de API ganham uma fixture de login e de destrancar; a documentação de configuração de agentes
  (`docs/*/mcp.md`, `connect-agent.md`) ganha um passo "criar um token".
- O SECURITY.md muda o modelo de ameaça: "sem autenticação" vira "login sempre ligado, dados cifrados em repouso".
