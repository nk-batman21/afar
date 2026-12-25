# O app no celular

<sub>[English](../phone-app.md) · [Tiếng Việt](../vi/phone-app.md) · [简体中文](../zh-CN/phone-app.md) · [日本語](../ja/phone-app.md) · [한국어](../ko/phone-app.md) · [Español](../es/phone-app.md) · **Português (Brasil)** · [Deutsch](../de/phone-app.md) · [Français](../fr/phone-app.md)</sub>

O app do Afar funciona no navegador do celular, do tablet e do computador. Basta escanear o código QR de pareamento para abrir o app, sem precisar baixá-lo de uma loja. Se quiser, adicione-o à Tela de Início. As imagens deste guia foram feitas no modo de demonstração do app, com dados fictícios.

## Tela inicial: todas as sessões do computador

<img src="../media/screens/phone-home.webp" width="300" alt="Tela inicial de DEV-LAPTOP com botões para escolher o computador e o filtro Todos os projetos. Precisa de você mostra duas sessões aguardando resposta. Recentes indica onde cada sessão roda. Abaixo de Projetos, há um campo para iniciar uma sessão em site.">

- **Precisa de você**, no topo da tela, lista as sessões que aguardam uma aprovação ou resposta.
- **Recentes** mostra as sessões ativas e recentes, a conta usada e onde cada sessão roda (Terminal, Desktop ou VS Code).
- Se você pareou vários computadores, toque no nome de um deles no topo para alternar. Em **Todos os projetos**, escolha os projetos que quer ver na lista.
- Para atualizar, puxe a lista para baixo a partir do topo. Solte quando o círculo em volta do nome do computador se fechar. Se soltar antes, a lista volta à posição inicial sem atualizar.
- Mantenha uma sessão pressionada para fixá-la, renomeá-la, arquivá-la ou excluí-la. Uma sessão fixada só aparece assim no dispositivo em que você a fixou. Não dá para excluir uma sessão em andamento nem uma conversa que um processo do Claude Code ainda esteja executando no computador. Encerre-a lá primeiro. Uma sessão excluída deixa de aparecer na lista e na busca, mesmo depois de recarregar o app.
- Você só pode arquivar sessões do Claude Desktop. Ao arquivar ou excluir uma, confirme o pedido do Claude Desktop no computador. O celular aguarda essa resposta. Na tela inicial, toque em **Arquivadas** para ver as sessões arquivadas e em **Restaurar** para recuperar uma delas. Se você tentar excluir a sessão em que o próprio Afar roda, o Desktop vai arquivá-la, pois ele não exclui a sessão que fez o pedido.

<img src="../media/screens/phone-home-dark.webp" width="300" alt="A mesma tela inicial com o tema escuro.">

O app acompanha o tema claro ou escuro do celular.

## Acompanhe uma sessão ao vivo

<img src="../media/screens/phone-thread.webp" width="300" alt="A sessão de checkout mostra uma alteração no código, uma migração executada e a resposta do Claude chegando em tempo real. Duas de quatro tarefas foram concluídas. Na caixa de mensagem aparecem Opus 5.5, Alto e Manual.">

As respostas aparecem à medida que o Claude escreve. Cada etapa mostra o que a ferramenta fez. Toque nela para ver os detalhes. As edições mostram o diff do arquivo, a lista de tarefas indica o progresso e você pode expandir o raciocínio do Claude. Blocos de código e tabelas aparecem como no computador.

- **Mensagens antigas.** Role para cima para carregar até 100 por vez, tanto em sessões ao vivo quanto em conversas encerradas. O app mantém sua posição de leitura.
- **Recarregar a conversa.** Quando chegar ao fim da conversa e a rolagem parar, faça um gesto longo para cima, ultrapassando a mensagem mais recente. Um gesto curto perto da caixa de mensagem não recarrega a conversa.
- **Ouvir uma resposta.** Toque no alto-falante abaixo da resposta para ouvi-la no idioma dela e toque de novo para parar. A leitura pula os blocos de código e usa apenas vozes salvas no celular, então o texto não vai para nenhum outro lugar.
- **Erros e recusas.** Quando um turno termina com um erro de API, aparece a linha vermelha do Claude Code com o tipo de erro, o status HTTP e os detalhes disponíveis. Quando o erro pode ser temporário, o app avisa. Se o Claude Code recusar um pedido, a sessão mostra a categoria e o motivo. A notificação traz o mesmo texto. Essas indicações só aparecem enquanto você acompanha a sessão ao vivo. Se você abrir a conversa mais tarde, elas não estarão lá.
- **Fechar painéis.** Como no iOS, deslize para baixo a partir da alça, do título ou de uma área sem rolagem.

