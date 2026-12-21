# Melhorias do Victoria 3 Overseer: prioridades e decisões

Data: 2026-12-21. Estado: **aprovado e implementado**, com as pendências abaixo.

## Situação da implementação

| # | Situação |
|---|---|
| 1 | Pronto. Correção depois da primeira entrega: o desemprego usa assalariados + desempregados como base, igual ao mapa |
| 2 | Pronto. `playthrough_id` é lido do save, mas falta confirmar em um save real onde ele fica e se não muda durante a campanha |
| 3 | Aviso e várias tabelas prontos. O gerador foi refeito e só passou por saves sintéticos; falta reproduzir a tabela 1.15.3 com o par real |
| 4 | Pronto |
| 5 | Pronto, mas desligado: o botão só aparece quando houver `demo/demo.json.gz`, feito de um save real com `tools/make-demo.mjs` |
| 6 | Pronto. Falta ver a prévia no Discord ou Reddit depois da publicação |
| 7, 8, 9, 10 | Prontos |

Nada foi testado com um save real, porque não há nenhum no repositório.

## Intenção

Hoje o site mostra um retrato fiel do save. O próximo passo é dizer **o que mudou** e
**o que merece ação**, e depois facilitar a chegada de novos jogadores.
O dono do projeto delegou a ordem e o caminho de cada item; as escolhas abaixo são
propostas do autor deste documento.

## Ordem

Critério: primeiro o que melhora o uso durante a partida, depois o que traz gente nova,
respeitando as dependências. Um item pequeno que destrava outro sobe na fila.

| # | Mudança | Tamanho | Depende de | Por que nesta posição |
|---|---|---|---|---|
| 1 | Alertas com limites | Pequeno | – | Corrige alertas que hoje disparam sempre; base do 2 |
| 2 | Comparar saves | Grande | 1 | Maior ganho para quem joga com o site aberto |
| 3 | Resistir a patches | Médio | – | Protege a função central; dá para fazer em partes |
| 4 | Celular e teclado | Pequeno | – | Quem chega por um link compartilhado pode estar no celular |
| 5 | Botão "Ver exemplo" | Médio | um save real | Mostra o produto a quem não tem save à mão |
| 6 | Prévia do link | Pequeno | 4 e 5 | Só vale divulgar depois que a visita funciona bem |
| 7 | Economia completa | Médio | – | Aprofunda uma página que já é útil |
| 8 | Brief com pergunta | Pequeno | 2 e 7 | Reaproveita mudanças e preços |
| 9 | Português | Grande | 1 a 8 | Traduzir antes obrigaria a refazer textos |
| 10 | Capa de jornal | Médio | 2 | Divertido para divulgar, mas não essencial |

Cada item é uma entrega separada, com testes e atualização do README.

## Regras para todos os itens

- Nenhum número inventado: dado ausente continua como "not in save"; toda conta ou limite
  nosso aparece explicado na tela.
- Nada é enviado para fora do navegador. Saves e arquivos do jogo nunca são alterados.
- A página continua sendo um único HTML que funciona baixado.
- Textos em inglês até o item 9.

---

## 1. Alertas com limites

**Hoje** (`src/alerts.js`): "Radicals" e "Unemployment" aparecem sempre que o save tem os
dados. Qualquer dívida é "HIGH": a Espanha do README recebe o alerta com 24% do crédito usado.

**Alternativas**
- A. Limites fixos, escritos na tela. Simples e verificável.
- B. Limites ajustáveis pelo usuário. Mais uma tela de opções antes de sabermos se é preciso.
- C. Só tendência. Não funciona com um único save.

**Decisão: A.** O item 2 acrescenta tendência depois.

| Alerta | NOTE | WATCH | HIGH |
|---|---|---|---|
| Dívida / crédito | acima de 0 | 50% | 80% |
| Radicais / população | – | 10%, ou mais radicais que legalistas | 20% |
| Desempregados / (assalariados + desempregados) | 5% | 10% | – |

Os limites são escolha nossa, não regras do jogo, e o texto do alerta deve dizer isso.
Cada alerta ganha um link para a página do problema; o de prédios abre o estado do pior caso.
A lista passa a vir ordenada por gravidade.

**Muda:** `src/alerts.js`, `src/views/overview.js`, `src/app.js` (navegação), testes de alertas.
**Pronto quando:** cada limite tem teste logo abaixo e no valor exato; valores baixos não
geram alerta; dados ausentes não geram alerta; o clique leva à página certa.

## 2. Comparar saves

**Hoje** (`src/app.js`, `showModel`): cada save substitui o anterior, sem comparação.

**Alternativas**
- A. Comparar só com o save anterior, em memória. Rápido, mas se perde ao fechar a aba.
- B. Guardar um resumo pequeno de cada save no navegador (IndexedDB) e comparar com qualquer um.
- C. Reler todos os saves da pasta. Lento e pesado: um save pode ter 136 MB.

**Decisão: B, em duas entregas.** A primeira faz A com o formato de resumo de B; a segunda
passa a guardar os resumos. Assim o valor chega cedo e nada é refeito.

