# GOUTY GUARD 1.0.14 — Mídias sempre liberadas e conversas sobre blitz sem punição por repetição

## Objetivo

Ajustar o grupo exclusivo `120363414837604154@g.us` para manter conversas operacionais sem excesso de punições: mensagens repetidas de informe/pergunta sobre blitz não devem gerar advertência por anti-repetição ou anti-flood, e nenhum tipo de mídia deve ser bloqueado.

## Diagnóstico

A versão anterior já liberava anti-mídia e anti-encaminhado, e tinha exceção anti-repetição/anti-flood para textos detectados como blitz. Porém, ainda havia controles opcionais para Status no grupo, enquetes, cartões de contato, figurinhas e visualização única. Esses controles podiam ser reativados por comandos, painel ou dados antigos, contrariando a política solicitada de liberar toda mídia.

## Alterações

- Fixados como `false`: `antiMedia`, `antiForward`, `antiStatus`, `antiPoll`, `antiContact`, `antiSticker` e `antiViewOnce`.
- A política é forçada ao carregar `bot.json`, ao ler e atualizar as configurações do grupo e ao carregar/salvar pelo painel. Banco antigo, comandos antigos e API não conseguem reativar esses filtros.
- Removidas do menu e da interface do painel as opções de bloquear Status, enquetes, contatos, figurinhas e visualização única. Comandos antigos devolvem aviso claro de que o recurso foi removido.
- Fotos, vídeos, áudios, documentos, figurinhas, contatos, enquetes, localizações, Status, visualização única e encaminhamentos são preservados; esses payloads não geram exclusões nem advertências pelos filtros de mídia.
- Anti-flood passa a contar apenas mensagens textuais; payloads sem texto não são contados. Mídias e encaminhamentos continuam excluídos das regras de repetição/flood.
- Informes e perguntas identificados sobre blitz/fiscalização continuam fora de anti-repetição e anti-flood, mesmo quando repetidos em sequência.
- Anti-link e anti-convite continuam ativos, inclusive em legendas de mídia. Se uma legenda trouxer link proibido, o anti-link ainda poderá apagar essa mensagem e advertir o membro; a mídia sem link proibido permanece liberada.

## Verificações incluídas

- Migração de banco legado com todos os filtros de mídia ligados: a leitura força todos a desligados.
- Tentativas de reativar filtros no banco, comandos e API do painel são recusadas/ignoradas.
- Testes para imagem, vídeo, áudio, documento, figurinha, contato, lista de contatos, enquete, visualização única, vídeo PTV, encaminhamento, Status do grupo e menção de Status: nenhum é apagado ou advertido por tipo de mídia.
- Testes já existentes de informes e perguntas sobre blitz repetidos continuam garantindo ausência de advertência por anti-repetição/flood.
- Teste de flood para mensagens de texto comuns fora do assunto blitz permanece ativo.
- Teste de anti-link em legenda continua ativo.

## Política final

O GOUTY GUARD deve ser seguro sem ser excessivamente rígido: mantém anti-link, anti-convite, anti-flood de texto comum e anti-repetição de texto comum. Não bloqueia nenhum tipo de mídia ou encaminhamento. Repetições de informes/perguntas sobre blitz não resultam em advertência. ADMs e proprietário permanecem isentos. Banimento automático continua inexistente; o banimento manual segue exclusivo do proprietário configurado.

## Limite da validação

Os testes do pacote verificam as funções simuladas da aplicação. Eles não substituem uma validação com a sessão do WhatsApp conectada ao grupo real.
