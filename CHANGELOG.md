# GOUTY GUARD 1.0.19

- Substituída a configuração manual da chave global do GOUTY ALERTA por pareamento de oito caracteres, válido por 10 minutos e de uso único.
- Adicionado `npm run vincular-alerta -- --code CODIGO`: o Termux recebe e salva automaticamente uma credencial exclusiva no `.env`.
- O painel do GOUTY ALERTA lista os terminais vinculados e permite revogar cada credencial.
- Mantida compatibilidade temporária com a chave global antiga para instalações anteriores.

## 1.0.18 — Consulta de blitz por pergunta + API compartilhada

- Mensagens interrogativas como “onde tem blitz?” consultam a rota privada `bot.alertas` do GOUTY ALERTA.
- A resposta é uma lista curta dos informes de blitz ativos, ordenada pelos mais recentes, ou filtrada pelo local citado quando reconhecido.
- A lista inclui endereço/referência, idade do informe e confirmações; não apresenta autor nem dados privados.
- A resposta inclui o link de instalação do aplicativo e o convite do grupo da comunidade.
- A consulta usa a mesma base SQLite do GOUTY ALERTA; não cria uma segunda lista de ocorrências.
- Mantida a regra: ADM/dono não dispara alertas; pergunta de membro marca somente o dono e não gera advertência por repetição/flood.
- Implementada inicialmente a rota protegida `POST api.php?p=bot.alertas` no GOUTY ALERTA 3.27.81; a versão 1.0.19 acrescenta o pareamento curto e as credenciais individuais.

## 1.0.17 — Criador do grupo autorizado ao !banir

- O comando manual `!banir` agora aceita somente duas identidades: o proprietário configurado `+55 91 98144-8300` e o criador real do grupo.
- A identificação do criador usa os metadados atuais de `groupMetadata`: `owner` (LID/JID do criador) e `ownerPn` (telefone pareado, quando disponível).
- O criador pode ser reconhecido pelo LID diretamente, sem depender de um mapeamento PN/LID na sessão.
- A identificação de administrador continua separada: ser ADM comum não concede `!banir`.
- O caminho de autorização continua fechado por padrão: se o WhatsApp não informar `owner`/`ownerPn` ou a identidade não corresponder, o comando é recusado.
- Testes de regressão cobrem criador via `owner` LID, via `ownerPn`, proprietário configurado, outro administrador negado e execução limitada ao grupo exclusivo.

## 1.0.16 — Reconhecimento do dono no comando !banir por PN/LID

- Corrigida a autorização do `!banir` no grupo: antes de validar o comando, o bot agora tenta resolver os identificadores `@lid` do remetente para o JID de telefone usando o mapeamento PN/LID da sessão Baileys.
- Acrescentados os campos alternativos `senderPn`, `senderLid`, `participantPn` e `participantLid` ao conjunto de identidades recebidas.
- A comparação do proprietário reconhece PN em formato internacional e nacional quando o WhatsApp expõe o número em campo alternativo sem sufixo JID. Um LID nunca é interpretado pelos seus dígitos como telefone.
- `!banir` continua exclusivo do proprietário configurado `+55 91 98144-8300` (`5591981448300`). Outros administradores continuam sem permissão para banir.
- Incluído teste de regressão de ponta a ponta: dono que chega somente como `@lid` e tem PN resolvido pela sessão consegue banir; administrador diferente recebe a negativa e nenhuma remoção acontece.
- Testes executados com socket simulado; a confirmação final depende do WhatsApp conectado e do bot ter permissão de administrador no grupo.

## 1.0.15 — Entrada só para números brasileiros e mensagens mais naturais

- Ao entrar ou pedir entrada, o número é conferido pelo DDI +55, DDD brasileiro válido e formato de telefone nacional.
- Números estrangeiros ou fora do padrão brasileiro são removidos do grupo ou têm o pedido de entrada recusado.
- O grupo recebe o aviso: “Aqui não aceitamos spam ou números fora do Brasil. Só entra número brasileiro com DDI +55”.
- Quando o WhatsApp entrega apenas um identificador LID, o bot usa `phoneNumber`, `participantPn` ou o mapeamento PN disponível na sessão. Se o telefone continuar indisponível, não expulsa por suposição: registra a limitação para evitar remover participante brasileiro por engano.
- Mensagens de comandos, advertências, alertas de blitz, boas-vindas, despedidas e GOUTY ALERTA foram revisadas para um tom brasileiro mais solto e natural, sem exagerar nas gírias.
- Mantidas as regras anteriores: grupo exclusivo, administradores/dono isentos, mídia e encaminhados liberados, informes/perguntas de blitz fora do anti-flood e anti-repetição, e sem banimento automático.

