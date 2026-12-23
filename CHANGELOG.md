# Histórico de mudanças

## GameHub v1.6.3

- **Capas pelo SteamGridDB.** Corrigida a validação de domínios de capas (`artworkURL`) para permitir o download de imagens hospedadas na CDN do SteamGridDB (`cdn2.steamgriddb.com` e `cdn.steamgriddb.com`), tanto na busca automática quanto em URLs coladas manualmente.
- **Fallback para jogos vinculados à Steam.** Quando um jogo com `steamAppId` não possui capa na CDN da Steam e há uma chave do SteamGridDB configurada, o GameHub agora consulta o SteamGridDB por ID da Steam (`grids/steam/{id}`) antes de buscar por nome.

## GameHub v1.6.2

- **Novo Epic Games Launcher.** Suporte nativo ao novo launcher da Epic (`com.epicgames.eglv2`), detectando automaticamente jogos instalados via `installations.jsonl` e a biblioteca da conta logada sem depender do Legendary.
- **Tempo de jogo e capas da Epic.** A sincronização com o novo Epic Games Launcher agora importa capas oficiais, tempo de jogo e data da última partida, integrando-se à ordenação da Biblioteca e às regras da Roleta.
- **Filtros mais limpos.** DLCs, versões da Unreal Engine e títulos exclusivos de plataformas móveis (como Android) são ignorados automaticamente na importação da Epic.
- **Compatibilidade mantida.** O suporte aos manifestos do launcher antigo da Epic (`.item`) e ao Legendary continua funcionando como alternativa, com verificação de status do Legendary mais rápida (`--offline` com fallback).

## GameHub v1.6.0

- **Roleta de jogos.** Sorteie o próximo jogo entre os que ainda não jogou. Filtre por loja, instalação, gênero ou tag, salve presets e consulte os últimos 20 sorteios. Você também pode incluir ou excluir jogos manualmente e evitar repetições na sessão.
- **Guia da Roleta.** Abra **Como usar** para aprender a sortear e trazer jogos da Steam ou da Epic. A roda, os filtros e o histórico se ajustam à largura da janela. Quando nenhum jogo pode ser sorteado, a Roleta explica o motivo e oferece a próxima ação.
- **Biblioteca Steam.** Sincronize jogos instalados e não instalados usando seu SteamID64 ou link de perfil. Veja as horas jogadas e abra ou instale jogos pelo cartão.
- **Epic e GOG.** Os jogos instalados continuam sendo detectados localmente. Com o Legendary autenticado, a Biblioteca também inclui os jogos da sua conta Epic.
- **Gêneros e tags.** Os gêneros da Steam carregam em segundo plano. Crie e gerencie suas próprias tags, combine filtros na Biblioteca e na Roleta e ative as tags da comunidade do SteamSpy se desejar.
- **Bibliotecas grandes.** Os cartões carregam em lotes e podem ser ordenados por tempo de jogo. Sincronizar novamente preserva suas edições e mantém na lista os jogos desinstalados.

## GameHub v1.5.0

### Avaliações

- A nova aba **Avaliações** reúne os jogos que você já jogou. Escolha um jogo da Biblioteca, busque na Steam ou cadastre o nome manualmente.
- Registre o status **Jogando**, **Terminou** ou **Dropou**, as datas e uma resenha de até 5.000 caracteres. Dê uma nota de 1 a 5 estrelas ou deixe a nota para depois enquanto estiver jogando.
- Veja a nota média e a contagem por status. Busque por nome, filtre pelo andamento e ordene por nota, título ou última atualização.
- Exporte e importe suas avaliações em JSON. Ao mesclar, o GameHub mantém a versão mais recente e faz backup quando uma resenha importada substitui a local. A opção **Substituir tudo** também cria um backup.

### Preços da Wishlist

- O GameHub verifica os preços ao abrir e a cada seis horas enquanto estiver em uso. A consulta roda em segundo plano para jogos vinculados à Steam cujo preço precisa de atualização.
- Os cartões mostram o desconto, a data da consulta e um selo quando o preço atual é o menor já registrado pelo GameHub. Offline, você pode consultar os últimos valores salvos.
- Quedas de preço e novas promoções geram uma notificação agrupada que abre a Wishlist, no máximo uma vez a cada seis horas. Em **Configurações**, você pode desligar a atualização automática e as notificações separadamente.

## GameHub v1.4.0

- Tela inicial com atalhos e contagem de jogos na Biblioteca e na Wishlist.
- Wishlist com busca, ordenação, capas, observações e links de lojas.
- Detalhes e preços da Steam em reais, com cache para consultas offline e atualização em lote cancelável.
- Exportação em JSON e importação por mesclagem ou substituição com backup automático.


## GameHub v1.3.0

Nesta versão, reorganizei a biblioteca do GameHub, ampliei a importação de jogos e adicionei um guia para quem está usando o aplicativo pela primeira vez.

### Novidades

- Nova interface com tema escuro, menu lateral, busca fixa ao rolar e ajuste de uma a cinco colunas.
- Modo edição com indicador visual no menu e nos cartões. Agora dá para alterar o nome, a capa e o caminho do executável.
- Importação de pastas cadastradas, com o nome da pasta exibido abaixo do título do jogo.
- Busca de capas pela Steam, integração opcional com SteamGridDB, cache local e imagem padrão para jogos sem capa.
- Logo própria no cabeçalho e ícone do Windows configurado para a janela e o executável.
- Guia **Como usar** exibido automaticamente na primeira abertura. Depois, ele pode ser consultado no menu.

### Melhorias e correções

- **Importar das lojas** também verifica as pastas cadastradas, ignora redistribuíveis como `Redist`, Visual C++, DirectX e .NET e remove da biblioteca os registros de loja com executável ausente.
- A importação da Steam verifica bibliotecas adicionais. A importação evita duplicatas pelo caminho do executável.
- A busca aceita nomes com ou sem acentos. A ordenação alfabética preserva o histórico de últimos jogados.
- Se um executável estiver ausente ao tentar jogar, o GameHub oferece opções para relocalizar o arquivo ou remover o cartão.
- Os botões **Adicionar jogo** e **Menu** voltaram a responder. O armazenamento da biblioteca passou a recuperar arquivos vazios ou inválidos com backup.
