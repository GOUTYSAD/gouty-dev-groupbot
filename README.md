# GOUTY BOT V1 — Administração profissional de grupos

O GOUTY BOT V1 é o motor de administração e moderação do ecossistema GOUTY. Ele roda no Termux, Linux ou VPS; a sessão WhatsApp permanece no dispositivo que executa o bot. O painel GOUTY DEV é opcional e serve para monitorar e controlar terminais vinculados por HTTPS.

## Instalação simples

A instalação pública é publicada pelo painel. Depois de conectar o GitHub, publicar a pasta `bot-template/` e tornar o repositório público, copie o comando gerado na aba **Instalação** do painel e cole no Termux oficial. O comando publicado já contém o endereço e a branch corretos. Não use um URL de exemplo ou um repositório que ainda não foi publicado.

O instalador instala Git, Node.js LTS e NPM quando necessário, baixa o projeto por HTTPS, instala dependências e executa verificações. Para usar SQLite nativo do Node, é necessário Node.js 22.13+ (ou 23.4+; versões 24+ também são compatíveis). No Termux, use `nodejs-lts` e `npm` do repositório oficial do Termux.

## Conectar o WhatsApp

**Código numérico — recomendado quando Termux e WhatsApp estão no mesmo celular:**

```bash
cd ~/gouty-dev
npm run pair
```

Digite o telefone com DDI, DDD e número, somente dígitos. No WhatsApp, abra **Aparelhos conectados → Conectar aparelho → Conectar com número de telefone** e informe o código exibido no Termux.

**QR Code — quando há outro aparelho para escanear:**

```bash
cd ~/gouty-dev
npm start
```

Abra **Aparelhos conectados → Conectar aparelho** no outro telefone e leia o QR exibido no terminal.

**Novo pareamento com backup da sessão anterior:**

```bash
cd ~/gouty-dev
npm run pair:fresh
```

Esse comando arquiva o banco SQLite e/ou a sessão antiga em `data/session-backups/` antes de iniciar um vínculo novo. Não compartilhe os backups.

## Administração de grupos

O bot identifica administradores por JID, LID e número alternativo do participante. Antes de cada comando, atualiza os metadados do grupo para não usar um cargo antigo em cache. O próprio número conectado também pode enviar comandos ADM quando já é administrador do grupo.

O bot deve ser administrador do grupo para ações que dependem de privilégios administrativos do WhatsApp. Os comandos de gestão são restritos aos administradores do grupo. O proprietário configurado em `config/bot.json` também pode administrar, mas não recebe poderes do WhatsApp que sua conta não tenha.

| O que fazer | Comando curto | Também funciona |
|---|---|---|
| Conferir se você é ADM | `!adm` | `!checkadm` |
| Banir membro | `!ban @membro` | `!banir` |
| Remover membro | `!kick @membro` | `!expulsar` |
| Promover a ADM | `!prom @membro` | `!promover` |
| Rebaixar ADM | `!down @membro` | `!rebaixar` |
| Advertir | `!adv @membro motivo` | `!advertir` |
| Silenciar | `!mute @membro 10m` | `!silenciar` |
| Retirar silêncio | `!unmute @membro` | `!dessilenciar` |
| Ver advertências | `!warns @membro` | `!avisos` |
| Abrir / fechar grupo | `!open` / `!close` | `!abrir` / `!fechar` |
| Ver / renovar link | `!link` / `!newlink` | `!revogarlink` |
| Ver / definir regras | `!rules` / `!setrules texto` | `!regras` / `!regras-set` |
| Anti-link | `!antilink on/off` | — |
| Anti-spam | `!antispam on/off` | `!antiflood` |
| Anti-repetição | `!repeat on/off` | `!antirepeticao` |
| Boas-vindas | `!welcome on/off` | `!bemvindo` |
| Marcar todos | `!tag` | `!marcar` |
| Adicionar participante | `!add 55DDDNUMERO` | `!adicionar` |

Envie `!menu` para ver os comandos. Use menção ou responda à mensagem do participante nos comandos que exigem alvo. O comando `!adm` mostra separadamente se quem enviou e se o GOUTY BOT foram reconhecidos como administradores.

## Exemplos

```text
!banir @membro divulgação repetida
!promover @membro
!silenciar @membro 15m
!advertir @membro primeira advertência
!antilink on
!permitirlink exemplo.com
!aprovacao on
!temporarias 7d
!entrada admins
!regras-set Respeite os participantes e não envie spam.
```

As proteções automáticas começam desativadas por grupo. Depois de promover o bot, envie `!ativarbot` e ative somente as regras desejadas. Isso evita apagar mensagens de um grupo antes de os administradores configurarem o comportamento.

## Painel GOUTY DEV

A aba **Conectar terminal** gera um código temporário. O comando emitido pelo painel vincula o Termux ao endpoint HTTPS e grava o token em `config/agent.json`, com permissões restritas. O painel pode acompanhar heartbeats e enviar somente os comandos previstos no agente (iniciar, pausar e reconectar). Não abre porta pública no Android. O Termux precisa continuar aberto e com internet para receber comandos.

## Diagnóstico e manutenção

```bash
npm run diagnose
npm run check
npm run selftest
npm run status
npm run backup
npm run update
```

- `diagnose`: verifica Node.js, NPM, Git, dependências, escrita local, sessão e vínculo com o painel sem imprimir tokens.
- `check`: valida sintaxe JavaScript.
- `selftest`: testa regras, permissões, ações administrativas simuladas, proteção, persistência e recursos de grupo.
- `backup`: copia `.env` e `data/` para uma pasta privada no diretório do usuário.
- `update`: atualiza o clone Git com backup de dados e tenta rollback se a atualização falhar.

No Android, remova a restrição de bateria do Termux, permita dados em segundo plano e não encerre o aplicativo. Não inicie duas instâncias usando a mesma pasta `data/`.

## Segurança e limitações

- Nunca publique `data/`, `.env`, `config/agent.json`, bancos SQLite de autenticação ou backups de sessão.
- Não execute um comando de instalação recebido de fonte desconhecida. Confira o repositório antes de compartilhar o instalador.
- A API de administração do grupo depende de permissões do WhatsApp e pode ser recusada mesmo quando o bot está conectado.
- Baileys é uma biblioteca não oficial, não afiliada à Meta nem ao WhatsApp. Alterações de protocolo, limites e políticas da plataforma podem interromper a conexão. A estabilidade de uma conexão real só pode ser validada no dispositivo e na conta usados pelo operador.
