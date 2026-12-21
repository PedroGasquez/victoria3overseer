# Barra lateral e página "Organizar partida"

**Para quê:** quem organiza uma partida multiplayer de Victoria 3 monta a lista de jogadores e
países no site e manda o convite no Discord, antes de existir um save.

**Protótipo aprovado:** https://claude.ai/artifact/GzxgQP1pAvHumyeCPZGujg (privado do dono do projeto).

## Abordagens

- **A. Só o organizador edita; a partida viaja dentro do link.** Sem servidor nem contas. Um link
  enviado não muda sozinho.
- B. Cada jogador escolhe o país pelo site. Prático para grupos grandes, mas exige serviço externo
  e proteção contra abuso, e quebra a promessa de que nada sai da página.

**Decisão: A.**

## O que muda

- **Barra lateral** desde a tela inicial: Abrir save, Multiplayer (Organizar partida), Meu país (as 7
  páginas), Discord e idioma. Substitui o menu do topo. Até 900 px, abre por um botão.
- **Organizar partida** (`#match`): nome, dia e hora, versão, DLCs e mods, regras, jogadores com país
  e situação. Avisa quando um país se repete. O rascunho fica só neste navegador.
- **Copiar convite:** texto para o Discord, com a hora no fuso de cada leitor (`<t:…:F>`). Avisa acima
  de 2000 caracteres, o limite de uma mensagem.
- **Copiar link** (`#match=…`): a partida compactada depois do `#`, parte do endereço que o navegador
  não envia ao servidor. Quem abre vê só leitura, no próprio horário, e pode copiar para editar.

## Decisões menores (minhas)

- País é texto livre com sugestões: mods têm outros países e o site não traz arquivos do jogo.
- Jogador vazio = "Livre"; com nome, "Confirmado" ou "Talvez".
- Substituir ou apagar um rascunho preenchido pede um segundo clique.
- Sem save, as páginas de "Meu país" levam à tela de abrir save. Um save recarregado pela pasta
  seguida não tira a pessoa da página da partida.
- Link quebrado mostra um aviso. Tudo que vem do link é tratado como texto e tem tamanho limitado.

**Fora do escopo:** servidor, contas, edição em grupo, várias partidas salvas, lembretes.