## 1.0.14 — Todas as mídias liberadas; sem punição por repetição de informes/perguntas de blitz

- Fixados como permanentemente desligados anti-mídia, anti-encaminhado, anti-status, anti-enquete, anti-contato, anti-figurinha e anti-visualização única.
- Fotos, vídeos, áudios, documentos, figurinhas, cartões de contato, enquetes, localizações, Status e encaminhamentos são preservados, sem exclusão nem advertência por esses filtros.
- Configurações antigas, comandos, API e painel não conseguem reativar esses filtros. As opções removidas deixam de aparecer no menu e no painel.
- O anti-flood passa a contar somente mensagens de texto; payloads não textuais e mensagens encaminhadas não são contados.
- Informes e perguntas textuais relacionados a blitz continuam isentos de anti-repetição e anti-flood mesmo se repetidos em sequência.
- Anti-link e anti-convite permanecem ativos, inclusive em legendas. Um link não autorizado em legenda pode continuar causando remoção/advertência; a mídia sem link proibido é liberada.
- Testes ampliados para fotos, vídeos, áudios, documentos, figurinhas, contatos, enquetes, visualização única, Status e encaminhamentos, além de tentativas de reativação por configuração/command/painel.

## 1.0.13 — Conversas repetidas sobre blitz sem advertência

- Informes afirmativos e perguntas sobre blitz/fiscalização ficam fora das regras de anti-repetição e anti-flood, mesmo quando o mesmo membro envia várias mensagens em sequência.
- O bot mantém as mensagens originais e não aplica advertência por repetição ou volume de mensagens relacionadas a blitz.
- A exceção é específica ao conteúdo detectado como blitz; anti-link e anti-convite continuam funcionando normalmente, inclusive na mesma mensagem.
- Conteúdo comum fora do tema blitz continua sujeito ao anti-repeat e anti-flood, conforme as configurações do grupo.
- Adicionados testes de regressão para nove informes e nove perguntas repetidos sem punição, preservando o teste de flood em mensagens comuns.

## 1.0.12 — Alertas de blitz conforme o autor e o tipo de mensagem

- Mensagens comuns enviadas por administradores, dono do grupo ou proprietário configurado são ignoradas pelo fluxo de alertas de blitz: não geram marcação nem consulta de localização.
- Informe afirmativo de membro comum marca todos os administradores reconhecidos e o proprietário configurado.
- Pergunta sobre blitz/fiscalização marca somente o proprietário configurado `91981448300` (normalizado como `5591981448300` no JID PN).
- Perguntas são identificadas por `?` e por expressões interrogativas comuns sem pontuação, como “alguém sabe se”, “será que”, “onde tem” e “vai ter”.
- A mesma regra de destinatários se aplica às localizações de membros comuns; localização sem texto é tratada como informe.
- Adicionados testes de regressão para ADM enviando texto/localização, informe afirmativo marcando todos e pergunta marcando apenas o dono.

## 1.0.11 — Escopo exclusivo de grupo

- Fixa o destino do bot em `120363414837604154@g.us` (`targetGroupId` em `config/bot.json`).
- Ignora mensagens, atualizações de participantes e pedidos de entrada de qualquer outro grupo antes de iniciar a moderação.
- Bloqueia comandos e ações do painel quando o ID de destino não corresponde ao grupo fixo.
- Remove a enumeração de grupos conectados no controle privado; `!grupos` e `!grupo` apenas confirmam o grupo autorizado.
- Impede trocar ou limpar o grupo selecionado, inclusive quando a base `data/gouty.json` vem de versão anterior.
- Mantém o controle privado do proprietário, mas limita toda ação remota ao grupo fixo.
- Inclui teste de regressão que confirma que outro grupo não gera resposta, moderação, tratamento de eventos nem ação administrativa.

