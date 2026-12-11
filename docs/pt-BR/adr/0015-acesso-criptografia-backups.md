[🇺🇸 English](../../en-US/adr/0015-access-encryption-backups.md) | 🇧🇷 Português

# ADR 0015: Controle de acesso, criptografia em repouso e backups criptografados

- Status: Aceito (decisões do mantenedor, 2026-12-02); implementado pelo [ADR 0021](0021-conta-chaves-backups.md) (PAP-A-178..189), que revisou o plano
- Data: 2026-12-02
- Seguido por: [ADR 0021](0021-conta-chaves-backups.md) (2026-12-04), cobrindo restauração de backup, chaveiro no desktop, escopo dos tokens por agente e os itens do backlog (seção AK)
- Código hoje: `server/internal/server/http.go` (`AllowedRequest`, `/mcp`), `server/internal/server/mcp_token.go`, `server/cmd/paprika/serve.go`, `server/internal/team/team.go` (`/api/team/*`), `crates/sync/src/keys.rs`, `compose*.yaml`

## Contexto

O Paprika nasceu como uma ferramenta 100% local e sem autenticação ([SECURITY.md](../SECURITY.md)). A sincronização de time (ADR 0004) e as imagens Docker mudaram quem consegue alcançar uma instância, então o mantenedor perguntou o quanto cinco recursos são viáveis:

- login com usuário e senha;
- chaves assimétricas derivadas da senha;
- segundo fator para recuperar a senha;
- banco local criptografado;
- backups criptografados para object storage ou outro destino.

### Comportamento atual (main `5c2ec6c`)

| Superfície | Proteção |
| --- | --- |
| `/api/*`, `/ws`, app estático | `Host` e `Origin` precisam ser `localhost`, `127.0.0.1`, `[::1]` ou o host do bind na porta do servidor. Nenhuma credencial. |
| `/mcp` (HTTP) | Mesma checagem de Host/Origin, mais `Authorization: Bearer` só quando `PAPRIKA_MCP_TOKEN` está definido (vazio por padrão). |
| `/api/team/*` (modo time) | Só a checagem de Host/Origin. Criar convite, remover membro, girar a chave e sair do time são chamadas HTTP comuns. |
| `paprika mcp` (stdio) | Abre o arquivo SQLite direto, como o usuário do SO. |
| SQLite (`modernc.org/sqlite` 1.63, Go puro, `CGO_ENABLED=0`) | Só permissão de arquivo; salvo em texto claro. |
| `<db>.team/` (sidecar) | `key` (ed25519, identidade Iroh e chave de membro) tem modo `0600`; arquivo de time, convites e log de operações do Loro ficam em texto claro. |
| Iroh entre pares | QUIC ponta a ponta, allowlist de chaves de membros, envelopes assinados e convites de uso único que expiram. |

`PAPRIKA_MCP_TOKEN` dá uma falsa sensação de segurança. Quando `--host 0.0.0.0` (o `CMD` do Docker) é usado com a porta publicada além do loopback, o token protege `/mcp`, enquanto qualquer pessoa na rede continua lendo e editando tudo por `/api/ops` e `/ws`. No modo time, também pode emitir um convite para si mesma por `/api/team/invites`. O Docker Compose publica em `127.0.0.1` por padrão, então a instalação padrão não fica exposta.

## Modelo de ameaça

