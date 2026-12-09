[🇺🇸 English](../en-US/content-policy.md) | 🇧🇷 Português

# Política de conteúdo para bibliotecas compartilhadas

Esta política vale para as bibliotecas de componentes que as pessoas compartilham pelo Paprika: publicadas fora pela [federação](federacao.md), anunciadas no [Explorar](explorar.md) ou passadas como arquivos `.paprika-lib` ([ADR 0020](adr/0020-comunidade-e-federacao.md)). Ela diz o que pode ser compartilhado, como o projeto modera e como retirar.

O Paprika **não tem servidor central nem remoção central**. Cada instância decide o que mostra: pelos próprios bloqueios e pelas listas de bloqueio assinadas que segue. O projeto mantém uma dessas listas (abaixo), e o [Código de Conduta](CODE_OF_CONDUCT.md) vale para o que você publica.

## O que você pode compartilhar

- **Só o que você tem direito de compartilhar.** Componentes, ícones, ilustrações e textos feitos por você, ou recebidos sob uma licença que permite redistribuir.
- **Uma licença, em SPDX.** Pacotes e entradas do Explorar levam uma expressão SPDX (`MIT`, `CC-BY-4.0`, `CC0-1.0`, `Apache-2.0`, …). O Paprika aceita qualquer expressão SPDX válida e confere só o formato, não o que ela permite. Sem licença, a biblioteca aparece como "licença não informada" e, por padrão, nada é concedido: diga o que as pessoas podem fazer.
  - Para material de design o projeto recomenda `CC-BY-4.0` (exige crédito) ou `CC0-1.0` (sem condições). Para código de componentes, `MIT` ou `Apache-2.0`.
  - Uma biblioteca que inclui trabalho de outra pessoa mantém a licença desse trabalho. Se ela não for compatível com a que você declara, não publique.
- **Fontes.** Um pacote cita famílias de fonte; ele nunca leva arquivos de fonte, e o Paprika recusa recursos remotos dentro de pacotes. Quem instala desenha com as fontes que a sua instância tem (do sistema ou [buscadas sob demanda](adr/0016-texto-no-servidor-alem-da-inter.md)). Não contorne isso embutindo a fonte como imagem ou caminho, a menos que a licença dela permita redistribuir.
- **Marcas de terceiros.** Não publique logos, marcas ou nomes de produto que não são seus ou que você não tem permissão de usar, e não apresente uma biblioteca como oficial de uma marca, empresa ou projeto que não a publicou. Ícones que representam uma marca (por exemplo numa barra "compartilhar em") só valem dentro das regras de uso da própria marca.
- **Proibido em qualquer caso:** conteúdo ilegal onde você ou quem recebe estão, malware ou qualquer coisa feita para explorar quem abre, texto escrito para manipular agentes de IA contra a pessoa que os usa (o Paprika marca tudo que vem de fora como não confiável, mas publicar isso de propósito é abuso), se passar por outra pessoa ou organização, dados pessoais de terceiros e assédio como descrito no Código de Conduta.

## A lista de bloqueio do projeto

O ADR 0020 dá a cada instância uma lista de bloqueio mantida pelo projeto, ligada por padrão e removível em **Configurações › Comunidade**. Ela é assinada (`paprika-blocklist/1`), buscada por https uma vez por dia e só anda para a frente: uma lista mais antiga nunca substitui uma mais nova.

- **O que entra nela:** publicadores ou bibliotecas que quebram as regras acima e que alguém denunciou. Cada entrada cita uma chave de publicador ou uma biblioteca (`<publicador>/<biblioteca>`), com um motivo curto.
- **O que ela faz:** uma instância que segue a lista tira essas entradas do Explorar e para de reanunciá-las. Ela não mexe na instância de ninguém: bibliotecas já instaladas continuam onde estão, e os bloqueios da federação são outros (por domínio ou ator, na página Federações).
- **Situação:** o endereço e a chave da lista saem vazios hoje. Até o projeto publicá-los, as instâncias têm só os próprios bloqueios e as listas que adicionarem.

## Denunciando

Denuncie uma biblioteca ou um publicador de forma privada pelo formulário [Report a vulnerability](https://github.com/leonardo-moraes360/paprika/security/advisories/new) do repositório, com um título que comece com `[Content]`. Inclua a chave do publicador, o id ou nome da biblioteca, onde você viu (entrada do Explorar ou handle do ator) e o que está errado. Quem tem direitos sobre um trabalho deve dizer qual é o seu e como conferir.

O mantenedor analisa as denúncias como o Código de Conduta descreve. Um publicador que entrou na lista pode responder pelo mesmo formulário; uma entrada colocada por engano sai na versão seguinte da lista.

## Retirando

Você pode parar de compartilhar a qualquer hora, mas **as cópias já enviadas ficam com quem as recebeu**.

- **Federação:** **Retirar** na página Federações, ou `paprika federation withdraw <biblioteca>`. Os seguidores recebem um `Delete`: instâncias do Paprika marcam a biblioteca como retirada e mantêm a cópia; Mastodon e GoToSocial apagam a conta e os posts.
- **Explorar:** `paprika explore withdraw <biblioteca>`. A instância para de anunciar; as entradas que já saíram expiram em até 7 dias, porque o gossip não tem como desfazê-las.
- **Desligar um recurso** em **Configurações › Comunidade** para os dois de uma vez.