## 1.0.10 — Perfil de blitz fixo, marcação individual e proteção de cargos
- Anti-mídia e anti-encaminhado deixam de ser apenas opções desligadas: foram removidos do perfil de blitz e não podem ser religados por comando, banco antigo, painel ou API de controle.
- Fotos, vídeos, encaminhamentos e localizações ficam sempre liberados. Localização sempre é preservada e nunca gera advertência. Fotos/vídeos/documentos e encaminhamentos também ficam fora da contagem anti-flood/anti-repetição; links em legendas continuam sujeitos ao anti-link.
- Corrigida a exceção de ADM na automoderação, incluindo a identificação de participante por LID/PN e os campos `admin`, `superadmin`, `isAdmin`, `isSuperAdmin`, `owner` e `ownerPn` do metadata Baileys.
- `!admins` lista administradores reconhecidos; `!modo-dono` informa a proteção do proprietário e dos administradores. O proprietário configurado e todos os ADM são isentos das punições automáticas.
- Mensagens e legendas com termos relacionados a blitz/fiscalização geram um aviso separado com marcação visível (`@`) de todos os administradores e do proprietário configurado presente no grupo. Cada mensagem distinta gera seu próprio aviso.
- O alerta de blitz não é uma exceção ao anti-link: se a mensagem também contiver link proibido, a equipe é avisada e o link continua sendo apagado/advertido.
- Cada localização compartilhada também marca a equipe; a consulta de alertas públicos do GOUTY ALERTA segue opcional por grupo e limitada a 10 km.
- A detecção de informes é textual (mensagem/legenda), não análise visual: fotos sem legenda são aceitas, mas o bot não consegue identificar sozinho o que aparece na imagem.
- Painel GOUTY DEV 1.4.1 passa a refletir o perfil: esconde anti-mídia/anti-encaminhado e mantém advertência como única ação automática.
- Testes ampliados para sequência de fotos/encaminhamentos sem advertência por flood/repetição, anti-link em legenda de foto, alerta de cada informe, anti-link com texto de blitz, proteção de ADM/dono via LID, e bloqueio de reativação pelo painel/API.

## 1.0.9 — Modo Dono, ADM protegido e informes de blitz
- Corrigido o motivo das advertências indevidas: a automoderação agora reconhece e isenta todos os administradores do grupo, não apenas o proprietário configurado.
- Fortalecida a detecção de cargos com `admin`, `superadmin`, `isAdmin`, `isSuperAdmin`, LID/PN e os campos de proprietário do metadata Baileys.
- Adicionado `!admins`/`!adms` para listar administradores e `!modo-dono` para mostrar o estado da proteção de proprietário/ADM.
- Anti-mídia, anti-encaminhado e filtros secundários passam a ficar desligados por padrão; anti-link, anti-convite, anti-flood e anti-repetição permanecem ligados.
- Grupos existentes recebem uma migração única de configuração (versão 2): mídia, encaminhamentos, palavras, menções, Status, enquete, contatos, figurinhas e visualização única são desligados por padrão.
- Fotos, vídeos, mensagens encaminhadas e localizações são aceitos; localização nunca é apagada ou advertida, mesmo que anti-mídia seja ligado manualmente.
- Mensagens e legendas com termos de blitz/fiscalização/PRF/DETRAN são preservadas e geram uma notificação para os administradores verificarem. O bot não afirma que a blitz é verdadeira.
- Localizações compartilhadas também marcam os administradores para conferência e continuam podendo consultar o GOUTY ALERTA (raio de 10 km).
- A política de punição continua restrita a advertências automáticas. `!banir` continua manual e exclusivo do proprietário configurado.
- Incluídos testes para isenção de ADM, mídia e encaminhamento, localização com anti-mídia ligado, alertas de blitz e migração das proteções padrão.

# GOUTY GUARD — Histórico de versões

## 1.0.8 — GOUTY GUARD: proteção padrão e advertência manual
- Rebatizado o bot como GOUTY GUARD.
- Ativadas por padrão as proteções de segurança em grupos novos e migrados.
- Reforçada a detecção do anti-link para links completos, www, domínios sem protocolo e convites.
- Outros administradores também ficam sujeitos às proteções automáticas de links.
- Automoderação limitada a advertências: nenhuma expulsão ou banimento ocorre por acúmulo de avisos.
- Comando !banir reservado ao proprietário configurado.
- Grupos permanecem armados enquanto o bot aguarda privilégio de administrador; a proteção retoma automaticamente quando promovido.
- Adicionados testes para os formatos de link, administradores, reincidência e banimento somente pelo proprietário.