**Resumo guardado:** data, país, PIB, saldo semanal, dívida, população, radicais, legalistas,
desempregados, prestígio, alfabetização, leis, guerras e, por prédio, nível e lucro.
Prédios são identificados por estado + tipo, porque o modelo atual não guarda o id.

**Comportamento**
- Cartão "Since last save" no Overview: variação dos números principais, leis que mudaram,
  guerras que começaram ou acabaram, prédios que passaram a dar prejuízo ou saíram dele.
- Os alertas ganham "subindo" ou "caindo" quando há comparação.
- Só compara saves da mesma campanha e do mesmo país, com data de jogo posterior.
  Carregar um save mais antigo recomeça a comparação.
- Segunda entrega: seletor "Compare with", até 200 resumos por campanha (os mais antigos
  saem primeiro) e botão "Clear history".
- Se o navegador bloquear o armazenamento, funciona só em memória.

**A confirmar:** a tabela de códigos tem o nome `playthrough_id`, provável identificador da
campanha. É preciso achar onde ele fica em um save real. Sem ele, a comparação usa país + data
e avisa que não consegue garantir que é a mesma campanha.

**Muda:** novos `src/snapshot.js`, `src/compare.js` e `src/history.js`; `src/parse.js`,
`src/extract.js`, `src/app.js`, `src/views/overview.js`.
**Pronto quando:** testes cobrem campanha diferente, país diferente, data anterior, dado
ausente e armazenamento bloqueado; seguir a pasta mostra a comparação no segundo save.

## 3. Resistir a patches

**Hoje:** saves normais e Ironman dependem da tabela 1.15.3. O site avisa se a versão é outra,
mas não diz o que fazer. `build.mjs` embute só a tabela mais nova, então publicar a de um
patch prejudicaria quem ficou no anterior. O programa que gerou a tabela não está no repositório.

**Alternativas**
- A. Só melhorar o aviso.
- B. Embutir várias tabelas, escolher pela versão do save e pôr o gerador no repositório.
- C. Buscar tabelas na internet. Quebra o uso baixado e a promessa de só ler localmente.

**Decisão: B, incluindo o aviso de A.** A tabela atual tem cerca de 42 KB, em uma página de
365 KB, então cabem as 3 versões mais recentes.

**Entregas, em ordem**
1. Aviso com link para o passo a passo de contribuição e a alternativa `-debug_mode`.
2. Várias tabelas, com escolha pela versão exata; sem ela, a mais próxima e o aviso.
3. Gerador: recebe um save normal e um de debug do mesmo momento e produz a tabela.

**Precisa de você:** o gerador original, se existir, ou um par de saves para refazê-lo.
**Muda:** `build.mjs`, `src/parse.js`, `src/parse.worker.js`, `src/players.js`, `src/app.js`,
nova pasta `tools/`.
**Pronto quando:** testes provam a escolha da tabela certa e o aviso; o gerador reproduz
a tabela 1.15.3 a partir do par original.

## 4. Celular e teclado

**Hoje:** não há regra para telas pequenas. Medido em 390 px de largura, o cabeçalho e o menu
ocupam 670 px e a página rola para o lado. As abas também não recebem foco com Tab.

**Alternativas**
- A. Adaptar o CSS atual.
- B. Fazer uma versão separada para celular. Dobra a manutenção.

**Decisão: A.** Até 900 px os cartões ficam em duas colunas; até 600 px, em uma.
O menu rola na horizontal, o cabeçalho empilha e tabelas largas rolam dentro do cartão.
As abas viram links de verdade (`href="#economy"`).
Abrir um save grande no celular pode falhar por memória (estimativa de 1 GB): a meta é uma
boa leitura e o exemplo do item 5, não garantir saves de 136 MB.

**Muda:** `src/index.html`, `src/app.js`, colunas fixas nas views.
**Pronto quando:** em 390 e 768 px nenhuma das 7 páginas rola para o lado; todas as abas
funcionam com Tab e Enter; a aparência no computador não muda.

## 5. Botão "Ver exemplo"

**Hoje:** sem um save, o visitante só vê a tela de abertura.

**Alternativas**
- A. Embutir um save inteiro. Grande demais.
- B. Embutir só o modelo já extraído de um save real, compactado.
- C. Inventar um país. Contraria a regra de não inventar números.

**Decisão: B.** Um script gera o exemplo a partir de um save e remove o nome do jogador.
Botão "See an example" na abertura e faixa "Example campaign" com "Open your save" enquanto
ele estiver na tela. O exemplo não entra no histórico do item 2.
O mapa fica de fora, pois exige arquivos do jogo; a página explica isso. Os bens usam uma
lista simples de nomes escrita por nós, sem copiar arquivos do jogo e sem preço base.

**Limite:** até 150 KB a mais na página. Se passar, cortar a lista de estados do mundo,
usada só pelo mapa.
**Precisa de você:** um save que possa ser publicado, como o da Espanha de 1857.
**Muda:** novo `tools/make-demo.mjs`, novo `demo/`, `build.mjs`, `src/index.html`, `src/app.js`.
**Pronto quando:** um clique abre as páginas sem rede; o arquivo não contém nome de jogador;
abrir um save real substitui o exemplo por completo.

