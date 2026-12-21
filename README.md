# GOUTY GUARD 1.0.8 — Administração simples de grupos

O GOUTY GUARD ajuda a organizar, proteger e administrar grupos do WhatsApp. Ele funciona no Termux, Linux ou servidor. A conta do WhatsApp fica conectada no aparelho que executa o bot. O painel GOUTY DEV é opcional.

### Proteção padrão do grupo

As proteções de segurança já vêm ativadas nos grupos, incluindo anti-link e anti-convite. O detector também reconhece domínios enviados sem `https://` ou `www`. Para apagar links, o GOUTY GUARD precisa estar como administrador. O bot aplica somente advertências automáticas, mesmo depois de vários avisos; não expulsa nem bane automaticamente. O comando `!banir @pessoa` só pode ser usado pelo proprietário configurado. Outros administradores podem administrar o grupo, mas não executar banimentos pelo comando do grupo.

## Instalação

No Termux, use a versão oficial disponível na loja indicada pelo projeto Termux. Depois, copie o comando de instalação fornecido pelo painel GOUTY DEV. O instalador prepara os programas necessários, baixa o bot e instala os componentes automaticamente.

O bot precisa de Node.js 22.13 ou superior e NPM. No Termux, o instalador verifica e instala os dois.

## Conectar o WhatsApp

**No mesmo celular — código numérico:**

```bash
cd ~/gouty-dev
npm run parear
```

Digite seu número com país, DDD e número. Depois, no WhatsApp, abra **Aparelhos conectados → Conectar aparelho → Conectar com número de telefone** e informe o código que apareceu no Termux.

**Com outro celular — QR Code:**

```bash
cd ~/gouty-dev
npm run iniciar
```

No outro celular, abra **Aparelhos conectados → Conectar aparelho** e leia o QR Code que aparece no Termux.

**Começar um novo pareamento:**

```bash
cd ~/gouty-dev
npm run parear-novo
```

A sessão antiga é guardada em uma pasta de segurança antes de iniciar outro pareamento. Não compartilhe essa pasta: ela contém dados de acesso ao WhatsApp.

## Comandos simples do grupo

Envie `!menu` no grupo para ver a lista. Os comandos abaixo são em português. Você pode marcar a pessoa ou responder à mensagem dela.

| O que fazer | Comando |
|---|---|
| Ver o menu | `!menu` |
| Conferir quem é ADM | `!adm` |
| Ver a situação do bot | `!estado` |
| Ver informações do grupo | `!grupo` |
| Banir uma pessoa | `!banir @pessoa` |
| Retirar uma pessoa | `!tirar @pessoa` |
| Dar ADM | `!promover @pessoa` |
| Retirar ADM | `!rebaixar @pessoa` |
| Dar advertência | `!aviso @pessoa motivo` |
| Silenciar | `!calar @pessoa 10m` |
| Retirar silêncio | `!liberar @pessoa` |
| Ver advertências | `!avisos @pessoa` |
| Apagar advertências | `!zeraravisos @pessoa` |
| Abrir o grupo | `!abrir` |
| Fechar o grupo | `!fechar` |
| Ver convite | `!convite` |
| Criar novo convite | `!novolink` |
| Mudar o nome | `!nome novo nome` |
| Mudar a descrição | `!desc nova descrição` |
| Ver as regras | `!regras` |
| Definir as regras | `!definir-regras escreva as regras` |
| Marcar participantes | `!marcar` |
| Ver pedidos para entrar | `!pedidos` |
| Aprovar pedido | `!aprovar @pessoa` |
| Recusar pedido | `!recusar @pessoa` |

## Consultar alertas próximos no GOUTY ALERTA

Quando alguém compartilhar uma localização no grupo, o bot consulta os alertas públicos ativos do GOUTY ALERTA em um raio fixo de 10 km e responde com uma lista ordenada pela distância.

- `!alertas` mostra a situação da função.
- `!alertas ligar` ativa a consulta naquele grupo.
- `!alertas desligar` desativa a consulta naquele grupo.
- A função vem ligada por padrão e pode ser configurada separadamente em cada grupo.
- O bot usa a rota exclusiva `api.php?p=bot.alertas`, protegida por uma chave privada de leitura.
- A rota consulta diretamente o banco SQLite do GOUTY ALERTA; não cria usuário visitante e não usa a rota de sincronização do aplicativo.
- A rota devolve somente alertas públicos ativos, distância, tipo, endereço, horário e confirmações. Não devolve SOS privado, telefone, autor, conta ou localização de outros usuários.
- A localização compartilhada no WhatsApp é usada apenas para calcular a consulta. O bot não a salva como GPS contínuo.

### Ativar a integração uma única vez

1. No servidor do GOUTY ALERTA, gere uma chave com `openssl rand -hex 32`.
2. No arquivo privado `config.php`, que fica ao lado de `api.php`, adicione:

```php
'BOT_ALERTA_TOKEN' => 'COLE_A_CHAVE_GERADA_AQUI',
```

3. No Termux, abra `~/gouty-dev/.env` e adicione a mesma chave:

```env
GOUTY_ALERTA_API_TOKEN=COLE_A_MESMA_CHAVE_AQUI
```

4. Reinicie o bot com `npm run iniciar`.

A chave deve ter 64 caracteres hexadecimais. Não a coloque no GitHub, no código público ou em mensagens de grupo. Se for exposta, gere outra e substitua nos dois locais.

Exemplo de resposta:

```text
📍 GOUTY ALERTA — RAIO DE 10 KM

1. 🚔 Blitz — 750 m
   📌 Avenida de teste
   🕒 há 4 min
   ✅ 2 confirmações
```

Se não houver alertas ativos, o bot informa isso. Se a integração não estiver configurada ou o servidor estiver indisponível, o bot informa o motivo — não apresenta uma lista vazia como se a consulta tivesse sido concluída.

## Ligar e desligar proteções

Use sempre as palavras **ligar** ou **desligar**:

```text
!anti-link ligar
!anti-link desligar
!anti-convite ligar
!anti-spam ligar
!anti-repeticao ligar
!anti-palavra ligar
!anti-midia ligar
!anti-mencao ligar
!bem-vindo ligar
!despedida ligar
```

As proteções começam desligadas em cada grupo. Ative somente o que deseja usar. O bot precisa ser administrador para apagar mensagens e aplicar punições.

## Ativar ou pausar o bot no grupo

```text
!ativar
!pausar
!config
```

O comando `!ativar` exige que o GOUTY GUARD já seja administrador do grupo. `!pausar` interrompe as proteções automáticas, mas mantém os comandos administrativos disponíveis.

## Ligação com o painel GOUTY DEV

No painel, abra **Conectar terminal** e gere um código. Depois, execute no Termux o comando apresentado pelo painel. A ligação é feita pela internet usando HTTPS. Não é necessário abrir uma porta no celular.

O Termux precisa continuar aberto, com internet e sem restrição de bateria, para o painel acompanhar e controlar o bot.

## Manutenção simples

```bash
npm run diagnostico
npm run verificar
npm run testar
npm run situacao
npm run backup
npm run atualizar
```

- `diagnostico`: procura problemas na instalação e na sessão.
- `verificar`: confere a sintaxe dos arquivos.
- `testar`: executa testes internos sem conectar ao WhatsApp.
- `situacao`: mostra se o bot está em execução e se existe sessão salva.
- `backup`: guarda uma cópia dos dados locais.
- `atualizar`: atualiza o projeto e tenta preservar os dados.

## Regras importantes

- Quem envia comandos de administração precisa ser ADM do grupo.
- Para expulsar, banir, promover, rebaixar ou alterar o grupo, o próprio GOUTY GUARD também precisa ser ADM.
- O bot protege administradores e o dono do grupo contra punições comuns.
- Nunca compartilhe a pasta `data/`, o arquivo `.env`, a configuração de ligação com o painel ou os arquivos de sessão.
- Baileys é uma ferramenta não oficial. O WhatsApp pode mudar o funcionamento ou limitar algumas ações.

## Comandos antigos

Os comandos em inglês da versão anterior continuam aceitos como atalhos antigos. Os comandos em português deste manual são os recomendados.


## Proteções adicionais da versão 1.0.5

- `!anti-status ligar/desligar`: apaga Status publicados dentro do grupo quando recebidos pela conexão e remove avisos de menção ao grupo em Status pessoal. O WhatsApp não oferece uma configuração de grupo para impedir ou apagar o Status pessoal original; nesses casos o bot só consegue tratar o aviso recebido no grupo.
- `!anti-enquete ligar/desligar`: remove enquetes.
- `!anti-contato ligar/desligar`: remove cartões de contato.
- `!anti-figurinha ligar/desligar`: remove figurinhas.
- `!anti-encaminhado ligar/desligar`: remove mensagens identificadas pelo WhatsApp como encaminhadas.
- `!anti-visualizacaounica ligar/desligar`: remove mensagens de visualização única.

Todas as proteções exigem `!ativar` no grupo e que o GOUTY GUARD seja administrador. Administradores do grupo ficam isentos das punições automáticas, como nas proteções existentes.


## Controle de grupos pelo PV do proprietário

O proprietário configurado em `config/bot.json` pode administrar os grupos pelo próprio chat privado com o número conectado ao bot, mesmo quando o telefone do proprietário é diferente do telefone do bot. Nesta distribuição, o proprietário está configurado como `+55 91 98144-8300` (`5591981448300`). Para trocar o proprietário, edite `ownerNumber` em `config/bot.json` usando DDI + DDD + número, somente dígitos.

No PV do bot, use `!menu`, `!teste-pv` (diagnóstico do controle privado), `!grupos`, `!grupo 1` para selecionar um grupo e depois envie os comandos normais, como `!abrir`, `!fechar`, `!anti-link ligar`, `!banir 55DDDNUMERO` ou `!enviarapk`. A seleção fica salva entre reinicializações. A seleção numérica também atualiza a lista automaticamente quando o processo reinicia. A identificação do proprietário considera `remoteJidAlt`, `senderPn`, campos PN/LID equivalentes e o mapeamento LID armazenado pela sessão do Baileys 7. O controle privado não exige que o proprietário seja administrador do grupo, mas o bot precisa ser administrador para executar as ações que exigem privilégios do WhatsApp. Mensagens privadas de outros números não autorizados são ignoradas.

## Envio do GOUTY ALERTA

O APK fornecido (`GOUTY-ALERTA-1.0.32.apk`) fica incluído em `media/`. O proprietário pode usar `!enviarapk` no grupo ou no PV depois de selecionar o grupo. O bot envia o APK como documento, publica uma mensagem de instalação e marca os participantes em blocos de até 100 menções por mensagem. O envio é manual e só acontece quando o proprietário chama o comando.
