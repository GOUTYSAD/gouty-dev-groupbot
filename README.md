# GOUTY DEV — Bot de administração de grupos WhatsApp

Bot para administração e proteção de grupos WhatsApp, executado em Android/Termux, Linux ou VPS. O WhatsApp conecta pelo QR Code exibido no próprio terminal.

## Instalação super simples no Termux

1. Instale o Termux oficial e abra-o.
2. Copie e cole o comando abaixo. Não precisa de conta GitHub, chave SSH, token ou editar arquivo, desde que o repositório esteja público.

```bash
pkg update -y && pkg install -y curl && curl -fsSL https://raw.githubusercontent.com/GOUTYSAD/gouty-dev-groupbot/main/install-termux.sh -o "$TMPDIR/gouty-install.sh" && bash "$TMPDIR/gouty-install.sh"
```

O instalador prepara Git, Node.js e npm, baixa o código por HTTPS, instala as dependências, executa verificações e inicia o bot. O QR aparece no terminal.

**Importante para quem publica o projeto:** o repositório GitHub precisa estar com visibilidade **Public** para qualquer pessoa instalar sem autenticação. Repositórios privados exigem credenciais; nunca coloque um token pessoal dentro do comando público.

## Parear por código numérico

Se preferir código numérico em vez do QR, interrompa o bot com `Ctrl+C` e execute:

```bash
cd ~/gouty-dev && npm run pair
```

Informe o telefone no formato internacional com DDI e DDD. No WhatsApp, escolha **Aparelhos conectados → Conectar aparelho → Conectar com número de telefone** e digite o código exibido.

## Iniciar novamente

```bash
cd ~/gouty-dev && npm start
```

## Atualizar depois de uma publicação

```bash
cd ~/gouty-dev && npm run update
```

O atualizador cria backup de `.env` e `data/` antes de buscar a nova versão. A sessão do WhatsApp fica no dispositivo/servidor e não deve ser enviada ao GitHub.

## Outros comandos

| Comando | Para que serve |
|---|---|
| `npm start` | Inicia o bot e mostra o QR no terminal |
| `npm run pair` | Gera código numérico de pareamento |
| `npm run status` | Mostra o estado local |
| `npm run backup` | Faz backup dos dados locais |
| `npm run check` | Verifica a sintaxe dos arquivos |
| `npm run selftest` | Executa testes internos |

## Requisitos

- Android com Termux atualizado, Linux ou VPS.
- Node.js 20 ou superior e npm. O instalador Termux instala o runtime e verifica o npm separadamente, pois algumas versões atuais do pacote Node.js LTS não o incluem por padrão.
- O celular/servidor precisa permanecer ligado e conectado à internet. No Android, remova a restrição de bateria do Termux para reduzir interrupções.
- Para ações administrativas, adicione o número do bot ao grupo e promova-o a administrador.

## Privacidade e segurança

- Não compartilhe a pasta `data/`, `.env`, backups, logs privados ou credenciais de sessão.
- O publicador do painel remove o número particular do proprietário do arquivo enviado a repositórios públicos.
- Com o número do proprietário vazio, os comandos administrativos continuam disponíveis aos administradores do grupo.
- Este projeto usa Baileys, uma biblioteca não oficial para integração com WhatsApp Web e não afiliada à Meta/WhatsApp. O uso pode estar sujeito a mudanças e restrições do serviço.
