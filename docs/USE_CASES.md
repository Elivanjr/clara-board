# C.L.A.R.A. --- Casos de Uso Expandidos

**Versão:** 1.0
**Data:** 06/12/2026
**Status:** Consolidado

## 1. Escopo

A C.L.A.R.A. é um sistema colaborativo de estudos composto por salas,
uma lousa compartilhada e um minichat.

Este documento expande os cinco casos de uso de alto nível definidos
para o sistema:

1. Gerenciar salas;
2. Gerenciar participantes;
3. Desenhar na lousa;
4. Exportar desenho;
5. Acessar chat.

## 2. Premissas e regras gerais

As premissas abaixo orientam a leitura dos casos de uso sem substituir
as regras de negócio numeradas:

- O sistema está disponível para receber as operações descritas.
- O usuário informa dados válidos quando não houver uma exceção
    especificada.
- Cada caso de uso considera apenas o objetivo e as interações observáveis
    pelo ator, sem detalhar a implementação interna.
- As regras de negócio específicas são declaradas na seção do caso de
    uso correspondente e identificadas por `RN01` a `RN40`.
- A decisão temporária de validar inicialmente com um participante não
    altera os requisitos finais de colaboração em salas com capacidade
    definida pelo criador, limitada a dez participantes.

------------------------------------------------------------------------

# UC01 --- Gerenciar salas `<<CRUD>>`

**Ator principal:** Usuário autenticado.

**Interessados e interesses:** 
- Usuário: deseja criar uma sala,
consultar salas disponíveis, alterar os dados de uma sala que administra
ou excluí-la. 
- Participantes: desejam que a sala em que estão permaneça
identificável e acessível enquanto estiver disponível.

**Pré-condições:**
- O usuário está autenticado.

**Pós-condições de sucesso:**
- **Inserir:** uma nova sala existe, possui um código único e o usuário
  que a criou é seu administrador.
- **Consultar:** os dados da sala solicitada são apresentados ao usuário
  autorizado.
- **Atualizar:** o nome da sala é alterado.
- **Excluir:** a sala deixa de existir e sua lousa e seu histórico de
  mensagens deixam de estar disponíveis.

**Regras de negócio e requisitos anotados:**
- RN01: um usuário pode
possuir, no máximo, uma sala criada por vez.
- RN02: ao criar uma sala,
o usuário torna-se seu administrador.
- RN03: somente o administrador
pode editar ou excluir a própria sala.
- RN04: a exclusão da sala é
definitiva e torna indisponíveis seus conteúdos associados.
- RN05: o criador
define a capacidade da sala no momento da criação, entre um e dez
participantes, incluindo o administrador.
- RN06: cada sala possui um código único de
identificação.
- RN07: se o administrador sair da sala, ela será
encerrada e excluída permanentemente.

## Fluxo principal

1. \[IN\] O usuário escolhe uma operação de gerenciamento de sala:
    inserir, consultar, atualizar ou excluir.

## Fluxos alternativos

### Variante 1a --- Inserir sala

1a.1 \[IN\] O usuário fornece o nome da sala e a capacidade máxima de
participantes.
1a.2 \[OUT\] O sistema apresenta os dados informados para confirmação.
1a.3 \[IN\] O usuário confirma a criação da sala.
1a.4 \[OUT\] O sistema cria a sala com seu código único, informa que o
usuário é seu administrador e o coloca automaticamente dentro da sala.

### Variante 1b --- Consultar sala

1b.1 \[IN\] O usuário informa o código único da sala que deseja
consultar.
1b.2 \[OUT\] O sistema apresenta o nome da sala e as informações
disponíveis sobre ela.

### Variante 1c --- Atualizar sala

1c.1 \[IN\] O usuário identifica a sala que administra.
1c.2 \[OUT\] O sistema apresenta os dados atuais da sala.
1c.3 \[IN\] O usuário fornece o novo nome da sala.
1c.4 \[OUT\] O sistema apresenta os dados atualizados.

### Variante 1d --- Excluir sala

