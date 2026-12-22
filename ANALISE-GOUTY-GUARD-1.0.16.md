# GOUTY GUARD 1.0.16 — Correção do reconhecimento do proprietário no !banir

## Problema observado

O proprietário `+55 91 98144-8300` (`5591981448300`) recebeu a resposta de que `!banir` era exclusivo do dono do bot, embora esse número estivesse configurado corretamente.

## Causa identificada

O comando já tinha uma verificação de proprietário antes de executar a ação. Entretanto, o fluxo de mensagens de grupo comparava as identidades recebidas sem primeiro consultar o mapeamento LID→PN da sessão Baileys. Quando a mensagem chegava somente com `participant` em formato `@lid`, sem `participantPn`/telefone no evento ou nos metadados, a identidade não podia ser relacionada com segurança ao número configurado. O fluxo privado já tinha uma resolução LID→PN, mas ela não era aplicada às mensagens de grupo.

## Correção aplicada

1. Antes de validar qualquer comando de grupo, o bot tenta resolver cada identidade do remetente usando os campos PN/alternativos e o mapeamento LID→PN da sessão.
2. Foram incluídos os campos `senderPn`, `senderLid`, `participantPn` e `participantLid`, tanto no evento de mensagem quanto na identidade do participante.
3. O PN resolvido é acrescentado à identidade de autorização como JID padrão `@s.whatsapp.net`.
4. O identificador `@lid` nunca é interpretado pelos dígitos locais como se fosse um telefone. Se não houver PN confiável nem mapeamento, o bot mantém a recusa por segurança.
5. A regra de privilégio permanece estrita: apenas `5591981448300` pode executar `!banir`; um ADM diferente continua recebendo a mensagem de acesso negado.
6. Os demais comandos administrativos continuam sujeitos às permissões de ADM e às exigências normais do WhatsApp.

## Testes executados

- `npm run check`: passou na verificação de sintaxe JavaScript dos arquivos do projeto.
- `npm test`: passou no conjunto de testes automatizados existente e no novo teste de regressão de `!banir` via LID.
- Caso positivo: mensagem de `ownerLid` com PN resolvido pela sessão resultou em chamada `groupParticipantsUpdate(..., 'remove')` para o alvo e registro de banimento.
- Caso negativo: mensagem de outro administrador não executou remoção nem banimento e recebeu a mensagem de que o comando é exclusivo do dono.
- A configuração continua apontando para o único grupo `120363414837604154@g.us`.

## Limitação operacional

A correção depende de o WhatsApp/Baileys disponibilizar a associação PN→LID na sessão. Se o evento trouxer apenas um LID desconhecido e a sessão não tiver o mapeamento, não há como provar que ele pertence ao proprietário; nesse caso `!banir` permanece bloqueado em vez de liberar o comando a outra pessoa. O bot também precisa ser administrador do grupo para executar a remoção.

Os testes usam sockets simulados e comprovam a lógica local, mas não substituem a validação final com a sessão real conectada ao grupo.
