# GOUTY GUARD 1.0.17 — Criador do grupo autorizado ao comando !banir

## Regra aplicada

O comando manual `!banir` fica autorizado exclusivamente para:

1. O proprietário configurado do bot: `+55 91 98144-8300` (`5591981448300`).
2. O criador real do grupo autorizado, conforme os metadados consultados no WhatsApp.

Um administrador comum continua sem permissão de banimento. Os demais comandos e permissões de ADM não foram ampliados.

## Identificação do criador

A função consulta o `groupMetadata` atualizado e compara a identidade de quem enviou o comando com:

- `metadata.owner`: identificador principal do criador, que no Baileys 7.x pode ser um LID (`@lid`).
- `metadata.ownerPn`: identificador de telefone pareado ao criador, quando o WhatsApp disponibiliza esse campo.

A comparação aceita a correspondência exata por LID ou por PN. Assim, não depende exclusivamente do mapa LID→PN da sessão quando o `owner` já corresponde diretamente ao remetente. O criador também é considerado autorizado no fluxo geral de comandos administrativos; a execução do banimento ainda depende de o bot ser administrador e o WhatsApp aceitar a operação.

## Proteções mantidas

- `!banir` e o alias `!ban` são permitidos somente ao proprietário configurado ou criador do grupo.
- Outro administrador recebe uma negativa e nenhuma remoção é solicitada.
- `!enviarapk` continua reservado apenas ao proprietário configurado, não ao criador do grupo.
- A autorização de comandos privados continua exclusiva ao proprietário configurado.
- O bot continua fixado ao grupo `120363414837604154@g.us`.
- Nenhuma advertência ou reincidência gera banimento automático.

## Testes executados

- `npm run check`: aprovado.
- `npm test`: aprovado.
- Criador identificado por `metadata.owner` em formato LID, sem mapeamento LID→PN: comando autorizado e remoção simulada.
- Criador identificado pelo telefone `metadata.ownerPn` quando a mensagem chega em PN: comando autorizado e remoção simulada.
- Proprietário configurado pelo número e por LID→PN: continua autorizado.
- Administrador comum: negado, sem chamada à ação de remoção.
- Destino dos testes de banimento: somente `120363414837604154@g.us`.

## Limitação operacional

A identificação depende de o WhatsApp/Baileys devolver `owner` ou `ownerPn` nos metadados do grupo. Se ambos estiverem ausentes, desatualizados ou não corresponderem ao remetente, o bot nega `!banir` por segurança. O bot também precisa estar como administrador para remover a pessoa. Os testes usam socket simulado e não substituem a validação final com a sessão real conectada.

## Base técnica

A definição pública de `GroupMetadata` do Baileys documenta `owner` e `ownerPn`; o primeiro pode ser um identificador LID e o segundo o telefone correspondente.
