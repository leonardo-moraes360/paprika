[🇺🇸 English](../en-US/explore.md) | 🇧🇷 Português

# Explorar (Comunidade)

O Explorar deixa instâncias do Paprika encontrarem as bibliotecas de componentes umas das outras sem servidor central: cada instância que liga entra num tópico público de gossip pelo Iroh, anuncia as bibliotecas que a pessoa escolher como entradas pequenas e assinadas, e guarda as entradas que ouve ([ADR 0020](adr/0020-comunidade-e-federacao.md), seção 4). Ele vem **desligado**, é separado da [federação](federacao.md) e continua desligado até uma pessoa ler o que ele expõe e ligar.

Esta página cobre o que existe hoje (PAP-A-171): o nó de gossip no `paprika-sync`, anunciar e retirar bibliotecas e as entradas guardadas localmente. Busca, listas de bloqueio e o nó de entrada do projeto chegam com o PAP-A-172; instalar pelo Explorar, a interface e as ferramentas do MCP, com os PAP-A-173 a PAP-A-175.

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
- `paprika explore withdraw <id da biblioteca>` para de anunciar uma biblioteca; as entradas que já saíram vencem em até 7 dias.

## Entrando no tópico

Um nó só ouve o que os vizinhos repassam, então ele precisa alcançar pelo menos um nó que já está no tópico. Até existir o nó de entrada do projeto (PAP-A-172), defina `PAPRIKA_EXPLORE_BOOTSTRAP` com um ou mais ids de nó (ou endereços em JSON), separados por espaço. Outros ajustes:

| Variável | Significado |
| --- | --- |
| `PAPRIKA_EXPLORE` | `off` trava o Explorar desligado |
| `PAPRIKA_EXPLORE_BOOTSTRAP` | Nós por onde entrar, separados por espaço |
| `PAPRIKA_EXPLORE_BIND` | Endereço UDP local do sidecar (padrão: qualquer) |
| `PAPRIKA_EXPLORE_NO_RELAY` | `1` desliga os relays do Iroh (só conexão direta; o IP sempre aparece) |

## Como funciona

- **Tópico.** O SHA-256 de `paprika/explore/1`, pelo `iroh-gossip`.
- **Entrada.** JSON com os campos acima, a hora e o vencimento (no máximo 30 dias, 7 por padrão). A assinatura é ed25519 sobre `paprika-explore/1\n` seguido dos bytes da entrada, então uma assinatura feita para outra coisa não confere.
- **Persistência.** Cada nó guarda as entradas que ouviu (no sidecar e no SQLite, tabela `explore_entries`), manda uma amostra delas para vizinhos novos e de novo a cada hora. Só a versão mais nova de cada (publicador, biblioteca) fica. Entradas vencidas saem a cada hora.
- **Pacotes.** Pelo `iroh-blobs`, por ticket. Quem busca confere a assinatura do pacote e que o publicador dele é a chave que assinou a entrada.
