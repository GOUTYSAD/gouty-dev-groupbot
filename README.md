# GOUTY GUARD 1.0.19 — Moderação para grupos de blitz

O GOUTY GUARD ajuda a proteger e administrar o grupo de blitz configurado. Ele funciona no Termux, Linux ou servidor. A conta do WhatsApp fica conectada no aparelho que executa o bot. O painel GOUTY DEV é opcional.

**Escopo exclusivo:** esta distribuição vem travada para `120363414837604154@g.us`. Mensagens, eventos, comandos e ações em qualquer outro grupo são ignorados ou recusados. O controle privado do proprietário continua disponível, mas só pode atuar nesse mesmo grupo. O ID aparece em `config/bot.json` (`targetGroupId`) e também fica travado no código; mudar o banco de dados ou tentar selecionar outro grupo não redireciona o bot.

### Proteção padrão do grupo

O perfil inicial é adequado a grupos de blitz: anti-link, anti-convite, anti-flood e anti-repetição ficam ligados. **Todos os filtros de mídia foram removidos permanentemente**: fotos, vídeos, áudios, documentos, figurinhas, contatos, enquetes, localizações, Status, mensagens de visualização única e encaminhamentos ficam liberados e não podem ser bloqueados por comando, banco antigo ou painel. Mídias, mensagens encaminhadas e textos de informes/perguntas sobre blitz ficam fora do anti-flood/anti-repetição, para não punir evidências nem conversas operacionais repetidas. Essa exceção não desativa o anti-link/anti-convite: links não autorizados continuam sendo removidos e podem gerar advertência. O anti-link continua analisando textos e legendas, inclusive em fotos e mensagens encaminhadas. O anti-flood conta apenas mensagens de texto comum; payloads de mídia não são contados. O detector de links também reconhece domínios sem `https://` ou `www`.

**Modo Dono/ADM:** todos os administradores identificados pelo WhatsApp e o proprietário configurado ficam isentos de advertências automáticas. O comando `!admins` lista a equipe reconhecida e `!modo-dono` mostra o estado da proteção. A automoderação nunca expulsa nem bane; só registra advertências em membros comuns. O comando `!banir @pessoa` continua manual e só pode ser usado por duas identidades: o proprietário configurado `+55 91 98144-8300` ou o criador real do grupo. O criador é reconhecido pelos metadados do WhatsApp (`owner` e `ownerPn`), inclusive quando o identificador principal é `@lid`. Outros administradores continuam sem permissão para `!banir`.

**Permissão especial de banimento:** só o criador identificado nos metadados do grupo (`owner`/`ownerPn`) e o proprietário configurado `+55 91 98144-8300` podem executar `!banir`. Ser ADM, por si só, não libera esse comando. Se o WhatsApp não retornar os dados do criador, o bot bloqueia a ação por segurança. O bot também precisa ser ADM para remover o participante.

**Grupo de blitz:** fotos, vídeos, encaminhamentos e localizações são sempre aceitos. Localizações nunca são apagadas nem geram advertência. Mensagens comuns de administradores, do dono do grupo e do proprietário configurado não geram alerta, marcação nem consulta de localização. Quando um membro comum enviar um informe afirmativo relacionado a blitz/fiscalização, o bot marca todos os administradores reconhecidos e o proprietário `91981448300` para conferência. Se for uma pergunta (por exemplo, tiver `?`, ou começar com expressões como “alguém sabe se”, “será que” ou “onde tem”), o bot marca somente o proprietário `91981448300`. Localizações de membros comuns seguem a mesma regra; localização sem texto é tratada como informe. Se a consulta estiver ligada, a localização do membro também pode consultar o GOUTY ALERTA em até 10 km. O bot não confirma a veracidade de um informe. **A detecção é feita pelo texto/legenda: uma foto sem legenda é aceita, mas o bot não consegue saber visualmente que ela mostra uma blitz.**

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
| Conferir seu cargo | `!adm` |
| Listar administradores | `!admins` ou `!adms` |
| Ver modo dono | `!modo-dono` |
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

Quando alguém compartilhar uma localização no grupo, o bot consulta os alertas públicos ativos do GOUTY ALERTA em um raio fixo de 10 km e responde com uma lista ordenada pela distância. Quando um membro comum perguntar onde tem blitz, o bot consulta os informes de blitz ativos e responde com uma lista curta, incluindo o app e o convite da comunidade.

- `!alertas` mostra a situação da função.
- `!alertas ligar` ativa a consulta naquele grupo.
- `!alertas desligar` desativa a consulta naquele grupo.
- A função vem ligada por padrão e pode ser configurada separadamente em cada grupo.
- O bot usa a rota exclusiva `api.php?p=bot.alertas`, protegida por uma credencial individual emitida após o pareamento por código curto.
- A rota consulta diretamente o banco SQLite do GOUTY ALERTA; não cria usuário visitante e não usa a rota de sincronização do aplicativo. O modo `recent_blitz` lista até oito informes de blitz ativos; `nearby` consulta até 10 km.
- A rota devolve somente alertas públicos ativos, distância, tipo, endereço, horário e confirmações. Não devolve SOS privado, telefone, autor, conta ou localização de outros usuários.
- A localização compartilhada no WhatsApp é usada apenas para calcular a consulta. O bot não a salva como GPS contínuo.