1d.1 \[IN\] O usuário identifica a sala que administra e solicita sua
exclusão.
1d.2 \[OUT\] O sistema apresenta a identificação da sala e solicita
confirmação.
1d.3 \[IN\] O usuário confirma a exclusão.
1d.4 \[OUT\] O sistema informa que a sala foi excluída permanentemente e
deixou de estar disponível.

## Exceções

**Exceção 1a.1a --- O usuário já possui uma sala criada.**

- 1a.1a.1 \[OUT\] O sistema informa que o usuário já possui uma sala
    criada.
- 1a.1a.2 O caso de uso retorna ao passo 1 ou é encerrado.

**Exceção 1b.1a --- A sala não existe ou não está disponível.**

- 1b.1a.1 \[OUT\] O sistema informa que a sala não foi encontrada ou
    não está disponível.
- 1b.1a.2 O caso de uso retorna ao passo 1 ou é encerrado.

**Exceção 1c.1a --- O usuário não administra a sala identificada.**

- 1c.1a.1 \[OUT\] O sistema informa que o usuário não possui permissão
    para alterar a sala.
- 1c.1a.2 O caso de uso é abortado.

**Exceção 1d.1a --- O usuário não administra a sala identificada.**

- 1d.1a.1 \[OUT\] O sistema informa que o usuário não possui permissão
    para excluir a sala.
- 1d.1a.2 O caso de uso é abortado.

**Exceção 1d.3a --- A exclusão não pode ser concluída.**

- 1d.3a.1 \[OUT\] O sistema informa que ocorreu um problema ao excluir
    a sala.
- 1d.3a.2 O caso de uso é abortado; a sala permanece disponível.

------------------------------------------------------------------------

# UC02 --- Gerenciar participantes

**Ator principal:** Participante da sala; o administrador possui ações
adicionais.

**Interessados e interesses:**
- Administrador: deseja visualizar os
participantes, aprovar ou recusar solicitações de entrada e remover
participantes de sua sala.
- Participantes: desejam visualizar quem está
conectado à sala.
- Usuário que deseja entrar: deseja solicitar
participação em uma sala disponível.

**Pré-condições:**
- O usuário está autenticado.
- Para consultar
participantes ou sair da sala, o usuário participa dela.
- Para aprovar
solicitações ou remover participantes, o usuário é o administrador
daquela sala.

**Pós-condições de sucesso:**
- **Entrada aprovada:** o usuário passa a participar da sala.
- **Entrada recusada:** o usuário não passa a participar da sala.
- **Consulta:** a lista de participantes conectados é apresentada.
- **Remoção:** o usuário removido perde imediatamente o acesso à sala.
- **Saída voluntária:** o usuário deixa de participar da sala.
- **Saída do administrador:** a sala é encerrada e excluída
  permanentemente.

**Regras de negócio e requisitos anotados:**
- RN08: o administrador
pode aprovar ou recusar solicitações de entrada em sua sala.
- RN09: o
administrador pode remover participantes de sua sala.
- RN10: todos os
participantes podem visualizar quem está conectado à sala naquele
momento.
- RN11: as permissões administrativas são restritas à sala
administrada pelo usuário.
- RN12: no escopo inicial, cada usuário pode
participar de, no máximo, uma sala por vez.
- RN13: uma sala comporta no
máximo dez participantes, incluindo o administrador, respeitando a
capacidade definida na criação.
- RN14: um
participante removido perde o acesso à sala imediatamente.
- RN15: o
administrador é o único administrador da sala.
- RN16: quando o
administrador sai, a sala é excluída permanentemente.

## Fluxo principal

1. \[IN\] O usuário escolhe uma operação: solicitar entrada em uma
    sala, consultar participantes, remover um participante ou sair da
    sala.

## Fluxos alternativos

### Variante 1a --- Solicitar entrada em uma sala

1a.1 \[IN\] O usuário informa o código único da sala em que deseja
entrar.
1a.2 \[OUT\] O sistema apresenta os dados da sala e a quantidade atual
de participantes.
1a.3 \[IN\] O usuário solicita entrada na sala.
1a.4 \[OUT\] O sistema informa que a solicitação foi encaminhada ao
administrador.
1a.5 \[OUT\] O sistema notifica o administrador sobre a solicitação de
entrada.