## Aprovações

<img src="../media/screens/phone-approve.webp" width="300" alt="O celular pede permissão para executar npm run migrate:dev em ~/code/shop-api. Toque para permitir só esta execução, segure a segunda opção para permitir comandos migrate:dev futuros neste projeto ou recuse o pedido.">

Quando o Claude pede para usar uma ferramenta, o celular mostra as opções do próprio Claude Code, com o mesmo texto e na mesma ordem:

- Toque em **Yes** para permitir apenas essa chamada.
- **Yes, and don't ask again for ...** aparece quando o Claude Code sugere uma regra para o pedido. A opção aplica exatamente a regra sugerida. Se ela for gravada nas configurações do projeto ou de todos os projetos, mantenha a opção pressionada por um instante para confirmar. Isso evita criar uma regra permanente por acidente. Para uma regra que só vale na sessão atual, basta um toque.
- **No, and tell Claude what to do differently** abre um campo para explicar o que o Claude deve fazer diferente. Para apenas recusar, envie sem preencher o campo.

Quando uma ferramenta não tem uma visualização própria, como pode acontecer com uma ferramenta MCP, seus dados de entrada aparecem abaixo do nome. Se um arquivo foi sobrescrito e a versão anterior é grande demais para comparar ou não pode ser lida, o app indica isso, sem marcar o arquivo como novo. Para responder a um plano pelo celular, escolha **Yes, manually approve edits** ou **Tell Claude what to change**. Para escolher outra opção, responda ao Claude Code no computador.

A pergunta aparece também no computador. Vale a primeira resposta, seja pelo celular ou pelo computador. Se o celular perder a conexão, nada é aprovado. A pergunta continua aberta no Claude Code.

## Perguntas do Claude

<img src="../media/screens/phone-question.webp" width="300" alt="O Modo cuidadoso pergunta se o Claude pode abrir pay.example.net no perfil Pessoal. A opção de permitir durante esta sessão está selecionada. As outras opções são permitir sempre em example.net, recusar por enquanto ou escolher Outro. Enviar resposta confirma a escolha.">

Quando o Claude fizer uma pergunta, escolha uma das opções ou toque em **Outro** para escrever sua resposta. Depois, toque em **Enviar resposta**.

## Prompts, fotos e arquivos

<img src="../media/screens/phone-composer.webp" width="300" alt="O menu do botão de mais acima da caixa de mensagem mostra Adicionar foto, Adicionar arquivo (salvo em uploads/ na pasta do projeto) e Comandos /.">
<img src="../media/screens/phone-slash.webp" width="300" alt="Ao digitar /rev, a lista mostra /review e o comando do projeto /deploy-preview.">