| Onde está o atacante | O que consegue hoje | Mitigação |
| --- | --- | --- |
| Uma página aberta no navegador do usuário | Bloqueado por Host/Origin (DNS rebinding, CSRF). | Já coberto. |
| Outro usuário do SO ou container no mesmo host alcançando `127.0.0.1:4777` | Leitura/escrita total e administração do time. | Exigir credencial em toda superfície HTTP. |
| Um processo rodando como o mesmo usuário (malware, agente malicioso) | Acesso total ao arquivo do banco, à chave Iroh e à memória do servidor. | Fora de escopo, como hoje. Criptografia em repouso só ajuda com a instância trancada ou parada. |
| A rede local, com a porta exposta (`--host`, Docker sem `127.0.0.1:`) | Leitura/escrita total e administração do time, mesmo com `PAPRIKA_MCP_TOKEN`. | Exigir login ou token em toda superfície, além de TLS (ou proxy reverso) em redes não confiáveis. |
| Um par via Iroh | Limitado ao protocolo do time; quem não é membro cai antes do sync. | Já coberto pelo ADR 0004. |
| Quem tem o disco, um notebook perdido ou um volume Docker copiado | Banco inteiro, chave Iroh (permite se passar pelo membro) e log de operações. | Criptografia em repouso (do SO ou do próprio Paprika). |
| O provedor de armazenamento de um backup | Todo o conteúdo do backup. | Criptografia no cliente antes do envio. |
| Um agente via MCP | Edição total, por desenho. | Tokens por agente: revogáveis, atribuíveis e, depois, com escopo (só leitura). |

## Viabilidade por item

### 1. Login com usuário e senha (viável, esforço médio)

Cada pessoa roda a própria instância, então o Paprika usa uma única conta de dono por instância em vez de autenticação multiusuário.

- A senha é guardada como hash Argon2id (`golang.org/x/crypto/argon2`, Go puro). A sessão vai em um cookie `HttpOnly` e `SameSite=Strict`, checado em `/api/*`, `/ws` e no app, com rotas de login e logout e limite de tentativas.
- Agentes não digitam senha. O MCP precisa de tokens por agente criados no app (com nome, validade e, depois, escopo só leitura), mostrados uma vez e salvos como hash. O token também identifica o agente no histórico e nas assinaturas do time (no lugar do `User-Agent`). O `PAPRIKA_MCP_TOKEN` continua aceito como um desses tokens.
- O `paprika mcp` por stdio roda como o próprio usuário do SO, que já consegue ler o arquivo. Ele segue sem login enquanto o banco estiver em texto claro e passa a precisar da chave com criptografia em repouso (ver item 4).
- A interface (tela de login, configuração inicial e lista de tokens) precisa ser desenhada antes no Paprika, seguindo a regra design-first.

O esforço estimado é de 4 a 6 dias, incluindo a adaptação das suítes E2E, que hoje assumem ausência de login.

### 2. Chaves assimétricas derivadas da senha (viável via key wrapping)

Derivar a chave ed25519 direto da senha usando `Argon2id(senha, sal)` como semente tem três problemas:

1. Trocar a senha troca a chave, que é tanto o ID do endpoint Iroh quanto a chave de membro. Toda troca de senha forçaria uma rotação de chave no arquivo do time.
2. A força da chave fica limitada à força da senha. Quem vir um envelope assinado obtém o sal e a chave pública e pode testar senhas offline.
3. Esquecer a senha destrói a identidade no time sem volta.

Embrulhar as chaves (key wrapping) resolve os três problemas:

- Manter chaves aleatórias: uma chave de dados de 256 bits (DEK) e a chave Iroh aleatória que já existe.
- Guardar as duas cifradas (XChaCha20-Poly1305) em um arquivo keystore sob uma chave de cifragem de chaves (KEK) derivada da senha com Argon2id, junto de uma segunda cópia embrulhada por uma chave de recuperação mostrada uma única vez na configuração.
- Trocar a senha apenas reembrulha o keystore, deixando a identidade no time e os dados intactos.
- As chaves dos agentes continuam derivadas da chave de membro, conforme o ADR 0004.

Nesse desenho, a senha destranca as chaves sem amarrar a identidade à senha. O esforço estimado é de 2 a 3 dias além do item 1, mais a mudança no sidecar para receber a chave pelo stdin em vez de ler `key` do disco.

### 3. Segundo fator para recuperar a senha (conceito precisa mudar)

Como não existe servidor central para enviar código nem guardar cópia da chave, esse pedido mistura dois mecanismos distintos:

- 2FA no login (TOTP ou passkey) protege o acesso online a uma instância exposta. TOTP leva cerca de 2 dias em Go puro. Passkey exige contexto seguro, então funciona em `localhost`, mas não em `http://<IP da rede>` sem TLS.
- Recuperar dados cifrados exige outra chave que também embrulhe a DEK, pois um segredo TOTP guardado ao lado dos dados não acrescenta força criptográfica. Essa outra chave é a chave de recuperação (24 palavras ou um código imprimível), mantida offline pelo usuário.

A recuperação assistida pelo time (dividir a chave de recuperação entre membros com compartilhamento de segredo de Shamir) é uma possibilidade futura, mas acrescenta complexidade para pouco ganho no tamanho de time atual e não entra agora.

Com criptografia em repouso, perder a senha e a chave de recuperação significa perder os dados locais. Para reduzir esse risco, a configuração exige confirmar a chave de recuperação antes de avançar, os backups ficam cifrados (item 5) e os outros pares mantêm os workspaces compartilhados no modo time.

### 4. Criptografar o banco local (viável, três opções reais)

| Opção | Como funciona | Prós | Contras |
| --- | --- | --- | --- |
| A. Criptografia do SO ou do volume (LUKS, FileVault, BitLocker, volume Docker cifrado) | Documentada, sem mudança de código. | Zero código, cobre banco, pasta do time e arquivos temporários, sem custo de desempenho. | Depende do usuário; não protege um volume copiado para uma máquina sem criptografia. |
| B. VFS cifrada com `ncruces/go-sqlite3` (`vfs/adiantum` ou `vfs/xts`) | Troca o driver para o SQLite compilado em WASM rodando no wazero (ainda sem CGO); a VFS cifra cada página. | Cifra o arquivo inteiro, incluindo índices e WAL; mantém `CGO_ENABLED=0` e a imagem `FROM scratch`; chave passada na abertura. | Exige revalidar goose, todo o SQL e os orçamentos de desempenho (SQLite em WASM é mais lento que o modernc em algumas cargas); o formato difere do SQLCipher (`sqlite3` não abre). |
| C. SQLCipher ou SQLite3 Multiple Ciphers via CGO | `mattn/go-sqlite3` com build SQLCipher ou fork. | Formato padrão e muito auditado. | Abre mão do `CGO_ENABLED=0` (base dos ADRs 0001 e 0004) e dificulta a compilação cruzada e a imagem estática. |
| D. Criptografia de colunas JSON na aplicação | Cifra valores antes do `INSERT`. | Mantém o modernc. | Vaza estrutura (IDs, tamanhos, formato das tabelas), quebra consultas sobre conteúdo e mexe em todo caminho de escrita do `store.go`. Não recomendada. |

O `modernc.org/sqlite` não tem criptografia embutida, e os forks de terceiros que a adicionam têm pouco uso.

#### Pasta do time e subida sem intervenção

Seja qual for a opção do banco, a pasta do time também precisa ser cifrada. A chave Iroh vai para o keystore e o sidecar em Rust cifra o log de operações e o estado do Loro com a DEK (`chacha20poly1305`), do contrário a proteção fica parcial.

Uma instância cifrada não sobe sozinha (`restart: unless-stopped`) sem a chave. No comportamento proposto, o servidor sobe trancado, responde só com a tela de destrancar e devolve `423 Locked` para agentes até o dono destrancar. Uma flag `--key-file` ou o chaveiro do SO permitiriam subir sem ninguém, ao custo de guardar a chave ao lado dos dados.

O esforço estimado é de cerca de 1 dia para a opção A (documentação) e de 6 a 10 dias para a opção B (troca de driver, keystore, mudanças no sidecar, migração de bancos em texto claro via `VACUUM INTO` e validação de desempenho).

### 5. Backups criptografados (viável, melhor retorno por esforço)