### Variante 1b --- Aprovar ou recusar solicitação de entrada

1b.1 \[OUT\] O sistema apresenta ao administrador a solicitação de
entrada recebida e a identificação do usuário solicitante.
1b.2 \[IN\] O administrador aprova ou recusa a solicitação.
1b.3 \[OUT\] O sistema informa ao solicitante o resultado da decisão.
1b.4 \[OUT\] Se aprovada, o sistema confirma a entrada do usuário e
apresenta os participantes da sala.

### Variante 1c --- Consultar participantes

1c.1 \[IN\] O participante solicita a lista de usuários conectados à
sala em que está.
1c.2 \[OUT\] O sistema apresenta os participantes conectados,
identificando quem possui o papel de administrador.

### Variante 1d --- Remover participante

1d.1 \[IN\] O administrador identifica o participante que deseja
remover.
1d.2 \[OUT\] O sistema apresenta a identificação do participante
selecionado.
1d.3 \[IN\] O administrador confirma a remoção.
1d.4 \[OUT\] O sistema informa que o participante foi removido e perdeu
o acesso à sala.

### Variante 1e --- Sair voluntariamente da sala

1e.1 \[IN\] O participante solicita sua saída da sala.
1e.2 \[OUT\] O sistema confirma a saída do participante e atualiza a
lista de usuários conectados.

### Variante 1f --- Administrador sair da sala

1f.1 \[IN\] O administrador solicita sua saída da sala.
1f.2 \[OUT\] O sistema informa que a saída do administrador encerrará a
sala e excluirá permanentemente seus dados associados.
1f.3 \[IN\] O administrador confirma a saída e o encerramento da sala.
1f.4 \[OUT\] O sistema informa que a sala foi encerrada e excluída
permanentemente.

## Exceções

**Exceção 1a.1a --- Sala inexistente ou indisponível.**

- 1a.1a.1 \[OUT\] O sistema informa que a sala não foi encontrada ou
    não está disponível.
- 1a.1a.2 O caso de uso é abortado.

**Exceção 1a.3a --- O usuário já participa de outra sala.**

- 1a.3a.1 \[OUT\] O sistema informa que o usuário já está participando
    de uma sala.
- 1a.3a.2 O caso de uso é abortado.

**Exceção 1a.3b --- A sala atingiu o limite de participantes.**

- 1a.3b.1 \[OUT\] O sistema informa que a sala está cheia.
- 1a.3b.2 O caso de uso é abortado.

**Exceção 1a.3c --- O usuário já participa da sala.**

- 1a.3c.1 \[OUT\] O sistema informa que o usuário já está na sala.
- 1a.3c.2 O caso de uso é abortado.

**Exceção 1b.2a --- O administrador recusa a solicitação.**

- 1b.2a.1 \[OUT\] O sistema informa ao solicitante que a entrada foi
    recusada.
- 1b.2a.2 O usuário não passa a participar da sala e o caso de uso é
    encerrado.

**Exceção 1b.2b --- A sala atinge o limite de participantes antes da
aprovação.**

- 1b.2b.1 \[OUT\] O sistema informa que a sala está cheia e que a
    entrada não pode ser aprovada.
- 1b.2b.2 O caso de uso é encerrado.

**Exceção 1d.1a --- O usuário não é administrador da sala.**

- 1d.1a.1 \[OUT\] O sistema informa que o usuário não possui permissão
    para remover participantes.
- 1d.1a.2 O caso de uso é abortado.

**Exceção 1d.1b --- O participante selecionado não está na sala.**

- 1d.1b.1 \[OUT\] O sistema informa que o participante não foi
    encontrado naquela sala.
- 1d.1b.2 O caso de uso retorna ao passo 1d.1.

**Exceção 1e.1a --- O usuário não participa da sala.**

- 1e.1a.1 \[OUT\] O sistema informa que o usuário não participa
    daquela sala.
- 1e.1a.2 O caso de uso é abortado.

------------------------------------------------------------------------

# UC03 --- Desenhar na lousa

**Ator principal:** Participante da sala.