- Digite e envie uma mensagem. Ela também aparece na sessão do computador.
- Toque em **+** para adicionar fotos da câmera ou da biblioteca e arquivos de até 25 MB cada. Os arquivos ficam em `uploads/` na pasta do projeto, organizados por dia.
- Digite `/` para ver os comandos disponíveis no celular. A lista inclui os comandos nativos compatíveis e os comandos e skills que você ou seu projeto definiram. Comandos como `/usage` (e `/cost`, `/stats`), `/skill-doctor` e `/release-notes` abrem um painel que aguarda uma tecla no terminal. Como o celular não conseguiria fechá-lo, eles ficam fora da lista. Consulte os dados de uso nas opções da sessão. Digitar apenas `/plan` ativa o modo **Planejar**, assim como o menu de modos.
- Para escrever uma mensagem longa, toque na alça da borda superior da caixa de mensagem ou arraste-a para cima. Para reduzir a caixa, arraste para baixo, toque de novo ou envie a mensagem.
- Se você enviar uma mensagem enquanto o Claude trabalha, ela entra na fila como se você a tivesse digitado no terminal. A partir do Claude Code 2.1.335, ele recebe a mensagem na hora e a lê após a etapa atual. Em versões anteriores, o computador guarda a mensagem até o turno terminar. **Enviar agora** interrompe a etapa atual para enviar a mensagem em seguida.
- **Editar** e **Remover** aparecem apenas enquanto o computador ainda guarda a mensagem. O Claude Code não pode devolver uma mensagem que já recebeu. Ao tocar em **Remover**, você vê **Removendo** até o computador confirmar. Se for tarde demais, aparece **O Claude Code já recebeu** no balão.
- O botão **Parar o turno atual** encerra a execução, como a tecla Esc no terminal. Também encerra um comando de shell que, ao interromper o turno, ficaria rodando em segundo plano. Os comandos que o Claude já iniciou em segundo plano continuam rodando. Para pará-los, abra o painel [Agentes](#agentes).

## Modelo, esforço e modo de permissão

<img src="../media/screens/phone-session-sheet.webp" width="300" alt="A sessão Release notes 0.4 usa Opus 5.5, modo Manual e esforço Alto. Modo rápido aparece como Desconhecido. O contexto está em 42%, o limite de 5 horas em 83% e o semanal em 31%, com os horários de renovação abaixo das barras.">
<img src="../media/screens/phone-model.webp" width="300" alt="O menu de modelos mostra Padrão (recomendado) Opus 5.5, Opus 5.5 selecionado, Fable 5.2, Sonnet 5.5 e Haiku 5.5. Em Mais modelos aparecem Opus 5.5 1M e Opus ao planejar.">

Toque no botão acima da caixa de mensagem (por exemplo, `Opus 5.5 · Alto · Manual`) para abrir as opções da sessão:

- **Modelo.** A lista segue o comando `/model` do Claude Code: **Padrão (recomendado)**, os modelos atuais por versão e **Mais modelos**.
- **Esforço** e **Modo rápido** aparecem nos modelos compatíveis. Ao trocar de modelo, o campo de esforço fica sem nível até a próxima etapa informar o nível que o Claude Code está usando.
- **Modo de permissão.** O celular oferece os mesmos modos disponíveis no computador para aquela sessão. No Claude Desktop com Claude Code 2.1.335 ou mais recente, você pode escolher qualquer modo oferecido pelo Desktop. Para mudar para um modo que pede menos confirmações, confirme primeiro no celular com o bloqueio de tela ou mantendo a opção pressionada. Depois, aprove no computador para aplicar a mudança. No terminal, o celular só pode ativar **Planejar**. O Claude Code não permite que plugins ativem outros modos em uma sessão de terminal já aberta.
- **Modo rápido** mostra **Desconhecido** quando o computador não consegue ler a configuração.
- O app mostra o uso do contexto e cada limite do plano informado pelo computador, com os nomes da página de uso do Claude (**5 horas**, **Esta semana**, **Limite de gastos**). Cada limite tem sua barra e indica quando se renova: o horário, se for hoje, ou o dia da semana. Uma conta com limite apenas semanal mostra somente a semana. Se a sessão parar por atingir um limite, ela indica qual foi e quando ele se renova.
- O painel também traz **Manter a tela ligada**, **Comandos /**, **Continuar em outra conta** ([Contas](accounts.md)) e **Ocultar nos dispositivos**.

## Novas sessões

<img src="../media/screens/phone-new-session.webp" width="300" alt="Em Onde começar em DEV-LAPTOP, aparecem a opção Escolher uma pasta em DEV-LAPTOP, Nova pasta e a lista Projetos com os caminhos de site, dev, shop-api, tools, garden e sketchbook.">

Toque no campo na parte inferior da tela inicial para abrir **Nova sessão**, onde você vê a pasta, o modelo e o modo de permissão. Toque no nome da pasta para escolher outro projeto, navegar nas pastas do computador ou criar uma pasta. Quando o Claude Desktop e o terminal estão disponíveis, você escolhe onde abrir a sessão. Se o Claude Code ainda não reconhece a pasta como confiável, ele pede sua confirmação primeiro. Você também pode retomar uma conversa encerrada no computador.

- **Fotos e arquivos** adicionados com **+** seguem com a primeira mensagem e ficam na pasta da nova sessão, como nos demais envios.
- **Pastas onde o Afar está desligado.** Ao abrir uma sessão de terminal em uma pasta onde o Afar não está ativado, a opção `--settings` do Claude Code ativa o Afar apenas para aquela sessão. O Afar não grava um arquivo de configurações. O Claude Desktop não oferece essa opção por sessão e, por isso, o app recusa a abertura e explica o motivo. O mesmo vale para uma pasta cujas próprias configurações desativam o Afar.
- **Modo de permissão.** O menu segue os nomes e a ordem do Claude Desktop. Mostra **Automático (Recomendado)** quando o computador o recomenda e **Manual** para o modo padrão do Claude Code. Se o computador não puder iniciar uma sessão naquele modo pelo celular, a opção aparece desativada, com o motivo. No terminal, **Automático** e **Ignorar permissões** ficam disponíveis depois que você os aceita no Claude Code no computador. O Claude Desktop só permite iniciar uma sessão com permissões até o nível da sessão em que o Afar roda. **Não perguntar** nunca fica disponível para iniciar uma sessão no Desktop.

## Agentes

<img src="../media/screens/phone-agents.webp" width="300" alt="Acima da sessão, a barra indica 3 agentes trabalhando. O painel Agentes lista as tarefas de executar os testes de checkout, localizar o código de arredondamento e consultar a documentação da API. A última está Em segundo plano. Cada linha mostra o tipo e o tempo de execução.">

Quando o Claude usa subagentes, uma barra no topo da sessão mostra quantos estão trabalhando. Toque nela para ver cada agente, inclusive os que estão em segundo plano, e abrir suas etapas.

O mesmo painel lista comandos e monitores que rodam em segundo plano. Abra um deles para ver o trecho mais recente da saída e os botões **Atualizar** e **Parar**. O pedido de parada segue as permissões do Claude Code. Se uma regra bloquear a ação ou não houver saída para mostrar, aparece um aviso no celular. Na tela inicial, quando uma sessão está ociosa, mas ainda tem agentes ou comandos ativos em segundo plano, uma segunda linha abaixo do título informa isso.

## Arquivos

<img src="../media/screens/phone-files.webp" width="300" alt="No painel Arquivos, Alterados pelo Claude lista README.md e src/cart.ts. Em Todos os arquivos aparecem as pastas docs e src, o campo Buscar pelo nome e a indicação de que os arquivos enviados ficam em uploads/, por dia.">

O botão de pasta no topo da sessão abre **Arquivos**. Primeiro aparecem os arquivos que o Claude alterou. Depois, você pode navegar pelo projeto inteiro e buscar arquivos pelo nome.

## Chrome na sessão

<img src="../media/screens/phone-chrome.webp" width="300" alt="O Claude informa que está usando o perfil Trabalho do Chrome. As etapas expandidas mostram a abertura da página de preços, as capturas de tela dos planos mensal e anual e o clique na opção anual.">

Com o [Chrome conectado](chrome.md), você acompanha cada ação no navegador e suas capturas de tela na sessão.

## No navegador do computador

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../media/screens/desktop-dark.webp">
  <img src="../media/screens/desktop-light.webp" width="100%" alt="No computador, a barra lateral traz Nova sessão, Buscar sessões (Ctrl K) e as sessões por projeto. Ao centro, um comando aguarda aprovação na sessão aberta, com a dica Tecle um número para escolher e depois Enter. À direita, o painel Ambiente mostra Este computador, Contexto e limites, Lista de tarefas, Resultados e Sessão.">
</picture>

Em telas largas, o app mostra:

- Uma **barra lateral** com as sessões agrupadas por projeto, **Nova sessão** e **Buscar sessões** (Ctrl K).
- A sessão no centro. Para responder a um pedido de aprovação, pressione o número da opção e depois Enter.
- Um painel à direita com **Ambiente** (computador, contexto e limites, lista de tarefas, resultados e ações da sessão) e **Arquivos**.
- Ações para cada sessão: passe o ponteiro sobre ela e clique em **…** para fixar, renomear, arquivar ou excluir. Para atualizar a lista, clique no botão no topo ou pressione Alt+R (⌥+R no Mac).
- Os limites do plano no menu da conta, com a barra e o dia de renovação de cada um, como nas opções da sessão.

Para parear um navegador, digite `/afar pair link` ou abra o link abaixo do código QR no painel `/afar`.

## Notificações

O Afar avisa quando o Claude precisa de uma decisão sua ou quando termina de trabalhar. Enquanto você usa o computador, os avisos ficam suspensos. O app precisa de HTTPS para receber notificações, por isso elas não funcionam com um relay em HTTP simples. No iPhone, as notificações exigem o app da Tela de Início e o iOS 16.4 ou mais recente. A tela de bloqueio mostra texto genérico, a menos que você ative os detalhes nas configurações do app.

## Bloqueio do app

Ative o bloqueio do app logo após o pareamento ou depois, em **Configurações**. Ao abrir o Afar depois de 5 minutos sem uso, ele pede o Face ID, a impressão digital ou o código de acesso do dispositivo.

## Idioma

O app acompanha o idioma do celular. Se preferir, escolha um destes idiomas em **Configurações**: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch e Français.

## Vários computadores e dispositivos

Você pode parear um celular com vários computadores e alternar entre eles na tela inicial. Para adicionar outro, toque em **Parear outro computador** nas configurações do app e escaneie o QR code de `/afar` nesse computador. Ele entra no app que você já usa, mesmo que tenha relay e endereço próprios. Também pode parear vários celulares e navegadores com um único computador. No computador, a lista de dispositivos mostra quando cada um foi visto pela última vez. Você pode remover um dispositivo por qualquer uma das pontas. O Afar remove automaticamente dispositivos que passam 30 dias sem uso.

## Não está mais pareado

Se o computador removeu este dispositivo ou o pareamento foi redefinido, o app mostra **Não está mais pareado**. Toque em **Parear de novo** e escaneie um novo código gerado com `/afar` no computador.
