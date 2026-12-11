[🇺🇸 English](../en-US/content-policy.md) | 🇧🇷 Português

# Política de conteúdo para bibliotecas compartilhadas

Esta política vale para as bibliotecas de componentes compartilhadas pelo Paprika: publicadas pela [federação](federacao.md), anunciadas no [Explorar](explorar.md) ou repassadas como arquivos `.paprika-lib` ([ADR 0020](adr/0020-comunidade-e-federacao.md)).

O Paprika não tem servidor central nem remoção central. Cada instância decide o que mostrar pelos próprios bloqueios e pelas listas de bloqueio assinadas que segue. O projeto mantém uma lista de bloqueio assinada, e o [Código de Conduta](CODE_OF_CONDUCT.md) vale para tudo o que você publica.

## O que você pode compartilhar

Compartilhe só componentes, ícones, ilustrações e textos feitos por você, ou recebidos sob uma licença que permita redistribuí-los.

### Licenças

Pacotes e entradas do Explorar levam uma expressão SPDX (`MIT`, `CC-BY-4.0`, `CC0-1.0`, `Apache-2.0` e similares). O Paprika aceita qualquer expressão SPDX válida. Ele confere apenas se a sintaxe é válida, sem avaliar o que a licença permite. Sem uma expressão SPDX, a biblioteca aparece como "licença não informada" e não concede nenhum direito por padrão, então informe sempre o que outras pessoas podem fazer com o seu trabalho.

Para material de design, o projeto recomenda `CC-BY-4.0` (exige crédito) ou `CC0-1.0` (sem condições). Para código de componentes, recomenda `MIT` ou `Apache-2.0`.

Qualquer biblioteca que inclua trabalho de outra pessoa mantém a licença desse trabalho. Se ela não for compatível com a licença que você declara, não publique.

### Fontes

Um pacote cita apenas famílias de fonte e nunca leva arquivos de fonte. O Paprika também recusa recursos remotos dentro de pacotes. Quando alguém instala uma biblioteca, a instância desenha o texto com as fontes que já tem disponíveis, seja do sistema ou [buscadas sob demanda](adr/0016-texto-no-servidor-alem-da-inter.md).

Não contorne isso embutindo uma fonte como imagem ou caminho, a menos que a licença dela permita redistribuição.

### Marcas de terceiros

Não publique logos, marcas ou nomes de produto que não sejam seus ou que você não tenha permissão de usar. Você também não pode apresentar uma biblioteca como oficial de uma marca, empresa ou projeto que não a publicou. Ícones que representam uma marca, como os de uma barra "compartilhar em", só valem dentro das regras de uso da própria marca.

## O que não é permitido

É proibido em qualquer caso:

- Conteúdo ilegal onde você ou quem recebe estão.
- Malware ou qualquer coisa feita para explorar quem abre.
- Texto escrito para manipular agentes de IA contra a pessoa que os usa. O Paprika marca conteúdo externo como não confiável, e publicar esse tipo de texto de propósito é abuso.
- Se passar por outra pessoa ou organização.
- Dados pessoais de terceiros.
- Assédio, como descrito no [Código de Conduta](CODE_OF_CONDUCT.md).

## A lista de bloqueio do projeto

Pelo [ADR 0020](adr/0020-comunidade-e-federacao.md), cada instância vem com uma lista de bloqueio mantida pelo projeto. Ela vem ligada por padrão, e você pode removê-la em **Configurações › Comunidade**. A lista é assinada (`paprika-blocklist/1`), buscada por HTTPS uma vez por dia e só avança: uma lista mais antiga nunca substitui uma mais nova.

### O que entra na lista e o que ela faz

A lista inclui publicadores ou bibliotecas denunciados por quebrar essas regras. Cada entrada informa uma chave de publicador ou uma biblioteca (`<publicador>/<biblioteca>`) com um motivo curto.

Uma instância que segue a lista retira essas entradas do Explorar e para de reanunciá-las. A lista nunca altera a instância de ninguém: bibliotecas já instaladas continuam onde estão. Os bloqueios da federação são separados e funcionam por domínio ou ator na página **Federações**.

### Situação atual

O endereço e a chave da lista saem vazios hoje. Até o projeto publicá-los, as instâncias contam só com os próprios bloqueios e com as listas que adicionarem.

## Denunciando

Denuncie uma biblioteca ou um publicador de forma privada pelo formulário [Report a vulnerability](https://github.com/paprikaoss/paprika/security/advisories/new) do repositório, com um título que comece com `[Content]`. Inclua:

- A chave do publicador.
- O ID ou nome da biblioteca.
- Onde você viu a biblioteca (entrada do Explorar ou handle do ator).
- O que está errado.
- Se você tem direitos sobre o trabalho, qual é o seu e como conferir.

O mantenedor analisa as denúncias como descrito no [Código de Conduta](CODE_OF_CONDUCT.md). Um publicador que entrou na lista pode responder pelo mesmo formulário, e qualquer entrada adicionada por engano sai na versão seguinte da lista.

## Retirando

Você pode parar de compartilhar a qualquer hora, mas as cópias já enviadas ficam com quem as recebeu.

| Canal | Como retirar | Efeito |
| --- | --- | --- |
| Federação | Clique em **Retirar** na página **Federações**, ou rode `paprika federation withdraw <biblioteca>` | Os seguidores recebem um `Delete`. Instâncias do Paprika marcam a biblioteca como retirada e mantêm a cópia; Mastodon e GoToSocial apagam a conta e os posts. |
| Explorar | Rode `paprika explore withdraw <biblioteca>` | Sua instância para de anunciar a biblioteca. As entradas que já saíram expiram em até 7 dias, porque o gossip não tem como desfazê-las. |

Desligar um recurso em **Configurações › Comunidade** interrompe os dois de uma vez.