**Interessados e interesses:**
- Participante: deseja desenhar e
modificar o conteúdo da lousa.
- Demais participantes: desejam
visualizar em tempo real as alterações realizadas pelos outros.
- Todos
os participantes: desejam que o conteúdo permaneça disponível quando
saírem e retornarem à sala.

**Pré-condições:**
- O usuário está autenticado e participa da sala.
- A
sala está disponível.

**Pós-condições de sucesso:**
- O conteúdo da lousa é atualizado com a
alteração realizada.
- Os demais participantes conectados à mesma sala
podem visualizar a alteração em tempo real.
- A alteração passa a
integrar o conteúdo persistente da lousa.

**Regras de negócio e requisitos anotados:**
- RN17: todos os
participantes podem utilizar livremente as ferramentas disponíveis.
- RN18: as alterações devem ser disponibilizadas em tempo real aos demais
participantes conectados à mesma sala.
- RN19: o conteúdo da lousa
permanece salvo enquanto a sala existir.
- RN20: ao retornar à sala, o
participante pode visualizar o conteúdo anteriormente produzido.
- RN21:
o conteúdo e as interações de salas diferentes devem permanecer
isolados.
- RN22: a lousa oferece operações de desfazer e refazer.
- RN23: as ferramentas permitem configurar tamanho, cor e forma, conforme
aplicável.
- RN24: textos e flashcards são elementos visuais simples da lousa.
- RN25: o conteúdo da lousa é representado por um conjunto de operações,
permitindo reconstruir o estado do desenho.

## Fluxo principal

1. \[IN\] O participante solicita acesso à lousa da sala.
2. \[OUT\] O sistema apresenta o conteúdo atual da lousa.
3. \[IN\] O participante escolhe uma ferramenta e fornece os dados
    necessários para realizar uma alteração.
4. \[OUT\] O sistema atualiza o conteúdo da lousa e apresenta a
    alteração.
5. \[OUT\] O sistema disponibiliza a atualização em tempo real aos
    demais participantes conectados à mesma sala.

## Fluxos alternativos

### Variante 3a --- Desenhar com pincel

3a.1 \[IN\] O participante fornece os pontos do traço, a cor e o tamanho
desejados.
3a.2 O fluxo retorna ao passo 4.

### Variante 3b --- Utilizar borracha

3b.1 \[IN\] O participante fornece os pontos e a área que deseja apagar,
bem como o tamanho da borracha.
3b.2 O fluxo retorna ao passo 4.

### Variante 3c --- Utilizar formas geométricas

3c.1 \[IN\] O participante seleciona a forma e fornece sua posição,
dimensões, cor e demais propriedades visuais disponíveis.
3c.2 O fluxo retorna ao passo 4.

### Variante 3d --- Utilizar preenchimento

3d.1 \[IN\] O participante indica a região e a cor que deseja aplicar.
3d.2 O fluxo retorna ao passo 4.

### Variante 3e --- Criar texto ou flashcard

3e.1 \[IN\] O participante escolhe a ferramenta de texto (modo principal)
e indica um ponto qualquer da lousa para posicionar o texto.
3e.2 \[OUT\] O sistema posiciona o texto no ponto escolhido, com o
conteúdo editável diretamente na lousa e fonte fixa.
3e.3 \[IN\] O participante edita o conteúdo e confirma ao clicar fora;
a quebra de linha é automática.
3e.4 \[IN\] O participante pode mover o texto pelo pino, aumentar ou
diminuir o tamanho da letra e apagar o texto.
3e.5 \[IN\] O participante pode dar duplo clique na ferramenta para
alternar entre o modo texto e o modo flashcard.
3e.6 \[OUT\] No modo flashcard, o sistema posiciona o cartão no ponto
escolhido, com os campos de título e conteúdo editáveis diretamente na
lousa.
3e.7 \[IN\] O participante edita o título ou o conteúdo do flashcard e
confirma com Enter ou ao clicar fora do cartão; o participante pode
mover o flashcard pela fita colorida.
3e.8 O fluxo retorna ao passo 4.

### Variante 3f --- Desfazer ou refazer alteração

