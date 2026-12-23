<p align="center">
  <img src="assets/gamehub-icon.png" width="96" height="96" alt="Logo do GameHub">
</p>

# GameHub

O GameHub é um launcher de jogos para Windows feito com Electron. Ele reúne os jogos instalados no PC e os da sua conta Steam ou Epic em uma biblioteca com capas, busca, filtros e acesso pelo cartão de cada jogo.

**Versão atual** `1.6.3` · [Histórico de mudanças](CHANGELOG.md)

A tela inicial dá acesso à Biblioteca, à Wishlist, às Avaliações e à Roleta. Em Avaliações, você pode registrar o que jogou, dar notas e escrever resenhas. Na Wishlist, você pode salvar jogos, consultar preços da Steam e importar ou exportar sua lista em JSON.

## Recursos

- Importação de instalações locais da Steam, Epic Games e GOG.
- Importação de pastas cadastradas, com o nome da pasta de origem no cartão. O scanner ignora instaladores e redistribuíveis como Visual C++, DirectX e .NET.
- Cadastro manual por arquivo `.exe` e modo edição para atualizar o nome, a capa e o caminho do jogo.
- Busca por nome com ou sem acentos, filtros de origem, ordenação alfabética ou por últimos jogados e ajuste de uma a cinco colunas.
- Busca de capas pela Steam, com SteamGridDB opcional. As capas baixadas ficam no cache local.
- Guia de introdução na primeira abertura, disponível depois em **Menu → Como usar**.

## Executar pelo código-fonte

Em um PC com Windows, instale o Node.js com npm e execute os comandos abaixo no PowerShell, a partir da pasta do projeto.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd start
```

## Como usar

1. Abra **Menu → Importar das lojas** para detectar jogos instalados e atualizar as pastas cadastradas.
2. Para incluir outra pasta, escolha **Menu → Adicionar pasta de jogos**. O GameHub procura executáveis nas subpastas e também na raiz selecionada.
3. Se preferir cadastrar um jogo individualmente, clique em **Adicionar jogo**, selecione o `.exe` e salve.
4. Clique no cartão para jogar. Para alterar o caminho, o nome ou a capa, ative **Menu → Modo edição** e abra o cartão.

A sincronização conserva os jogos na Biblioteca e atualiza o indicador de instalação. Nomes e capas personalizados, tags próprias e marcações manuais são preservados.

### Conectar suas lojas

Em **Menu → Configurações → Contas e integrações**, informe sua chave de API da Steam e o SteamID64 ou link do perfil. Teste a conexão, salve e sincronize. Os detalhes dos jogos precisam estar públicos durante a consulta. A sincronização automática ao abrir respeita um intervalo de 24 horas. O GameHub cifra a chave com a proteção do Windows quando disponível. Caso contrário, ela fica apenas na sessão.

A Epic detecta automaticamente os jogos instalados e a biblioteca da conta logada no novo Epic Games Launcher (`com.epicgames.eglv2`), incluindo capas, tempo de jogo e data da última partida, mantendo compatibilidade com os manifestos do launcher antigo. Como alternativa, você também pode usar o Legendary: instale-o, execute `legendary auth` no terminal e sincronize pela seção Epic. A integração GOG detecta os jogos instalados pelo registro do Windows.

### Escolher o próximo jogo

Para o primeiro sorteio, abra **Roleta → Como usar**. O guia mostra como escolher os jogos e dá acesso direto às configurações da Steam e da Epic. Você pode começar só com os jogos instalados ou sincronizar a biblioteca da conta.

Na **Roleta**, ajuste os filtros e clique em **Girar**. Por padrão, participam os jogos marcados como não jogados. O GameHub considera um jogo jogado quando ele atinge 30 minutos na Steam ou no novo Epic Games Launcher, é iniciado pelo launcher ou recebe uma avaliação. O limite de minutos é configurável. Use **Gerenciar roleta** para incluir ou excluir jogos individualmente, salve os filtros como preset e consulte os últimos 20 sorteios.

Na Biblioteca e na Roleta, combine gêneros e tags pelos modos **Qualquer uma** ou **Todas**. Os gêneros da Steam carregam em segundo plano. As tags da comunidade do SteamSpy são opcionais. Para adicionar suas próprias tags ou alterar a marcação de jogado, abra **Estado e tags** no modo edição.

### Capas e dados locais

A busca de capas requer internet. Para habilitar a busca opcional no SteamGridDB, informe sua própria chave em **Menu → Configurações**. A biblioteca e as preferências ficam em arquivos locais na pasta de dados do aplicativo, no Windows em `%APPDATA%\GameHub`.

## Gerar o instalador

Depois de instalar as dependências, execute o comando abaixo no Windows.

```powershell
npm.cmd run build
```

O electron-builder gera `dist/GameHub Setup 1.6.3.exe` usando NSIS.

## Download para Windows

[Baixar um instalador nas releases do GitHub](https://github.com/ottonluis15/GameHub/releases)

## Estrutura do projeto

| Caminho | Responsabilidade |
| --- | --- |
| `main.js` e `preload.js` | Janela do Electron e comunicação com a interface |
| `main/` | Importação, persistência e busca de capas |
| `renderer/` | Interface em HTML, CSS e JavaScript |
| `assets/` | Logo, ícone do Windows e capa padrão |
| `shared/` | Regras de elegibilidade, filtros e sorteio |
| `test/` | Testes automatizados da Biblioteca, integrações e Roleta |
