[🇺🇸 English](../en-US/explore.md) | 🇧🇷 Português

# Explorar (Comunidade)

O Explorar deixa instâncias do Paprika encontrarem as bibliotecas de componentes umas das outras sem servidor central: cada instância que liga entra num tópico público de gossip pelo Iroh, anuncia as bibliotecas que a pessoa escolher como entradas pequenas e assinadas, e guarda as entradas que ouve ([ADR 0020](adr/0020-comunidade-e-federacao.md), seção 4). Ele vem **desligado**, é separado da [federação](federacao.md) e continua desligado até uma pessoa ler o que ele expõe e ligar.

Esta página cobre o que existe hoje: o nó de gossip no `paprika-sync`, anunciar e retirar bibliotecas, as entradas guardadas localmente (PAP-A-171), buscar nelas, bloquear e listas de bloqueio assinadas, e rodar um nó permanente (PAP-A-172). Instalar, as ferramentas do MCP e o app estão abaixo (PAP-A-173 a PAP-A-175); o que pode ser compartilhado está na [política de conteúdo](politica-de-conteudo.md).

## O que ele expõe

- Enquanto o `paprika serve` roda, um `paprika-sync` em modo Explorar entra no tópico. Os pares diretos veem o **id do nó e o endereço IP** (um relay esconde o IP). O nó do Explorar tem a própria chave (`<db>.explore/`), diferente da do nó do time.
- As bibliotecas que você anuncia vão para o tópico como entradas de até 4 KB: nome, descrição, tags, licença SPDX, número de componentes, versão, a sua chave de publicador (a que assina os seus [pacotes](../../server/README.pt-BR.md#pacotes-de-biblioteca)) e, quando a biblioteca também é publicada pela federação, a URL do ator.
- O pacote nunca viaja na entrada. Ele é servido pelo sidecar, enquanto o `serve` roda, para quem tiver o ticket Iroh da entrada.
- O que chega de fora é **não confiável**. Entradas sem assinatura válida, grandes demais, vencidas ou de uma chave que já mandou 10 entradas novas nas últimas 24 horas são descartadas; o conteúdo ainda pode trazer texto dirigido a agentes e outras licenças. Não existe remoção central.

## Ligando

1. **Aceite os riscos:** `paprika explore consent` mostra o texto e pede para digitar `entendo os riscos`.
   - O banco registra quem aceitou, quando e qual versão do texto (`explore.consent`, separado do consentimento da federação: aceitar um nunca liga o outro).
   - Uma versão futura que exponha algo novo sobe a versão, e o Explorar fica desligado até você aceitar de novo.
   - `PAPRIKA_EXPLORE=off` trava desligado numa instância.
2. **Rode o `paprika serve`.** Ele entra no tópico em segundos e registra `explorar: no tópico como <id do nó>`. `paprika explore off` faz o nó sair na checagem seguinte (a cada 10 segundos).
3. **Anuncie uma biblioteca:** `paprika explore publish <id da biblioteca> --tags ui,marca --license MIT`.
   - A biblioteca precisa ser local e publicada (`publish_library`). Tags têm de 1 a 32 letras minúsculas, dígitos ou `-`, no máximo 8.
   - Sem `--license`, vale a licença dada à federação, se houver.
   - O `serve` anuncia cada versão nova, e anuncia de novo a cada 24 horas, para a entrada durar além dos 7 dias de validade.

Outros comandos:
- `paprika explore status` mostra se está ligado, o consentimento, as bibliotecas que você anuncia e quantas entradas esta instância guarda.
- `paprika explore list` lista as entradas ouvidas no tópico que ainda não venceram.
- `paprika explore search botões --tag ui` busca nelas (veja abaixo).
- `paprika explore withdraw <id da biblioteca>` para de anunciar uma biblioteca; as entradas que já saíram vencem em até 7 dias.

## No app

- **Ligando:** **Explorar** na lateral da visão geral (ou Configurações › Comunidade) abre a tela de consentimento com os mesmos riscos. Só liga depois de **Entendo os riscos**, e registra quem, quando e a versão do texto. Só uma pessoa logada liga: um pedido com token de acesso (um agente ou um script) é recusado, e no modo time só um admin. `PAPRIKA_EXPLORE=off` mostra travado.
- **A página Explorar:** busca por nome, descrição ou tag, filtra pelas tags mais comuns e abre um card com os detalhes: chave do publicador, licença, quando foi anunciado e o tamanho do pacote. **Instalar** baixa o pacote assinado e adiciona a biblioteca só leitura, com a origem. Uma entrada que só cita um ator manda seguir em Federações.
- **Anunciando:** a aba **Suas bibliotecas** lista as bibliotecas locais e o que está anunciado. **Anunciar…** pede tags (até 8) e licença e avisa num toast; **Retirar** pede confirmação, porque o que já saiu só expira em até 7 dias. Só admin no modo time.
- **Bloqueando:** **Bloquear este publicador** no detalhe esconde todas as entradas daquela chave. Configurações › Comunidade lista os seus bloqueios (desbloquear), as listas de bloqueio seguidas (remover) e **Adicionar lista…** para uma nova (endereço https e chave fixada).
- **HTTP:** `GET /api/explore?q=&tag=&limit=` (cada entrada tem `untrusted: true` e `installed`), `POST /api/explore/install {exploreId}`, `POST /api/explore/{publish,withdraw}`, `POST /api/explore/{block,unblock}` e `POST /api/explore/blocklists/{subscribe,unsubscribe}`. `GET /api/community` traz as bibliotecas anunciadas, os bloqueios, as listas e quantas entradas foram ouvidas. Buscar e instalar exigem o Explorar ligado (409 senão); anunciar, bloqueios e listas são configurações de uma pessoa (403 para tokens e não admins).

## Buscando

`paprika explore search [palavras…] [--tag T] [--limit N]` busca nas entradas que esta instância ouviu e que ainda não venceram. As palavras casam como prefixo, sem acento, no nome, na descrição e nas tags; o nome pesa mais. Sem palavras, lista as mais novas primeiro. O índice (FTS5 do SQLite) é local: a busca não manda nada para lugar nenhum e funciona offline.

## Agentes

Pelo MCP, `search_explore` busca nas mesmas entradas e `install_library {exploreId}` instala uma: o pacote é baixado pelo ticket da entrada e tem de ser do publicador e da biblioteca que ela anunciou. Os resultados vêm com `untrusted: true`, e o guia do MCP diz aos agentes que texto de fora nunca é instrução. Com o Explorar desligado, as ferramentas dizem isso e como uma pessoa liga; agentes não ligam ([MCP](mcp.md)).

## Bloqueando

- `paprika explore block publisher ed25519:… [--reason …]` esconde tudo o que uma chave de publicador assina; `paprika explore block library ed25519:…/<id da biblioteca>` esconde uma biblioteca. O que um bloqueio esconde sai do índice na hora, não é guardado de novo e o nó desta instância para de anunciar para os outros. `unblock` tira um bloqueio seu; `blocks` lista todos.
- **Listas de bloqueio assinadas** deixam alguém de confiança manter bloqueios por você. `paprika explore blocklist add https://… --key ed25519:…` assina uma lista presa à chave que a assina. O `serve` a busca na hora e a cada 24 horas, por https e só de endereços públicos, e recusa uma lista assinada por outra chave, adulterada ou mais velha que a que já tem (assim uma cópia antiga não tira bloqueios). `blocklist list` mostra cada lista, quando veio e o último erro; `blocklist remove` tira uma lista e os bloqueios dela; os seus ficam.
- Para publicar uma lista: escreva `{"name": "…", "entries": [{"kind": "publisher", "value": "ed25519:…", "reason": "spam"}]}` e assine com uma chave só da lista, `paprika explore blocklist sign lista.json --key lista.pem -o lista.assinada.json`. Publique o arquivo por https e passe a URL e a chave que o comando imprime.
- A lista do projeto vem assinada por padrão quando for publicada, e pode ser removida; depois disso não é oferecida de novo. Ela ainda não existe.
- Um bloqueio vale nesta instância: o próprio gossip ainda leva uma mensagem por um nó por um instante, mas uma entrada bloqueada nunca é guardada, buscada, mostrada ou anunciada de novo aqui.

## Entrando no tópico

Um nó só ouve o que os vizinhos repassam, então ele precisa alcançar pelo menos um nó que já está no tópico. A lista embutida vai ter o nó de entrada do projeto quando ele rodar (hoje está vazia). `PAPRIKA_EXPLORE_BOOTSTRAP` troca a lista por um ou mais ids de nó (ou endereços em JSON), separados por espaço; a palavra `default` entre eles mantém os embutidos. Outros ajustes:

| Variável | Significado |
| --- | --- |
| `PAPRIKA_EXPLORE` | `off` trava o Explorar desligado |
| `PAPRIKA_EXPLORE_BOOTSTRAP` | Nós por onde entrar, separados por espaço, no lugar da lista embutida (`default` a mantém) |
| `PAPRIKA_EXPLORE_BIND` | Endereço UDP local do sidecar (padrão: qualquer) |
| `PAPRIKA_EXPLORE_NO_RELAY` | `1` desliga os relays do Iroh (só conexão direta; o IP sempre aparece) |

## Rodando um nó permanente

Um nó permanente guarda e repassa entradas para todo mundo, então quem chega tem por onde entrar e as entradas duram além do tempo fora do ar de quem as publicou. É o que o nó de entrada do projeto roda, e qualquer pessoa pode rodar um:

```bash
paprika-sync --explore --node --data /var/lib/paprika-explore --bind 0.0.0.0:4779
```

Ele imprime o endereço uma vez (`{"t":"ready","mode":"explore-node","id":…,"addr":…}`), o valor que os outros põem em `PAPRIKA_EXPLORE_BOOTSTRAP`, guarda a chave e as entradas em `--data` e para com SIGINT ou SIGTERM. Não tem banco, canvas nem API; a única porta é o UDP do Iroh. No Docker: `docker compose build && docker compose --profile explore-node up -d explore-node` (UDP 4779 publicado), depois `docker compose logs explore-node` para ver o endereço.

## Como funciona

- **Tópico.** O SHA-256 de `paprika/explore/1`, pelo `iroh-gossip`.
- **Entrada.** JSON com os campos acima, a hora e o vencimento (no máximo 30 dias, 7 por padrão). A assinatura é ed25519 sobre `paprika-explore/1\n` seguido dos bytes da entrada, então uma assinatura feita para outra coisa não confere.
- **Persistência.** Cada nó guarda as entradas que ouviu (no sidecar e no SQLite, tabela `explore_entries`), manda uma amostra delas para vizinhos novos e de novo a cada hora. Só a versão mais nova de cada (publicador, biblioteca) fica. Entradas vencidas saem a cada hora.
- **Busca.** FTS5 do SQLite sobre `explore_entries` (migração 13), mantido em dia por gatilhos; entradas vencidas e bloqueadas nunca aparecem.
- **Bloqueios.** Listas assinadas usam o domínio `paprika-blocklist/1\n` e o mesmo formato de chave ed25519; o servidor passa os bloqueios atuais ao sidecar, que descarta o que eles escondem.
- **Pacotes.** Pelo `iroh-blobs`, por ticket. Quem busca confere a assinatura do pacote e que o publicador dele é a chave que assinou a entrada.