3f.1 \[IN\] O participante solicita desfazer ou refazer uma alteração na
lousa.
3f.2 \[OUT\] O sistema atualiza a lousa de acordo com a operação
solicitada.
3f.3 \[OUT\] O sistema disponibiliza a atualização em tempo real aos
demais participantes conectados à sala.

### Variante 3g --- Retornar à sala

3g.1 \[IN\] O participante solicita novamente o acesso à lousa.
3g.2 \[OUT\] O sistema apresenta o conteúdo persistente e atualizado da
lousa.

## Exceções

**Exceção 1a --- O usuário não participa mais da sala.**

- 1a.1 \[OUT\] O sistema informa que o usuário não possui acesso à
    lousa daquela sala.
- 1a.2 O caso de uso é abortado.

**Exceção 3a --- Os dados da alteração são inválidos.**

- 3a.1 \[OUT\] O sistema informa que não foi possível aplicar a
    alteração.
- 3a.2 \[IN\] O participante fornece dados corrigidos.
- 3a.3 Retorna ao passo 3.

**Exceção 4a --- Não foi possível registrar a alteração na lousa.**

- 4a.1 \[OUT\] O sistema informa que a alteração não foi concluída.
- 4a.2 O caso de uso é abortado sem confirmar a alteração.

**Exceção 5a --- A atualização não pôde ser recebida por outro
participante conectado.**

- 5a.1 O sistema mantém a alteração registrada, caso ela já tenha sido
    persistida.
- 5a.2 A alteração permanece disponível no conteúdo atualizado da
    lousa e poderá ser visualizada quando o participante recuperar o
    acesso.

------------------------------------------------------------------------

# UC04 --- Exportar desenho

**Ator principal:** Participante da sala.

**Interessados e interesses:**
- Participante: deseja obter uma cópia do
conteúdo produzido na lousa.
- Demais participantes: desejam que o
conteúdo compartilhado possa ser exportado por qualquer membro
autorizado.

**Pré-condições:**
- O usuário está autenticado e participa da sala.
- A
sala está disponível.
- A lousa possui conteúdo acessível.

**Pós-condições de sucesso:**
- O sistema disponibiliza uma
representação exportada de toda a área da lousa.
- A exportação inclui
os desenhos, os textos e os flashcards.
- A exportação não altera o conteúdo
compartilhado da lousa.

**Regras de negócio e requisitos anotados:**
- RN26: qualquer
participante pode exportar o desenho.
- RN27: PNG é o formato de
exportação do escopo inicial.
- RN28: a exportação contempla toda a área
da lousa.
- RN29: os textos e os flashcards são incluídos na imagem exportada.
- RN30: a imagem exportada não inclui identificação da sala.

## Fluxo principal

1. \[IN\] O participante solicita a exportação do desenho da lousa.
2. \[OUT\] O sistema apresenta o formato de exportação disponível.
3. \[IN\] O participante seleciona o formato PNG.
4. \[OUT\] O sistema gera e disponibiliza o arquivo correspondente a
    toda a área atual da lousa, incluindo os textos e os flashcards.

## Fluxos alternativos

### Variante 4a --- Cancelar exportação

4a.1 \[IN\] O participante cancela a solicitação de exportação.
4a.2 O caso de uso é encerrado sem gerar o arquivo.

## Exceções

**Exceção 1a --- O usuário não participa mais da sala.**

- 1a.1 \[OUT\] O sistema informa que o usuário não possui permissão
    para exportar a lousa.
- 1a.2 O caso de uso é abortado.

**Exceção 1b --- A lousa não possui conteúdo exportável.**

- 1b.1 \[OUT\] O sistema informa que não há conteúdo disponível para
    exportação.
- 1b.2 O caso de uso é abortado.

**Exceção 4a --- Não foi possível gerar ou disponibilizar o arquivo.**

- 4a.1 \[OUT\] O sistema informa que a exportação não foi concluída.
- 4a.2 O caso de uso é abortado.

------------------------------------------------------------------------

# UC05 --- Acessar chat

**Ator principal:** Participante da sala.