### Vincular a integração sem chave manual

1. Atualize o GOUTY ALERTA e abra `admin.html`.
2. Entre em **Configuração > GOUTY GUARD** e toque em **Gerar código de vinculação**.
3. No Termux, execute o comando exibido no painel, neste formato:

```bash
cd ~/gouty-dev && npm run vincular-alerta -- --code 6v9f2jwr
```

4. O código expira em 10 minutos e só pode ser usado uma vez. O Termux troca o código por uma credencial individual, salva no `.env` automaticamente e inicia a integração sem editar `config.php`.
5. Inicie o bot com `npm run iniciar`.

Cada terminal recebe uma credencial diferente. Para desconectar um aparelho, abra **Configuração > GOUTY GUARD** e revogue o terminal correspondente.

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
!anti-mencao ligar
!bem-vindo ligar
!despedida ligar
```

O perfil do grupo já inicia ativo com anti-link, anti-convite, anti-flood e anti-repetição ligados. Nenhum tipo de mídia, Status, anexo ou encaminhamento é bloqueado ou entra na contagem anti-flood/anti-repetição. Os informes e perguntas sobre blitz também podem ser repetidos sem advertência por essas duas regras. Links em legendas continuam sujeitos ao anti-link. O bot precisa ser administrador para apagar links e aplicar advertências.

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


## Política de mídia da versão 1.0.15

Todos os tipos de mídia, anexos, Status, enquetes, contatos, figurinhas, mensagens de visualização única e encaminhamentos são liberados. Não existem comandos nem opções de painel para bloquear esses conteúdos. O anti-flood conta somente mensagens de texto; informes e perguntas sobre blitz não recebem advertência por repetição/flood. O anti-link e o anti-convite continuam ativos, inclusive em legendas.

## Modo Dono e identificação de administradores

- `!adm` verifica o cargo de quem enviou a mensagem.
- `!admins` ou `!adms` lista a equipe de administradores reconhecida pelo WhatsApp.
- `!modo-dono` confirma que o modo de proteção está ativo.
- Todos os administradores e o dono do grupo são ignorados pela automoderação.
- O dono configurado no arquivo `config/bot.json` também recebe os alertas de blitz quando estiver no grupo.
- `!banir` permanece restrito ao proprietário configurado; nenhuma quantidade de advertências gera banimento automático.

## Controle de grupos pelo PV do proprietário

O proprietário configurado em `config/bot.json` pode administrar os grupos pelo próprio chat privado com o número conectado ao bot, mesmo quando o telefone do proprietário é diferente do telefone do bot. Nesta distribuição, o proprietário está configurado como `+55 91 98144-8300` (`5591981448300`). Para trocar o proprietário, edite `ownerNumber` em `config/bot.json` usando DDI + DDD + número, somente dígitos.

No PV do bot, o proprietário pode usar `!menu`, `!teste-pv` (diagnóstico do controle privado), `!grupos` ou `!grupo` para confirmar o grupo fixo e depois enviar comandos como `!abrir`, `!fechar`, `!anti-link ligar`, `!banir 55DDDNUMERO` ou `!enviarapk`. Não há seleção de outros grupos: toda ação remota é limitada a `120363414837604154@g.us`. A identificação do proprietário considera `remoteJidAlt`, `senderPn`, campos PN/LID equivalentes e o mapeamento LID armazenado pela sessão do Baileys 7. O controle privado não exige que o proprietário seja administrador do grupo, mas o bot precisa ser administrador para executar as ações que exigem privilégios do WhatsApp. Mensagens privadas de outros números não autorizados são ignoradas.

## Envio do GOUTY ALERTA

O APK fornecido (`GOUTY-ALERTA-1.0.32.apk`) fica incluído em `media/`. O proprietário pode usar `!enviarapk` no grupo ou no PV depois de selecionar o grupo. O bot envia o APK como documento, publica uma mensagem de instalação e marca os participantes em blocos de até 100 menções por mensagem. O envio é manual e só acontece quando o proprietário chama o comando.


## Entrada restrita ao Brasil — versão 1.0.15

Ao entrar no grupo ou pedir aprovação, o telefone é validado pelo DDI `+55`, DDD brasileiro válido e formato nacional. Número estrangeiro, sem DDI `+55` ou com DDD não brasileiro é removido ou tem o pedido recusado. O bot avisa no grupo: “Aqui não aceitamos spam ou números fora do Brasil. Só entra número brasileiro com DDI +55”.

O WhatsApp pode identificar alguns participantes só por LID (`@lid`). O bot tenta achar o telefone por `phoneNumber`, `participantPn`, `participantAlt` ou pelo mapeamento local da sessão Baileys. Se o telefone não estiver disponível, o bot registra o caso e não remove por suposição — evita expulsar um brasileiro por engano e também não envia boas-vindas sem ter validado o DDI.

As mensagens do bot no grupo e no PV foram revistas para um tom brasileiro mais solto, de conversa normal, com gírias leves e sem exagero.