Backups não dependem de login nem de criptografia em repouso, e reduzem o risco que esses recursos trazem caso o usuário perca a senha. O esforço estimado é de 3 a 5 dias para destinos em pasta local e S3, criptografia com `age`, agendamento e restauração.

#### Snapshots e criptografia

O `VACUUM INTO` (já usado nas migrações, ADR 0014) gera uma cópia consistente do banco sem parar o servidor, e a pasta do time entra no mesmo pacote.

Os arquivos são cifrados com [age](https://age-encryption.org) (`filippo.io/age`, Go puro) para uma chave pública X25519. Chaves assimétricas se encaixam bem aqui: backups agendados precisam só da chave pública e rodam sem a senha. A chave privada entra apenas na restauração e pode ficar offline ou embrulhada pela chave de recuperação.

#### Destinos e operação

- Os destinos suportados são uma pasta local (outro disco ou pasta sincronizada) e armazenamento compatível com S3 (AWS S3, Cloudflare R2, Backblaze B2, MinIO) via `minio-go` ou `aws-sdk-go-v2`. Outros destinos (WebDAV, SFTP, Google Drive) podem vir depois ou via `rclone` como comando externo. Usar um banco de dados como destino não é recomendado, porque backup é arquivo.
- A operação cobre `paprika backup` e `paprika restore`, agendamento opcional no `serve`, retenção (N diários e M semanais), indicador de "último backup" no app e um teste de restauração na CI.
- Credenciais do destino (como chaves S3) são segredos e ficam em variáveis de ambiente ou no keystore, nunca no banco em texto claro.

### 6. Fechar a brecha do token atual (pequeno, urgente se exposto)

- Aplicar uma única checagem de acesso em toda superfície HTTP (`/api/*`, `/ws`, `/mcp`, `/api/team/*`), em vez de proteger só `/mcp`.
- Fazer o `serve` recusar `--host` fora do loopback (e `--team`) sem credencial, salvo quando `--insecure-no-auth` for passado de forma explícita. Como o Docker faz bind em `0.0.0.0` dentro do container e publica em `127.0.0.1`, a regra precisa tratar esse caso (por uma variável de ambiente definida na imagem ou aceitando quando o token existir).

O esforço estimado é de 1 a 2 dias, quase todo em testes. Até o item 1 entrar, o navegador também precisa da credencial via cookie gravado no primeiro acesso ao endereço local (o mesmo fluxo de reivindicação descrito no onboarding abaixo).

## Decisões do mantenedor (2026-12-02)

- Ordem de entrega: primeiro fechar a brecha, depois backups criptografados, depois login e por fim criptografia em repouso.
- As chaves ficam separadas da senha. Chaves aleatórias ficam em um keystore que a senha e os códigos de recuperação destrancam; a chave de identidade nunca é derivada da senha.
- 2FA (TOTP) é opcional (opt-in) e nunca obrigatório.
- A criptografia em repouso usa `ncruces/go-sqlite3` com VFS cifrada (opção B). As opções A, C e D não são adotadas, mas a A fica na documentação como recomendação extra.
- Os backups seguem cifrados no cliente com `age`.
- Perfil de usuário vira um conceito próprio, acompanhado de um painel de configurações/administração.
- O onboarding cobre tanto instalações novas quanto quem vem das imagens antigas (sem login, banco em texto claro).
- A recuperação usa 6 códigos de recuperação mostrados uma vez; guardá-los é responsabilidade do usuário.

## Desenho resultante

### Perfil e painel de configurações

Cada instância tem um perfil de dono (escolha do mantenedor, 2026-12-02) com nome de exibição (hoje `--team-name`), avatar, senha, TOTP opcional, códigos de recuperação, tokens de agentes e a chave pública de membro Iroh em modo somente leitura.

O perfil fica dentro do banco cifrado. O keystore fica em um arquivo separado ao lado dele (`<db>.keys`, modo `0600`), pois o servidor precisa ler o keystore antes de abrir o banco.

O painel de configurações (desenhado antes no Paprika pela regra design-first) tem cinco seções:

| Seção | Conteúdo |
| --- | --- |
| **Perfil** | Nome de exibição, avatar e chave pública de membro Iroh somente leitura. |
| **Segurança** | Trocar senha, ligar ou desligar 2FA, gerar novos códigos de recuperação e gerenciar sessões ativas. |
| **Agentes** | Criar, nomear, dar validade e revogar tokens MCP, e mostrar a configuração MCP pronta para colar. |
| **Backups** | Destino, agenda, retenção, chave pública do backup, último resultado e instruções de restauração. |
| **Time** | Controles de time já existentes. |

### Keystore e códigos de recuperação

O keystore guarda três chaves aleatórias: a chave do banco (DEK) usada pela VFS cifrada, a chave que cifra o estado do sidecar e a chave de membro Iroh. As três são cifradas com XChaCha20-Poly1305 em slots: um slot embrulhado por `Argon2id(senha)` e um slot para cada código de recuperação. Trocar a senha reescreve só esse slot; o restante não muda.

Na configuração inicial, o Paprika gera 6 códigos de recuperação, cada um com pelo menos 100 bits de entropia (por exemplo, 20 caracteres base32 no formato `XXXXX-XXXXX-XXXXX-XXXXX`), para que cada código destranque os dados sozinho. A tela mostra os códigos uma única vez com opções de copiar, baixar (`.txt`) e imprimir, e só avança depois que o usuário digita um deles de volta para confirmar.

Cada código é de uso único: destrancar com um código exige escolher uma senha nova e remove o slot dele. O painel mostra quantos códigos restam e permite gerar 6 novos após confirmar a senha (invalidando os antigos).

Perder a senha e todos os 6 códigos significa perder os dados locais de forma permanente. O onboarding deixa isso claro; as mitigações são os backups cifrados e, em um time, as cópias guardadas pelos outros pares.

### Login, sessões e agentes

O login fica sempre ligado, inclusive em `localhost`, porque a senha é o que abre o banco cifrado.

O servidor sobe trancado: só a tela de destrancar responde, a API devolve `423 Locked` e o MCP devolve um erro informando ao agente que a instância está trancada. Após destrancar, o navegador recebe um cookie de sessão `HttpOnly` e `SameSite=Strict`.

#### Subida sem intervenção

Por escolha do mantenedor (2026-12-02), o servidor sobe sempre trancado por padrão, sem suporte a chaveiro do SO na primeira versão.

`--key-file <caminho>` só é aceito quando o keystore e o banco cifrado já existem. Ele destranca uma instância já configurada e nunca cria uma nova, de modo que a primeira configuração passa sempre pelo onboarding. O arquivo guarda a chave do banco desembrulhada e precisa ter modo `0600` (o servidor recusa permissões mais abertas). A documentação avisa que essa opção troca a proteção em repouso por reinícios sem intervenção humana.

#### Agentes e MCP por stdio

Agentes usam tokens por agente criados no painel (salvos como hash e mostrados uma única vez). O `PAPRIKA_MCP_TOKEN` é importado como o primeiro token durante a migração.

O `paprika mcp` (stdio) vira um cliente do servidor em execução, autenticado com um token, em vez de abrir o arquivo do banco diretamente.

### Onboarding

#### Primeira configuração (instância vazia)

1. Criar perfil e senha.
2. Ver os 6 códigos de recuperação e confirmar um deles.
3. Opcionalmente ativar 2FA.
4. Opcionalmente configurar um destino de backup.
5. Criar o primeiro token de agente e ver a configuração MCP.

#### Migração a partir de uma imagem antiga

Quando o servidor encontra um banco em texto claro sem keystore, ele sobe no modo *configuração necessária* e percorre os mesmos passos, executando a migração no final:

- Gerar um backup automático em texto claro com `VACUUM INTO` antes de mudar qualquer coisa.
- Copiar o banco em texto claro para o cifrado usando `VACUUM INTO` pela VFS cifrada.
- Mover a chave Iroh para o keystore e cifrar novamente o estado do sidecar.
- Importar `PAPRIKA_MCP_TOKEN` como o primeiro token de agente.

A cópia em texto claro permanece no disco até o usuário confirmar que o banco cifrado abre, e só então é apagada. A documentação avisa que apagar um arquivo em um SSD não garante que os dados sumiram.

#### Quem pode reivindicar a configuração inicial

Por escolha do mantenedor (2026-12-02), o primeiro acesso ao endereço local reivindica a configuração. Usuários não técnicos não leem logs, então nada é impresso lá.

Enquanto a instância não tem perfil, o primeiro navegador que abre `http://localhost:4777` recebe um link de onboarding de uso único (um token de configuração aleatório em um cookie `HttpOnly`), prendendo a configuração a esse navegador. Um segundo visitante vê "configuração em andamento". Se a configuração não terminar antes de o link expirar (proposta: 30 minutos), a instância recusa qualquer nova configuração até o servidor ser reiniciado (derrubando e subindo o container de novo), o que abre uma nova janela de primeiro acesso.

Como o Compose padrão publica apenas no `127.0.0.1` do host, o primeiro visitante está na própria máquina. O risco aparece quando alguém expõe a instância na rede (`--host` ou porta publicada além do loopback) antes de configurá-la, permitindo que outra pessoa na rede a reivindique primeiro. Três salvaguardas reduzem esse risco:

- o servidor registra e exibe na tela de onboarding que a configuração foi reivindicada e a partir de qual endereço;
- o `serve` recusa um bind exposto antes da primeira configuração (regra do passo 1);
- uma configuração reivindicada e não concluída deixa os dados intactos, já que a migração só começa no último passo.

Em 2026-12-02, o mantenedor aceitou esse risco como responsabilidade do usuário. A documentação registra isso com clareza, e as mitigações acima são salvaguardas, não garantias.

## Plano revisado

Cada passo entra em um PR separado, e passos de interface são desenhados antes no Paprika:

1. Fechar a brecha (item 6): exigir uma credencial em toda superfície HTTP e recusar bind exposto sem ela.
2. Backups cifrados (item 5): `paprika backup` e `paprika restore`, `VACUUM INTO` com a pasta do time, criptografia com `age` para chave pública, destinos em pasta local e compatível com S3, agendamento e retenção (CLI primeiro; a seção do painel vem no passo 4).
3. Troca do driver para `ncruces/go-sqlite3`, ainda sem criptografia: revalidar goose, todas as consultas e `pnpm test:perf` isoladamente, para que problemas de desempenho ou compatibilidade apareçam antes de a criptografia entrar.
4. Perfil, keystore, login, tokens de agentes, painel de configurações e onboarding de primeira configuração.
5. Ligar a criptografia (VFS cifrada e estado do sidecar) e o onboarding de migração para imagens antigas.
6. TOTP opcional.

Fora do plano: derivar a chave de identidade da senha, "2FA para recuperar a senha" no sentido literal, criptografia de colunas na aplicação, SQLCipher com CGO e banco de dados como destino de backup.

## Destinos de backup

Pasta local e armazenamento compatível com S3 (AWS S3, Cloudflare R2, Backblaze B2, MinIO) cobrem a primeira versão (escolha do mantenedor, 2026-12-02). Outros destinos ficam para depois.

## Consequências

- Os passos 1 a 4 são reversíveis; o passo 5 muda o formato do arquivo, então o passo 2 precisa sair antes.
- As suítes E2E e de API ganham uma fixture de login e de destrancar, e a documentação de agentes (`docs/*/mcp.md`, `connect-agent.md`) ganha o passo "criar um token".
- O `SECURITY.md` muda o modelo de ameaça de "sem autenticação" para "login sempre ligado, dados cifrados em repouso".