## 1.0.7 — Correção do controle privado (PV)
- Corrigida a identificação do proprietário em mensagens privadas com LID, considerando `senderPn`, `remoteJidAlt` e campos PN/LID alternativos do Baileys 7.x.
- Adicionado fallback para resolver `@lid` pela tabela de mapeamento da sessão Baileys quando disponível.
- Respostas privadas passam a priorizar o JID de telefone conhecido, mantendo o LID como fallback.
- `!grupo N` atualiza automaticamente a lista quando o catálogo em memória está vazio após uma reinicialização.
- Incluídos testes de regressão para PV com LID, `senderPn` e mapeamento PN/LID.

## 1.0.5 — Novas proteções de grupo
- Adicionado anti-status para apagar Status publicados dentro do grupo e tratar avisos de menção ao grupo em Status pessoal, com limitação documentada: o bot não impede nem apaga o Status pessoal original.
- Adicionados anti-enquete, anti-contato, anti-figurinha, anti-encaminhado e anti-visualização única.
- Novos controles disponíveis por comando, configuração padrão e painel GOUTY DEV.
- Status do bot agora calcula dinamicamente a quantidade de proteções.
- Testes automatizados ampliados para as novas proteções.


## 1.0.4 — Integração protegida com GOUTY ALERTA
- Adicionada rota exclusiva somente leitura `bot.alertas` no GOUTY ALERTA.
- Substituída a integração visitante da versão 1.0.3 por autenticação própria com chave privada de leitura.
- Consulta fixa de alertas públicos em 10 km, sem retornar SOS, telefones, autores ou usuários próximos.
- Bot passou a usar chave privada compartilhada por HTTPS, sem criar conta visitante nem usar sincronização geral.
- Adicionados testes simulados para autenticação, validação de coordenadas, raio e formatação da resposta.

# Histórico de versões — GOUTY GUARD

## 1.0.3 — Integração com GOUTY ALERTA

- Ao receber localização estática ou ao vivo em um grupo, consulta alertas ativos em até 10 km.
- Lista alertas por proximidade, com tipo, distância, endereço, horário e confirmações.
- Inclui `!alertas`, `!alertas ligar` e `!alertas desligar` para controle por grupo.
- Usa o endpoint real `api.php?p=join`, `api.php?p=me` e `api.php?p=sync` do GOUTY ALERTA.
- Cria uma sessão visitante única e guarda o token localmente com permissão 600.
- Desativa explicitamente o compartilhamento de posição da conta visitante e consulta com `gps:false` e `share:false`.
- Não retransmite os dados de veículos próximos nem telefones de alertas SOS.
- Adiciona controle de frequência para evitar consultas e respostas duplicadas em localizações repetidas/ao vivo.
- Se a API falhar, informa o erro em vez de afirmar que não há alertas.
- Testes simulados cobrem autenticação de visitante, raio, resposta, privacidade e acionamento por localização.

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


## 1.0.0 — GOUTY GUARD

- Substituição da identidade e organização do bot anterior por GOUTY GUARD.
- Administração de participantes: adicionar, remover, banir, desbanir, promover e rebaixar.
- Pedidos de entrada: listar, aprovar, recusar e ativar aprovação de entrada.
- Configuração de grupo: abrir/fechar, nome, descrição, link, revogar convite, mensagens temporárias e modo de adição de participantes.
- Moderação: advertências, histórico, limite de advertências, silenciamento temporário e remoção automática.
- Proteções: links, convites, flood, repetição, palavras, mídia e excesso de menções.
- Boas-vindas, despedida, regras, marcação de participantes, limpeza das mensagens recentes e controle por grupo.
- Persistência de dados local, backups de sessão, bloqueio de processo duplicado e agente HTTPS opcional para o painel GOUTY DEV.
- Sessão Baileys com SQLite nativo do Node e migração verificada das sessões multi-arquivo antigas.
- Diagnóstico local e testes de funcionalidades administrativas sem depender de uma conexão real do WhatsApp.


## 1.0.6 — Divulgação do APK e controle pelo PV

- Inclui o APK GOUTY ALERTA 1.0.32 no pacote do bot.
- Adiciona `!enviarapk`, envio do documento e menção dos participantes em lotes.
- Adiciona controle privado do proprietário: `!grupos`, `!grupo N`, `!sairgrupo` e comandos administrativos normais pelo PV.
- Autoriza o proprietário +55 91 98144-8300 independentemente do número conectado ao bot.
- Persiste o grupo selecionado entre reinicializações.
