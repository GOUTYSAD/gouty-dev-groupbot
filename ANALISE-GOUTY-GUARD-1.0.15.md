# GOUTY GUARD 1.0.15 — Entrada brasileira e comunicação revisada

## Objetivo

Esta versão acrescenta uma regra de entrada por país ao grupo exclusivo e revisa as mensagens do bot para um tom mais cotidiano, informal e natural em português brasileiro.

## Regra de país

O bot valida o número normalizado em formato internacional: código do país `55`, DDD brasileiro válido e número nacional com 8 ou 9 dígitos. O sinal `+` não aparece no JID telefônico do WhatsApp, então o código normaliza o telefone para dígitos antes de conferir o DDI.

Quando o número informado é estrangeiro, não começa com `55`, tem DDD não reconhecido ou não corresponde ao formato brasileiro, o bot tenta remover a conta ao ser adicionada ao grupo. Quando a pessoa solicita entrada, o bot recusa o pedido. Em seguida, envia ao grupo o aviso: “Aqui não aceitamos spam ou números fora do Brasil. Só entra número brasileiro com DDI +55”.

## Limitação importante: LID sem número de telefone

O Baileys 7.x pode entregar participantes usando identificadores LID (`@lid`) em vez de JID de telefone. O bot procura `phoneNumber`, `participantPn`, `participantAlt` e o mapeamento LID→PN disponibilizado pela sessão. A documentação da biblioteca descreve os campos PN/LID e o mapeamento, que depende de uma associação conhecida na sessão. (ver [guia oficial de migração da Baileys 7.x](https://github.com/WhiskeySockets/docs/blob/main/migration/v7.mdx) e [documentação do mapeamento LID/PN](https://github.com/WhiskeySockets/baileys.wiki-site/blob/main/docs/migration/to-v7.0.0.md)).

Se o WhatsApp não fornecer o PN e o mapeamento não estiver disponível, o bot não consegue saber o país. Nessa situação registra o caso e não remove por suposição, para evitar expulsão errada de um membro brasileiro. Esse é o único caso em que a regra de país não consegue ser aplicada automaticamente.

## Mensagens revisadas

Foram revistas as mensagens de boas-vindas e despedida, menu, comandos de administração, modo dono, confirmação de ADM, proteção, avisos, flood, repetição, permissões, links, pedidos de entrada, alertas de blitz, respostas do GOUTY ALERTA e mensagens de controle privado. O vocabulário usa expressões comuns como “salve, família”, “chega junto”, “fechou” e “na moral” com moderação, sem imitar ou caricaturar comunidades.

## Regras preservadas

- Grupo autorizado: `120363414837604154@g.us`, fixado no código.
- Proprietário configurado: `5591981448300` (exibição nacional `91981448300`).
- Mensagens de ADMs e proprietário não geram ações de moderação nem alertas de blitz.
- Informe afirmativo de blitz de membro comum marca todos os ADMs e o dono; pergunta marca somente o dono.
- Repetições de perguntas e informes de blitz não geram advertência por anti-flood/anti-repetição.
- Fotos, vídeos, áudios, documentos, figurinhas, contatos, enquetes, localizações, Status, visualização única e encaminhamentos ficam liberados.
- Anti-link, anti-convite e proteção leve contra spam comum permanecem ativos.
- Advertência não causa expulsão/banimento automático; `!banir` permanece restrito ao dono.

## Verificações executadas

- `npm run check`: verificação de sintaxe de todos os arquivos JS listados no projeto.
- `npm run selftest`: testes simulados de entrada com número estrangeiro, número brasileiro, DDD inválido, LID com PN associado, LID sem PN verificável, pedido de entrada estrangeiro, permissões, proteção de mídia, avisos e regras anteriores.

Os testes usam sockets simulados; não substituem validação conectada ao WhatsApp real.
