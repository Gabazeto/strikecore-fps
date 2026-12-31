# STRIKECORE • Intermediário de partidas

## Publicação para testes

1. Coloque os arquivos desta pasta na raiz de um repositório Git separado. Inclua render.yaml, package.json, package-lock.json e server.cjs.
2. Em https://dashboard.render.com/ escolha New → Blueprint e conecte esse repositório. Confira o plano antes de criar o serviço.
3. Quando estiver disponível, abra a URL pública com /health no fim. A resposta esperada é {"service":"strikecore-relay","protocol":1}.
4. Use a URL HTTPS sem /health para configurar o teste no projeto do jogo. A URL é a mesma para todos. Os convidados só digitam o código dentro do jogo.

## Funcionamento

O PC do anfitrião simula a partida. Este serviço encaminha eventos de jogo entre conexões WebSocket iniciadas pelos jogadores. Não requer IP público doméstico nem VPN. Mantenha uma única instância. As salas ficam em memória e terminam quando o anfitrião sai ou o serviço reinicia. Os códigos de 8 caracteres funcionam como convites. Compartilhe apenas com os participantes.

O plano gratuito pode demorar para iniciar. A latência depende da conexão de cada participante até o Render. O serviço processa dados dos jogadores, incluindo apelidos, avatares e eventos da partida. Teste em grupo fechado antes de ampliar o uso.

Referências do Render
- https://render.com/docs/infrastructure-as-code
- https://render.com/docs/free
