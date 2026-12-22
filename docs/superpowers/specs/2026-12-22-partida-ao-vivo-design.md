# Partida ao vivo (primeira versão)

**Por quê:** o convite de "Organizar partida" é uma foto; quem entra precisa avisar o organizador, que refaz a lista. Na partida ao vivo cada jogador pega o próprio país e todos veem a mesma lista.

## Regras aprovadas
- O organizador cria a partida e recebe dois links: o dos jogadores e o secreto, que edita. Perdeu o secreto, não há recuperação em outro aparelho.
- O jogador escreve um apelido e pega um país livre na hora, sem aprovação. Um país por pessoa; no mesmo país, vale o primeiro clique. Ele só muda ou larga o próprio lugar, no aparelho em que entrou.
- Só o organizador muda dados e regras, adiciona ou remove países, reserva um lugar, tira alguém ou apaga a partida.
- A partida some 30 dias depois do início (ou da última mudança nos dados). Sem contas. Os saves nunca saem do navegador.
- Banco fora do ar: o resto do site, o convite e o link `#match=` continuam funcionando.

## Caminhos considerados
- **Supabase (escolhido):** grátis, PostgreSQL com funções; o site continua sendo um arquivo só no GitHub Pages. O projeto grátis pausa depois de cerca de uma semana sem uso.
- Firebase: parecido, mas regras de "um país por pessoa" ficam mais difíceis de garantir.
- Servidor próprio: mais liberdade, com custo e manutenção.

**Atualização por consulta a cada 5 s** com a aba visível (10 s quando o banco não responde), em vez de conexão permanente: sem biblioteca nova nem limite de conexões simultâneas. O próprio clique aparece na hora.

## Segurança
A chave do site é pública. As tabelas ficam num schema que a API não expõe, sem permissão para o papel público; tudo passa por sete funções (`live/schema.sql`) que conferem a chave do organizador ou o código do jogador, guardados só como hash. Limites gerais: 100 partidas novas por hora, 5000 no total, 60 países por partida.

**Limite conhecido:** sem contas, quem tem o link dos jogadores pode entrar mais de uma vez usando outro navegador. O organizador pode tirar.

## Fora desta versão
Lista pública de partidas, avisos no Discord, histórico de campanhas.