**Interessados e interesses:**
- Participante: deseja enviar mensagens
aos demais participantes da sala.
- Demais participantes: desejam
receber e consultar as mensagens enviadas.
- Todos os participantes:
desejam que o histórico permaneça disponível enquanto a sala existir.

**Pré-condições:**
- O usuário está autenticado e participa da sala.
- A
sala está disponível.

**Pós-condições de sucesso:**
- A mensagem enviada passa a integrar o
histórico do chat da sala.
- A mensagem é disponibilizada aos
participantes conectados à mesma sala.
- O histórico permanece
disponível enquanto a sala existir.

**Regras de negócio e requisitos anotados:**
- RN31: qualquer
participante pode enviar mensagens no chat.
- RN32: as mensagens são
disponibilizadas aos participantes conectados à mesma sala.
- RN33: as
mensagens permanecem armazenadas enquanto a sala existir.
- RN34:
mensagens de uma sala não podem ser acessadas por participantes de outra
sala.
- RN35: cada mensagem pode conter até 255 caracteres.
- RN36: o
chat não permite o envio de emojis.
- RN37: mensagens não podem ser
editadas ou excluídas pelos participantes.
- RN38: o histórico é
apresentado em rolagem contínua, permitindo consultar mensagens
anteriores.
- RN39: não há indicação específica de mensagens não
recebidas ou de participantes desconectados.
- RN40: para os
participantes conectados, a mensagem é considerada entregue quando
disponibilizada a eles.

## Fluxo principal

1. \[IN\] O participante solicita acesso ao chat da sala.
2. \[OUT\] O sistema apresenta o histórico de mensagens da sala.
3. \[IN\] O participante fornece o conteúdo de uma mensagem e solicita
    seu envio.
4. \[OUT\] O sistema apresenta a mensagem enviada, incluindo seu autor
    e data/hora.
5. \[OUT\] O sistema disponibiliza a mensagem aos participantes
    conectados à mesma sala.

## Fluxos alternativos

### Variante 5a --- Consultar mensagens anteriores

5a.1 \[IN\] O participante solicita a consulta de mensagens anteriores
do histórico.
5a.2 \[OUT\] O sistema apresenta as mensagens anteriores disponíveis,
incluindo autor, conteúdo e data/hora.

### Variante 5b --- Enviar outra mensagem

5b.1 \[IN\] O participante fornece o conteúdo de outra mensagem.
5b.2 O fluxo retorna ao passo 4.

## Exceções

**Exceção 1a --- O usuário não participa mais da sala.**

- 1a.1 \[OUT\] O sistema informa que o usuário não possui acesso ao
    chat daquela sala.
- 1a.2 O caso de uso é abortado.

**Exceção 3a --- A mensagem está vazia ou excede o limite de 255
caracteres.**

- 3a.1 \[OUT\] O sistema informa que a mensagem não pode ser enviada.
- 3a.2 \[IN\] O participante fornece um conteúdo válido.
- 3a.3 Retorna ao passo 3.

**Exceção 3b --- O envio não pode ser concluído.**

- 3b.1 \[OUT\] O sistema informa que a mensagem não foi enviada.
- 3b.2 O caso de uso é abortado; a mensagem não deve ser apresentada
    como enviada.

**Exceção 5a --- O histórico não pode ser consultado.**

- 5a.1 \[OUT\] O sistema informa que não foi possível recuperar o
    histórico.
- 5a.2 O caso de uso é abortado ou o participante pode tentar
    novamente.

------------------------------------------------------------------------

## 3. Regras de negócio consolidadas

