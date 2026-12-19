# Histórico de versões — GOUTY BOT V1

## 1.0.2 — Português simples

- Menu principal reescrito em português do Brasil.
- Comandos recomendados simplificados e padronizados em português.
- Adicionados atalhos curtos: `!tirar`, `!aviso`, `!calar`, `!liberar`, `!zeraravisos`, `!convite`, `!novolink`, `!definir-regras`, `!estado`, `!grupo` e outros.
- Proteções agora aceitam `ligar` e `desligar`, além das opções antigas `on/off`.
- Mantidos os comandos anteriores para não quebrar o uso existente.
- Criados atalhos de manutenção em português: `npm run parear`, `npm run iniciar`, `npm run diagnostico`, `npm run verificar` e `npm run testar`.
- Textos do pareamento e do terminal padronizados em português.


## 1.0.1 — Reconhecimento ADM e comandos rápidos

- Corrigida a identificação de administradores usando JID, LID e JID alternativo/número de telefone.
- Removida a dependência exclusiva de `key.participant`; agora são considerados os campos alternativos presentes no evento.
- Metadados do grupo são atualizados antes de executar comandos para evitar cargos antigos em cache.
- Comandos enviados pelo próprio número conectado podem ser processados; mensagens comuns do próprio bot continuam ignoradas.
- Criado `!adm` para mostrar se quem enviou e o próprio bot foram reconhecidos como administradores.
- Adicionados atalhos curtos em português e inglês e menu de comandos simplificado.
- Mantidos os comandos antigos como aliases compatíveis.
- Incluídos testes de regressão para ADM por LID/PN, comandos do próprio número e bloqueio de membros comuns.


## 1.0.0 — GOUTY BOT V1

- Substituição da identidade e organização do bot anterior por GOUTY BOT V1.
- Administração de participantes: adicionar, remover, banir, desbanir, promover e rebaixar.
- Pedidos de entrada: listar, aprovar, recusar e ativar aprovação de entrada.
- Configuração de grupo: abrir/fechar, nome, descrição, link, revogar convite, mensagens temporárias e modo de adição de participantes.
- Moderação: advertências, histórico, limite de advertências, silenciamento temporário e remoção automática.
- Proteções: links, convites, flood, repetição, palavras, mídia e excesso de menções.
- Boas-vindas, despedida, regras, marcação de participantes, limpeza das mensagens recentes e controle por grupo.
- Persistência de dados local, backups de sessão, bloqueio de processo duplicado e agente HTTPS opcional para o painel GOUTY DEV.
- Sessão Baileys com SQLite nativo do Node e migração verificada das sessões multi-arquivo antigas.
- Diagnóstico local e testes de funcionalidades administrativas sem depender de uma conexão real do WhatsApp.