## 6. Prévia do link

**Hoje:** o endereço compartilhado não tem descrição nem imagem.

**Alternativas**
- A. Descrição e imagem fixas.
- B. Prévia diferente para cada campanha. Exige servidor e envio de dados.

**Decisão: A.** Metadados de descrição, Open Graph e Twitter, com imagem de 1200×630 publicada
ao lado da página. A página baixada não depende dela. Também entra um ícone de aba embutido.

**Muda:** `src/index.html`, `build.mjs`, nova imagem em `docs/img/`.
**Pronto quando:** `dist/` contém a imagem, o endereço dela é absoluto e a prévia aparece
em um teste real no Discord ou Reddit depois da publicação.

## 7. Economia completa

**Hoje** (`src/views/economy.js`): só os 12 bens que mais variaram. Um bem abaixo do preço
base aparece como "-12% over base", que é confuso.

**Alternativas**
- A. Mostrar todos na tabela, com ordenação, busca e filtros.
- B. Criar uma página "Market". Mais uma aba em um menu que já tem 7.

**Decisão: A.** Continua abrindo com 12 linhas e um botão "Show all". Ordena por nome, preço,
variação e diferença do preço base. Filtros "Expensive" (25% ou mais acima da base) e "Cheap"
(25% ou mais abaixo), com o limite escrito na tela. Sem a pasta do jogo não há preço base:
os filtros ficam desativados, com explicação. O texto passa a "12% below base".
Preço alto não será chamado de "falta": o modelo atual não tem oferta e demanda.

**Muda:** `src/views/economy.js`, estado de interface em `src/app.js`.
**Pronto quando:** ordenação e filtros têm testes com dados ausentes e sobrevivem à
atualização automática de um novo save.

## 8. Brief com pergunta

**Hoje** (`src/brief.js`): copia dados, sem pergunta. Preços e guerras não entram.

**Alternativas**
- A. Perguntas prontas e um campo livre, somados ao texto copiado.
- B. Chamar uma IA dentro do site. Exige chave, custo e envio de dados.

**Decisão: A.** Opções: "General advice", "Get out of debt", "Grow the economy",
"Calm unrest", "Prepare for war" e "Your own question". A pergunta vai no começo, com um
pedido para a IA usar só os dados fornecidos e dizer o que falta. Entram guerras, os 10 bens
mais distantes do preço base (ou os que mais variaram, sem a pasta do jogo) e as mudanças
do item 2. "No question" mantém o brief como hoje.

**Muda:** `src/brief.js`, `src/views/brief.js`.
**Pronto quando:** Markdown e JSON trazem os mesmos dados e a escolha sobrevive à atualização.

## 9. Português

**Hoje:** textos em inglês espalhados pelas páginas; nomes do jogo só em inglês.

**Alternativas**
- A. Um dicionário por idioma dentro da página.
- B. Uma página separada por idioma. Divide links e publicação.

**Decisão: A**, com inglês e português do Brasil. Segue o idioma do navegador, com seletor no
cabeçalho que fica lembrado. Números e datas seguem o idioma. Nomes do jogo vêm da pasta
`localization/braz_por`, se existir na instalação (a confirmar); senão, em inglês.
O brief usa o idioma escolhido.

**Muda:** novo `src/i18n.js`, `src/format.js`, `src/follow.js`, `src/gamefiles.js` e todas as views.
**Pronto quando:** um teste falha se faltar tradução; as 7 páginas não quebram o layout
com os textos em português, inclusive no celular.

## 10. Capa de jornal

**Alternativas**
- A. Desenhar a imagem no navegador (canvas) e baixar em PNG.
- B. Instruir o usuário a tirar uma captura. Resultado irregular.

**Decisão: A.** Imagem de 1200×1500 com país, data, manchete, 4 números e o gráfico do PIB.
A manchete vem de regras fixas sobre fatos do save ou da comparação, como uma guerra iniciada
ou uma lei mudada; sem fato relevante, usa o PIB. Nunca inclui o nome do jogador.
Usa as fontes do site ou, sem elas, as do sistema.

**Muda:** novo `src/cover.js`, botão no Overview.
**Pronto quando:** o PNG sai sem rede, com nomes longos e dados ausentes, e cada manchete tem
um teste ligado ao fato que a gerou.

---

## Fora do escopo

Suporte a mods, contas de usuário, servidor, chamada de IA dentro do site e edição de saves.

## Pequenas correções junto com os itens

- README: "Keys 1–6" no passo a passo; são 7 páginas (item 1).
- `build.mjs`: o comentário diz para nunca publicar a tabela, mas ela já é pública (item 3).
- README: a imagem do passo 2 ainda diz que só saves de debug funcionam (item 5).

## O que depende do dono do projeto

1. Um save real para testar o item 2 e localizar `playthrough_id`; de preferência dois da mesma campanha.
2. O gerador da tabela ou um par de saves (item 3).
3. Autorização para publicar um save como exemplo (item 5).

O item 1 não depende de nada disso.