| Código | Regra |
|---|---|
| RN01 | Um usuário pode possuir, no máximo, uma sala criada por vez. |
| RN02 | O usuário que cria uma sala torna-se seu administrador. |
| RN03 | Somente o administrador pode editar ou excluir sua sala. |
| RN04 | A exclusão da sala é definitiva e torna indisponíveis seus conteúdos associados. |
| RN05 | O criador define a capacidade da sala na criação, entre um e dez participantes, incluindo o administrador. |
| RN06 | Cada sala possui um código único de identificação. |
| RN07 | Se o administrador sair da sala, ela será encerrada e excluída permanentemente. |
| RN08 | O administrador pode aprovar ou recusar solicitações de entrada em sua sala. |
| RN09 | O administrador pode remover participantes de sua sala. |
| RN10 | Todos os participantes podem visualizar quem está conectado à sala naquele momento. |
| RN11 | As permissões administrativas são restritas à sala administrada pelo usuário. |
| RN12 | No escopo inicial, cada usuário pode participar de, no máximo, uma sala por vez. |
| RN13 | Uma sala comporta no máximo dez participantes, incluindo o administrador, respeitando a capacidade definida na criação. |
| RN14 | Um participante removido perde o acesso à sala imediatamente. |
| RN15 | Cada sala possui apenas um administrador. |
| RN16 | Quando o administrador sai, a sala é excluída permanentemente. |
| RN17 | Todos os participantes podem utilizar as ferramentas disponíveis na lousa. |
| RN18 | As alterações devem ser disponibilizadas em tempo real aos participantes conectados à mesma sala. |
| RN19 | O conteúdo da lousa permanece salvo enquanto a sala existir. |
| RN20 | Ao retornar à sala, o participante pode visualizar o conteúdo anteriormente produzido. |
| RN21 | O conteúdo e as interações de salas diferentes devem permanecer isolados. |
| RN22 | A lousa oferece operações de desfazer e refazer. |
| RN23 | As ferramentas permitem configurar tamanho, cor e forma, conforme aplicável. |
| RN24 | Textos e flashcards são elementos visuais simples da lousa. |
| RN25 | O conteúdo da lousa é representado por um conjunto de operações, permitindo reconstruir o estado do desenho. |
| RN26 | Qualquer participante pode exportar o desenho. |
| RN27 | PNG é o formato de exportação do escopo inicial. |
| RN28 | A exportação contempla toda a área da lousa. |
| RN29 | Os textos e os flashcards são incluídos na imagem exportada. |
| RN30 | A imagem exportada não inclui identificação da sala. |
| RN31 | Qualquer participante pode enviar mensagens no chat. |
| RN32 | As mensagens são disponibilizadas aos participantes conectados à mesma sala. |
| RN33 | As mensagens permanecem armazenadas enquanto a sala existir. |
| RN34 | Mensagens de uma sala não podem ser acessadas por participantes de outra sala. |
| RN35 | Cada mensagem pode conter até 255 caracteres. |
| RN36 | O chat não permite o envio de emojis. |
| RN37 | Mensagens não podem ser editadas ou excluídas pelos participantes. |
| RN38 | O histórico é apresentado em rolagem contínua. |
| RN39 | Não há indicação específica de mensagens não recebidas ou de participantes desconectados. |
| RN40 | Para os participantes conectados, a mensagem é considerada entregue quando disponibilizada a eles. |
-----------------------------------------------------------------------

## 4. Requisitos suplementares

### 4.1. Usabilidade e compatibilidade

- **RS01:** o sistema deve funcionar em navegadores web.
- **RS10:** o sistema deve permitir que cada usuário autenticado personalize
  sua própria aparência da interface (tema/variáveis visuais) por meio de
  uma seção ou tela dedicada, com persistência individual no servidor e
  sem afetar a visualização dos demais usuários.

### 4.2. Segurança

- **RS02:** o sistema deve possuir um mecanismo de autenticação de
  usuários.
- **RS03:** o sistema deve controlar as permissões de acesso às
  funcionalidades de acordo com o papel do usuário na sala.

### 4.3. Concorrência e capacidade

- **RS04:** o sistema deve suportar múltiplas salas simultaneamente.
- **RS05:** o sistema deve permitir que múltiplos participantes utilizem
  o sistema de maneira concorrente.
- **RS06:** o sistema deve manter a separação dos dados e das interações
  entre salas distintas.

### 4.4. Implantação e infraestrutura

- **RS07:** o sistema deve permitir execução em ambiente conteinerizado
  utilizando Docker.
- **RS08:** o sistema deve permitir implantação em ambiente de nuvem
  AWS.
- **RS09:** a infraestrutura deve contemplar balanceamento de carga entre
  instâncias da aplicação.

------------------------------------------------------------------------

