# GOUTY BOT V1 — Administração simples de grupos

O GOUTY BOT V1 ajuda a organizar, proteger e administrar grupos do WhatsApp. Ele funciona no Termux, Linux ou servidor. A conta do WhatsApp fica conectada no aparelho que executa o bot. O painel GOUTY DEV é opcional.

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

O comando `!ativar` exige que o GOUTY BOT já seja administrador do grupo. `!pausar` interrompe as proteções automáticas, mas mantém os comandos administrativos disponíveis.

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
- Para expulsar, banir, promover, rebaixar ou alterar o grupo, o próprio GOUTY BOT também precisa ser ADM.
- O bot protege administradores e o dono do grupo contra punições comuns.
- Nunca compartilhe a pasta `data/`, o arquivo `.env`, a configuração de ligação com o painel ou os arquivos de sessão.
- Baileys é uma ferramenta não oficial. O WhatsApp pode mudar o funcionamento ou limitar algumas ações.

## Comandos antigos

Os comandos em inglês da versão anterior continuam aceitos como atalhos antigos. Os comandos em português deste manual são os recomendados.
