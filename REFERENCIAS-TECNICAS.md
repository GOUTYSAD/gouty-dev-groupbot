# Referências técnicas — GOUTY BOT V1

Este arquivo registra os projetos consultados para comparar arquitetura, instalação, licenças e cobertura de administração de grupos. Eles foram usados como referência de pesquisa e matriz de funcionalidades; o GOUTY BOT V1 deste pacote é uma implementação própria/adaptação sobre a estrutura GOUTY já existente. Não foram copiados arquivos inteiros desses projetos para o pacote.

## Projetos comparados

- **Leo-Shiba/mod-bot** — https://github.com/Leo-Shiba/mod-bot — referência de instalação Termux, comandos de moderação e interface de comandos para grupos. O repositório declara licença MIT.
- **martinsuii/wa-bot** — https://github.com/martinsuii/wa-bot — referência de avisos, banimentos/silenciamentos persistentes, anti-spam e regras por grupo. O repositório declara licença MIT.
- **overtunned/Wa-guard** — https://github.com/overtunned/Wa-guard — referência de anti-link, palavras proibidas e controles de proteção. O repositório declara licença MIT.
- **shellhaki/asena** — https://github.com/shellhaki/asena — referência adicional de organização de recursos e comandos; sua stack atual exige Bun, portanto não foi adotada como runtime do Termux.

## Motor WhatsApp

- **Baileys** — https://github.com/WhiskeySockets/Baileys — biblioteca não oficial que fornece conexão, eventos e métodos de gestão de grupos. O GOUTY BOT V1 usa a versão 7.2.4 fixada no `package.json`.
- **Documentação de produção** — https://baileys.wiki/docs/production/ — recomenda armazenamento transacional para sessão em produção e documenta o uso de SQLite.
- **Documentação de instalação** — https://baileys.wiki/docs/installation/ — requisito de Node e disponibilidade de `node:sqlite` no Termux.

## Decisões de arquitetura

1. Manter a sessão no Termux/VPS; nunca enviar as credenciais do WhatsApp ao painel Plesk.
2. Usar SQLite nativo do Node para sessão no Android, evitando dependência de módulos nativos externos que podem falhar ao compilar no Termux.
3. Preservar a sessão antiga antes de migrar ou iniciar novo pareamento.
4. Usar cache de metadados do grupo e invalidá-lo após eventos de participantes para reduzir consultas repetidas.
5. Começar com proteções automáticas desligadas por grupo e exigir que administradores ativem explicitamente cada regra.
6. Validar privilégios antes de aplicar ações administrativas e proteger o proprietário, criador do grupo, administradores e a própria conta do bot.
7. Integrar o painel por HTTPS de saída, sem expor portas do celular.

## Aviso

O GOUTY BOT V1 não é afiliado à Meta/WhatsApp. Baileys é uma interface não oficial do WhatsApp Web. O funcionamento e as ações administrativas dependem das permissões, versão e disponibilidade do serviço WhatsApp na conta usada.
