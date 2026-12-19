# GOUTY DEV 1.4.0 — Bot de administração de grupos WhatsApp

Bot para administrar e proteger grupos WhatsApp, executado em Android/Termux, Linux ou VPS. Utiliza Baileys 7.2.4 e mantém a sessão local no dispositivo.

## Instalação pública em um comando

No Termux oficial, cole o comando de instalação publicado na aba Instalação do painel. O repositório precisa ser público se o comando for distribuído sem autenticação GitHub.

```bash
pkg update -y && pkg install -y curl && curl -fsSL https://raw.githubusercontent.com/GOUTYSAD/gouty-dev-groupbot/main/install-termux.sh -o "$TMPDIR/gouty-install.sh" && bash "$TMPDIR/gouty-install.sh"
```

O instalador verifica Node.js 20+, NPM e Git, instala dependências, executa testes e um diagnóstico local. Ao final, oferece QR ou código numérico; a opção padrão é o código, mais prática quando o WhatsApp está no mesmo celular. Não exige chave SSH nem token GitHub do usuário que instala.

## Como conectar o WhatsApp

### Opção A — QR Code (quando há outro aparelho para escanear)

```bash
cd ~/gouty-dev && npm start
```

No outro celular, abra WhatsApp → Configurações → Aparelhos conectados → Conectar aparelho e escaneie o QR do Termux. O QR expira e pode ser renovado automaticamente pelo WhatsApp; mantenha o terminal visível.

### Opção B — Código numérico (recomendado quando Termux e WhatsApp estão no mesmo celular)

```bash
cd ~/gouty-dev && npm run pair
```

Digite o telefone da conta que será vinculada, com DDI + DDD + número, apenas dígitos (exemplo `5591999999999`). No WhatsApp, entre em Configurações → Aparelhos conectados → Conectar aparelho → Conectar com número de telefone e digite o código apresentado no Termux.

Se já existir uma sessão registrada, o GOUTY tentará reutilizá-la. Para iniciar um novo vínculo, preservando a sessão anterior em backup:

```bash
cd ~/gouty-dev && npm run pair:fresh
```

O comando não apaga a sessão antiga: move-a para `data/session-backups/` antes de criar uma nova.

## Conectar o terminal ao painel Plesk

1. Atualize o painel para 1.4.0 e abra **Conectar terminal**.
2. Gere um código de vinculação temporário no painel.
3. Com o bot parado no Termux (`CTRL+C`), copie o comando completo fornecido pelo painel.
4. Execute o comando no Termux. Ele vincula o aparelho por HTTPS e inicia o bot.

O painel envia comandos permitidos (iniciar, pausar e reconectar) ao processo do Termux por polling HTTPS. Não há porta pública no celular. O terminal precisa continuar com o Termux aberto e conectado à internet.

## Comandos úteis

| Comando | Função |
|---|---|
| `npm start` | Inicia com QR no terminal |
| `npm run pair` | Solicita código numérico de vinculação |
| `npm run pair:fresh` | Arquiva a sessão existente e solicita novo código |
| `npm run diagnose` | Verifica ambiente, dependências, pastas e sessão sem exibir segredos |
| `npm run check` | Verifica sintaxe dos arquivos |
| `npm run selftest` | Executa testes internos |
| `npm run status` | Mostra status local |
| `npm run backup` | Faz backup da sessão e dados locais |
| `npm run update` | Atualiza o clone Git com backup dos dados |

## Diagnóstico de QR/código

- Se o WhatsApp já tiver uma sessão válida, não aparecerá QR; isso é esperado.
- Se a sessão foi encerrada ou recusada, execute `npm run pair:fresh` para arquivá-la e começar de novo.
- Se o QR não aparece em 45 segundos, confira internet, data/hora automática do Android e execute `npm run diagnose`.
- Se aparecer `connection_replaced`, verifique se o bot não está iniciado em outro Termux, VPS ou dispositivo.
- Após escanear o QR, o WhatsApp pode encerrar o primeiro socket com `restartRequired`; o GOUTY abre outro automaticamente para terminar a autenticação.
- O QR exibido no mesmo celular não pode ser escaneado pela câmera daquele próprio aparelho; nesse cenário, use `npm run pair`.

## Requisitos e estabilidade Android

- Termux oficial atualizado, Node.js 20 ou superior, NPM e Git.
- Internet estável e data/hora automáticas no Android.
- Desative otimização/restrição de bateria para Termux, permita dados em segundo plano e evite encerrar o aplicativo.
- Não execute duas cópias do bot com a mesma pasta `data/`; o GOUTY agora usa `data/bot.pid` para bloquear inicializações duplicadas.

## Segurança e privacidade

- A sessão, credenciais, configurações e dados ficam em `data/`; nunca publique nem compartilhe essa pasta.
- O token de ligação ao painel fica em `config/agent.json`; não o compartilhe.
- `npm run pair:fresh` arquiva a sessão antiga, não a apaga definitivamente.
- O projeto usa Baileys, biblioteca não oficial e não afiliada à Meta/WhatsApp. Mudanças de protocolo ou políticas do WhatsApp podem afetar a conexão.
