# RLR

Rocket League Replay: um player 3D de replays do Rocket League, feito para
gravar vídeos por cima deles. Solte um arquivo `.replay` e assista à partida de
qualquer lugar, pela câmera de qualquer jogador, pause, avance quadro a quadro
e desenhe sobre o momento congelado.

No ar em [muanlartins.com.br/rlr](https://muanlartins.com.br/rlr/) (também em
[muanlartins.com/rlr](https://muanlartins.com/rlr/) e
[muanlartins.github.io/rlr](https://muanlartins.github.io/rlr/)).

## Como usar

```sh
./run.sh
```

Ele instala o que faltar, sobe o servidor de desenvolvimento na porta 5180 e
abre a página. Aí é só soltar um arquivo `.replay` na página, ou abrir
`?replay=<url>` para carregar um direto. Os replays ficam na pasta `Demos` do
jogo, ou no [ballchasing.com](https://ballchasing.com) (entre na conta para
baixar).

| Tecla | Faz |
|---|---|
| Espaço | Reproduz / pausa |
| ← → | Um quadro para trás / para a frente (pausa) |
| Shift ← → | Cinco segundos para trás / para a frente |
| 0 | Câmera livre (arraste para girar, role para dar zoom) |
| S | Liga / desliga o som do jogo (boost e motor de cada carro, pulos, batidas, boost pads, gols, demolições e torcida) |
| 9 | De cima |
| 1–6 | Segue um jogador com as configurações de câmera dele (ou clique nele no topo) |
| J | Jogar daqui com o jogador que você está seguindo |
| P, A, C | Caneta, seta, círculo (de novo para largar a ferramenta) |
| X | Apaga o desenho |
| Esc | Larga a ferramenta |

Os desenhos são do momento pausado: dar play apaga.

## Jogar daqui (experimental)

"Jogar daqui" (J) pega o carro do jogador que você está seguindo no momento
pausado e passa para você, no [RocketSim](https://github.com/ZealanL/RocketSim),
a física do Rocket League refeita por fora, no controle ou no teclado. Os outros
seguem o replay, e a bola também, até você tocar nela: dali em diante a jogada é
sua. R (Start no controle) tenta o mesmo momento de novo.

O marcador de um gol na linha do tempo abre o gol: veja desde 5 s antes,
defenda com alguém do time que tomou, ou marque de novo com alguém do time que
fez. Cada tentativa diz como foi ("Defendeu!", "Tomou o gol") e entra na
contagem.

Enquanto joga: a velocidade do jogo (100% até 25%), o início (parado até o seu
primeiro comando, ou com embalo de 2 s do replay), o fantasma do seu carro na
partida para comparar, boost infinito e os controles (qualquer botão ou tecla,
a zona morta do analógico, inclinação invertida; guardados no navegador).
`?play` é o free play: um carro, a bola, boost infinito.

## Técnicas (experimental)

Para treinar o tempo de cada tecla no teclado e mouse, por enquanto o
speedflip: "Técnicas" na página inicial, ou `?tecnicas`. Do kickoff do meio ou
de uma diagonal (33 de boost) até a bola, com o flip para qualquer lado. No
teclado, a diagonal do flip vem do air roll direcional (Acelerar + air roll
segurado desde o começo), não da seta pro lado: o jogo soma yaw e roll para a
direção do flip. Os outros jeitos de chegar na bola ficam só para comparar o
tempo:

| Até a bola | Do meio | Da diagonal |
|---|---|---|
| Speedflip | 2,483 s | 1,91 s |
| Front flip cancelado | 2,445 s | |
| Front flip | 2,528 s | |
| Só boost | 2,624 s | 2,22 s |

- **As teclas não foram escritas à mão.** Para cada técnica, uma busca joga
  milhares de variações na mesma física do free play (o RocketSim) e fica com a
  que chega na bola mais cedo, caindo de rodas e de frente para ela. A busca
  prefere receitas que não desmoronam com 8 ms de erro no pulo, no flip ou no
  cancelamento, e o que não ajuda (uma tecla que ganha menos de um terço de tick)
  sai da receita.
- **A folga de cada momento** é quanto ele (e tudo depois dele) pode vir antes
  ou depois e o carro ainda chegar caindo de rodas, no máximo um tick (8 ms)
  mais tarde. No speedflip, o cancelamento (trocar Acelerar por Ré) tem que vir
  no tick seguinte ao flip.
- **Ver** mostra a receita se executando, em loop, num mapa das teclas: uma
  linha por tecla, com as suas teclas (que acendem quando você aperta).
  **Treinar** começa na sua primeira tecla e grava o que você apertou tick a
  tick, com o carro da receita como fantasma ao lado. O speedflip treina em
  etapas que vão somando: 1 (ângulo e pulo), 1+2 (até o cancel) e 1+2+3 (tudo);
  a página aperta as teclas que ainda não são suas. Depois de cada tentativa, o
  que saiu fora da folga aparece em palavras ("aperte S 17 ms mais cedo") e no
  mapa. A velocidade (até 25%) e o áudio ajudam a pegar o ritmo: um bipe na
  hora de cada tecla sua, um tom por tecla, com dois tiques de aviso antes de
  cada pulo.
- Depois de cair, mirar na bola é com você: a receita mostra os toques de
  Esquerda/Direita que a busca usou, tracejados, e eles não contam nota. Numa
  etapa, depois de cair, a página mira por você.
- `pnpm techniques` refaz as receitas (alguns minutos) em
  `src/techniques/recipes.ts`.
- **Do jogo** analisa os seus kickoffs de verdade. No Windows, o gravador de
  teclas (`tools/teclas/rlr-teclas.bat`, dois cliques) anota cada tecla e
  botão do mouse, com o horário em fração de milissegundo, só enquanto o Rocket
  League está na frente. Jogue com ele aberto e salve o replay da partida: ele
  vê o replay chegar e junta replay e teclas num `jogo-….rlr`, o único arquivo
  que a página pede (sem ele, dá pra escolher o .replay e o .tsv juntos). Os pulos dizem qual carro é o seu
  e como os relógios se alinham. Cada kickoff é refeito na física com as suas
  teclas, e o ajuste mostra a que distância (em uu) a física ficou do replay. A
  lista dá o tempo até a bola no jogo e a distância para a receita, com o
  melhor marcado. Escolhendo um, o carro executa as suas teclas, o replay vai
  ao lado como fantasma laranja e a receita como fantasma azul, e o mapa
  compara as suas teclas com as da receita. As teclas são lidas pelos Controles
  do RLR, que têm que ser iguais às do jogo.

Tudo isso é a física do RocketSim, não o jogo: vale conferir no jogo. O
speedflip no controle usa uma diagonal mais fechada (15–30°), que o teclado não
tem; na mesma física, diagonais assim ficaram a 1–2 ticks do front flip
cancelado, e a de 45° uns 6 ticks atrás.

## A prancheta

Uma prancheta tática no mesmo campo, sem replay: "Abrir a prancheta" na página
inicial, ou "Prancheta" enquanto assiste a um replay para montar todos os
carros, a bola, o boost de cada um e os boosts do campo como estavam.

- Arraste um carro ou a bola para mover; Shift e arraste para subir ou descer.
- A peça selecionada mostra alças, como num editor 3D: as setas movem numa
  direção (G; a verde é para cima) e, num carro, os anéis giram nos eixos dele
  (R; Q e E também giram). O painel define o nome, o time e o carro, e o boost
  num mostrador como o do jogo.
- Clique num boost do campo para marcá-lo como pego.
- O nome de um carro na barra (ou 1, 2, …) mostra o campo de trás dele, com
  ball cam ou câmera normal; um carro vindo de um replay mantém as
  configurações de câmera do jogador.
- Caneta, seta e círculo desenham no próprio campo, então ficam no lugar quando
  a câmera se move. Cmd/Ctrl-Z desfaz.
- A prancheta fica guardada no navegador e no link da página: "Copiar link"
  compartilha a montagem.

## O estúdio

Para comentar uma partida que você transmitiu: "Estúdio" no player, depois
"Adicionar a gravação…" (ou solte o vídeo na página). A gravação e o replay
rodam juntos; V troca qual dos dois ocupa a tela, e o outro fica no canto.

- **Vídeos comentados.** "Tela cheia", depois "Gravar um vídeo" troca o OBS para
  o perfil "Vídeo" (nunca durante a live), que grava a tela inteira com a câmera
  do Luan num canto; os controles saem da frente a não ser que o mouse esteja
  perto da parte de baixo, então as teclas (V, espaço, I/O, L, M) comandam.
  "Voltar ao OBS da live" põe o perfil da live de volta.
- **Shorts.** "Shorts" ao lado de um dia na lista de lives encontra as melhores
  jogadas do Luan naquele dia (gols, assistências e defesas, pontuados pelos
  eventos do dock da live e pelo que ele falou na transcrição) e abre a
  primeira, em loop. A imagem fica no canto superior esquerdo da tela, 1080×1056
  pixels de tela, para o perfil "Shorts" do OBS pôr sobre a câmera dele num
  short de 1080×1920; a lista e os controles ficam ao lado. "Gravar um short"
  troca o OBS para esse perfil (nunca durante a live) e cria um capítulo com o
  nome de cada jogada gravada.
- **Uma pasta de lives.** "Abrir uma pasta de lives…" na primeira página pega a
  pasta que o script de depois da live preenche (`Lives\<data>\<hh-mm-ss> Jogo.mp4`,
  só o jogo, ou `Live.mp4` nos dias de antes disso,
  e `Replays\Partida NN - <resultado>.replay`) e lista as partidas de cada dia;
  um clique abre a partida com o replay, a gravação do dia e o estúdio, e ‹ ›
  vão para as outras partidas do dia. Edge e Chrome lembram da pasta (um clique
  por visita para liberar a leitura de novo); nos outros, ela é escolhida a cada
  visita.
- **Alinhamento.** O replay não diz com precisão suficiente quando foi gravado,
  então o estúdio lê a sessão que o dock de partidas da live publicou (no
  [repositório do site](https://github.com/muanlartins/muanlartins/tree/main/content/matches)):
  quando a gravação começou e quando cada kickoff e cada gol aconteceu. Ele
  encontra a partida pelos kickoffs e gols e alinha cada trecho entre gols
  separadamente, já que o replay perde uns dois segundos a cada replay de gol
  que o jogo mostra. Sem sessão, o alinhamento é à mão; nos dois casos os botões
  de ±0,1 s e ±1 s ajustam, e o ajuste vale para a sessão inteira.
- **Uma jogada.** I e O marcam onde ela começa e termina, L repete.
- **Marcas.** M marca um momento (também enquanto o OBS grava: vira um capítulo
  na gravação, com MP4 híbrido). "Salvar marcas" baixa as marcas para a edição.
- **OBS.** "Conectar o OBS" (a senha fica em Ferramentas → Configurações do
  servidor WebSocket, e é guardada neste navegador) começa e para a gravação
  pela página.
- Os chutes, defesas e gols do streamer no dock aparecem como marquinhas
  amarelas na linha do tempo; o som da gravação tem alto, baixo e mudo.

## O que tem num replay

Um arquivo `.replay` é a gravação do próprio jogo do que o servidor mandou: a
posição, a rotação e a velocidade de cada carro e da bola umas 30 vezes por
segundo, além de boost, pulos, flips, demolições, gols e as configurações de
câmera de cada jogador. Ele não grava o controle, então os comandos do
analógico não são conhecidos (aceleração e direção são).
[subtr-actor](https://github.com/rlrml/subtr-actor) (feito sobre o
[boxcars](https://github.com/nickbabcock/boxcars)) lê o arquivo, num web
worker, e tudo o que aparece aqui vem dele.

## Modelos

Os modelos do Octane e do Fennec (com as rodas OEM e as máscaras de pintura dos
times), da bola, a textura de nuvem do boost e o estádio **Champions Field
(Day)** (campo, arquibancadas, torcida, gols, placas e a iluminação do dia)
vêm dos arquivos do próprio jogo (`TAGame/CookedPCConsole/*.upk`). Replays de
`cs_day_p` usam esse estádio; os outros mapas continuam com o estádio desenhado.
Para refazê-los a partir da sua instalação:

```sh
pnpm extract --arena   # lê os .upk com o UE Viewer (UModel) e monta assets-src/ (carros, bola e arena)
pnpm models            # comprime assets-src/ para public/models/
```

`tools/rl/` tem o leitor dos pacotes (cabeçalho cifrado, tabela de chunks,
componentes e materiais), o ajuste da tabela de chunks para o UE Viewer e a
montagem dos GLBs; `assets-src/` fica fora do repositório, os modelos prontos
em `public/models/` ficam versionados. É preciso ter o Rocket League instalado
e o `umodel_64.exe` em `tools/_umodel/win32/` (ou passar `--umodel`).
`python3 tools/rl/extract.py --arena` exporta os seis pacotes `CS_Day_*` do
Champions Field (Day), lê os componentes colocados no mapa e monta
`assets-src/champions_field_day.glb` (`tools/rl/arena.py`); os nomes
`CHN_Stadium_*` são do Forbidden Temple, não do Champions Field.

Os sons do replay (boost e motor de cada carro, pulos, batidas e ar da bola,
boost pads, explosão e chifre de gol, demolição, torcida e a contagem dos
últimos 10 segundos) saem dos bancos Wwise do jogo com `pnpm audio`
(`tools/rl/extract_audio.py`, precisa de `vgmstream-cli` e `ffmpeg`) e ficam em
`public/audio/`; o player (`src/audio/sound.ts`) toca tudo a partir do relógio
do replay. O atalho S liga e desliga.

## Créditos

- Modelos do Octane, do Fennec, da bola, rodas, texturas de pintura, nuvem do
  boost e o estádio Champions Field (Day), e os efeitos sonoros do replay:
  arquivos do Rocket League (Psyonix/Epic Games), extraídos da instalação do
  jogo com o [UE Viewer](https://www.gildor.org/projects/umodel) (MIT) e
  convertidos por `tools/rl/` (e `vgmstream-cli` para os bancos Wwise).
- Estádio (fundos e arquibancadas): [Champions Field](https://sketchfab.com/3d-models/champions-field-rocket-league-stadium-6ea5ee0502ae432fbac3a4f8aaab61a5)
  por Prabhu Ram, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
  repintado, e com o campo trocado por um desenhado nas medidas do jogo.
- Leitura dos replays: [subtr-actor](https://github.com/rlrml/subtr-actor) e
  [boxcars](https://github.com/nickbabcock/boxcars) (MIT).
- Física do free play (`?play`): [RocketSim](https://github.com/ZealanL/RocketSim) por ZealanL (MIT), compilado
  para o navegador, com paredes da arena desenhadas por nós em vez das do jogo.
- Medidas do campo: os [useful game values](https://github.com/RLBot/wiki/blob/master/docs/v5/botmaking/useful-game-values.md) do RLBot.

Rocket League é uma marca registrada da Psyonix. Este é um projeto de fã, não
feito nem endossado pela Psyonix ou pela Epic Games.
