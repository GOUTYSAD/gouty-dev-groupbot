import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.GOUTY_SELFTEST = '1';
process.env.GOUTY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gouty-bot-v1-test-'));
const store = await import('../src/store.js');
const {
  initStore, getStore, getGroupConfig, updateGroupConfig, addStrike, getStrikes,
  clearStrikes, addBan, removeBan, getBans, isBanned, setMute, removeMute, getMute,
  TARGET_GROUP_ID, isTargetGroup
} = store;
const moderation = await import('../src/moderation.js');
const { getMessageText, matchesOwner, matchesGroupCreator, performGroupAction, handleGroupMessage, handleOwnerPrivateMessage, handleGroupParticipantsUpdate, handleGroupJoinRequest, getCachedGroupMetadata, extractSharedLocation, configureGoutyAlertaClient, isBlitzReport, isBlitzQuestion, extractBlitzSearchLocation, isBrazilianPhoneNumber } = moderation;
const { GoutyAlertaClient, formatNearbyAlerts, formatRecentBlitz, GOUTY_ALERTA_GROUP_URL } = await import('../src/gouty-alerta.js');
// Simulate an older database: core text/link filters stay on while every
// media, status and forwarding restriction is forced off for the blitz profile.
const legacyGroupId = '120363000000000099@g.us';
fs.mkdirSync(process.env.GOUTY_DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(process.env.GOUTY_DATA_DIR, 'gouty.json'), JSON.stringify({
  version: 3,
  settings: { moderationDefaultsVersion: 1, ownerSelectedGroup: legacyGroupId },
  groups: { [legacyGroupId]: { active: false, welcomeText: 'Bem-vindo(a), @membro! Leia as regras do grupo.', goodbyeText: 'Até mais, @membro!', rules: 'Respeite os participantes e os administradores. Não envie spam, links não autorizados ou conteúdo ofensivo.', features: { antiLink: false, antiMedia: true, antiForward: true, antiStatus: true, antiPoll: true, antiContact: true, antiSticker: true, antiViewOnce: true, antiWords: true } } },
  strikes: {}, bans: {}, mutes: {}, logs: []
}));
initStore();
assert.equal(getStore().settings.ownerSelectedGroup, TARGET_GROUP_ID, 'banco antigo não consegue redirecionar o destino exclusivo');
const migratedGroup = getGroupConfig(legacyGroupId);
assert.equal(migratedGroup.active, false, 'migração preserva grupo que já estava pausado');
assert.equal(migratedGroup.features.antiLink, true, 'migração mantém anti-link ligado');
assert.equal(migratedGroup.features.antiInvite, true, 'migração ativa anti-convite');
assert.equal(migratedGroup.features.antiFlood, true, 'migração ativa anti-flood');
assert.equal(migratedGroup.features.antiRepeat, true, 'migração ativa anti-repetição');
assert.equal(migratedGroup.features.antiMedia, false, 'migração desliga anti-mídia');
assert.equal(migratedGroup.features.antiForward, false, 'migração desliga anti-encaminhado');
for (const feature of ['antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce']) assert.equal(migratedGroup.features[feature], false, `migração desliga ${feature}`);
assert.equal(migratedGroup.features.antiWords, false, 'migração desliga filtro de palavras');
assert.equal(migratedGroup.welcomeText, 'Salve, @membro! Chega junto e fica à vontade, só respeita a rapaziada.', 'migração atualiza boas-vindas antigas sem mexer nas personalizadas');
assert.equal(migratedGroup.goodbyeText, 'Já foi, @membro. Se cuida!', 'migração atualiza despedida padrão antiga');
assert.ok(migratedGroup.rules.includes('Salve, família!'), 'migração atualiza regras padrão antigas');

const { classifyDisconnect, reconnectDelay, normalizePhone, isValidPhone } = await import('../src/connection-policy.js');
const reasons = { loggedOut: 401, restartRequired: 515, connectionReplaced: 440, badSession: 500, multideviceMismatch: 411, forbidden: 403 };
assert.equal(classifyDisconnect(reasons.loggedOut, reasons).retry, false);
assert.equal(classifyDisconnect(reasons.restartRequired, reasons).kind, 'restart_required');
assert.equal(classifyDisconnect(reasons.connectionReplaced, reasons).retry, false);
assert.equal(classifyDisconnect(408, reasons).retry, true);
assert.equal(reconnectDelay(0), 3000);
assert.equal(reconnectDelay(2), 12000);
assert.equal(reconnectDelay(0, 'restart_required'), 800);
assert.equal(normalizePhone('+55 (91) 99999-9999'), '5591999999999');
assert.equal(isValidPhone('5591999999999'), true);
assert.equal(isValidPhone('abc'), false);
assert.equal(isBrazilianPhoneNumber('+55 (91) 98144-8300'), true, 'aceita telefone brasileiro com DDI +55 e DDD válido');
assert.equal(isBrazilianPhoneNumber('5591981448300@s.whatsapp.net'), true, 'aceita o formato PN que o WhatsApp entrega sem o sinal de +');
assert.equal(isBrazilianPhoneNumber('14155552671@s.whatsapp.net'), false, 'rejeita telefone com DDI estrangeiro');
assert.equal(isBrazilianPhoneNumber('5590181448300'), false, 'rejeita DDD que não existe no Brasil');
assert.equal(isBrazilianPhoneNumber('91981448300'), false, 'não aceita número nacional sem DDI +55');
assert.equal(isBrazilianPhoneNumber('123456789012345@lid'), false, 'nunca interpreta dígitos de LID como número de telefone');

const OWNER = '5591981448300';
assert.equal(getStore().settings.ownerNumber, OWNER, 'proprietário é configurado na distribuição solicitada');
assert.equal(TARGET_GROUP_ID, '120363414837604154@g.us', 'o destino exclusivo corresponde exatamente ao grupo solicitado');
assert.equal(isTargetGroup(TARGET_GROUP_ID), true);
assert.equal(isTargetGroup('120363000000000099@g.us'), false, 'nenhum outro grupo pertence ao escopo de produção');

const groupId = TARGET_GROUP_ID;
const config = getGroupConfig(groupId);
assert.equal(config.active, true, 'grupos já começam armados');
assert.equal(Object.entries(config.features).filter(([key, value]) => key !== 'goutyAlerts' && value).length, 4, 'somente as quatro proteções essenciais começam ligadas');
assert.equal(config.features.antiLink, true, 'anti-link vem ligado por padrão');
assert.equal(config.features.antiMedia, false, 'anti-mídia fica desligado por padrão');
assert.equal(config.features.antiForward, false, 'anti-encaminhado fica desligado por padrão');
for (const feature of ['antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce']) assert.equal(config.features[feature], false, `${feature} fica desligado por padrão`);
assert.equal(config.features.antiWords, false, 'filtro de palavras fica desligado para evitar falsos positivos em informes de blitz');
assert.equal(isBlitzReport('Blitz na avenida Independência'), true);
assert.equal(isBlitzReport('PRF fazendo fiscalização de trânsito'), true);
assert.equal(isBlitzReport('bom dia, pessoal'), false);
assert.equal(isBlitzQuestion('Alguém sabe se tem blitz perto da avenida'), true, 'pergunta é identificada mesmo sem ponto de interrogação');
assert.equal(isBlitzQuestion('Pessoal, blitz na avenida Independência'), false, 'informe afirmativo não é classificado como pergunta');
assert.equal(isBlitzQuestion('Tem blitz na avenida?'), true, 'interrogação direciona o alerta somente ao dono');
assert.equal(config.strikeAction, 'warn', 'a configuração padrão é somente advertir');
assert.equal(config.features.goutyAlerts, true, 'consulta de alertas por localização fica ligada por padrão');
updateGroupConfig(groupId, { active: true, features: { antiLink: true, antiFlood: true } });
assert.equal(getGroupConfig(groupId).features.antiLink, true);
updateGroupConfig(groupId, { features: { antiMedia: true, antiForward: true, antiStatus: true, antiPoll: true, antiContact: true, antiSticker: true, antiViewOnce: true } });
for (const feature of ['antiMedia', 'antiForward', 'antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce']) assert.equal(getGroupConfig(groupId).features[feature], false, `${feature} não pode ser reativado no perfil de blitz`);

// Integração protegida e somente leitura com a rota exclusiva do GOUTY ALERTA.
const alertaCalls = [];
const apiKey = 'a'.repeat(64);
const mockAlertaFetch = async (url, options) => {
  const route = new URL(url).searchParams.get('p');
  const body = JSON.parse(options.body || '{}');
  alertaCalls.push({ route, headers: options.headers, body });
  const payload = { ok: true, radiusKm: 10, count: 1, alerts: [
    { id: 'alerta-1', t: 'blitz', lat: -1.455, lng: -48.49, ts: Date.now(), ex: Date.now() + 60_000, ok: 2, ad: 'Avenida de teste', distanceMeters: 20 }
  ] };
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
};
const alertaClientTest = new GoutyAlertaClient({ apiBase: 'https://alerta-teste.invalid/api.php', apiToken: apiKey, fetchImpl: mockAlertaFetch, minIntervalMs: 0 });
const alertaResult = await alertaClientTest.query(-1.455, -48.49, 10);
assert.equal(alertaCalls.length, 1, 'faz uma chamada direta à rota exclusiva');
assert.equal(alertaCalls[0].route, 'bot.alertas', 'usa a rota somente leitura do GOUTY ALERTA');
assert.equal(alertaCalls[0].headers['X-GA-BOT-TOKEN'], apiKey, 'envia a chave privada pelo cabeçalho HTTPS');
assert.deepEqual(alertaCalls[0].body, { lat: -1.455, lng: -48.49 }, 'envia somente a coordenada compartilhada');
assert.equal(alertaResult.count, 1, 'devolve somente alertas no raio');
assert.equal(alertaResult.alerts[0].distanceMeters, 20);
assert.equal(alertaResult.alerts[0].ad, 'Avenida de teste');
assert.ok(formatNearbyAlerts(alertaResult, 10).includes('Blitz') && formatNearbyAlerts(alertaResult, 10).includes('Avenida de teste'));
assert.ok(formatNearbyAlerts({ alerts: [] }).includes('não apareceu nenhum aviso público ativo'));
assert.ok(formatNearbyAlerts(alertaResult, 10).includes('https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW'), 'consulta por localização também divulga o app');
const recentBlitz = await alertaClientTest.queryRecentBlitz('Belém');
assert.equal(alertaCalls.at(-1).body.mode, 'recent_blitz', 'pergunta textual usa o modo de informes recentes de blitz');
assert.equal(alertaCalls.at(-1).body.search, 'Belém', 'passa somente o local extraído para filtrar');
assert.equal(recentBlitz.alerts[0].t, 'blitz');
const recentMessage = formatRecentBlitz(recentBlitz);
assert.ok(recentMessage.includes('Blitz') && recentMessage.includes('Avenida de teste'));
assert.ok(recentMessage.includes('https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW'));
assert.ok(recentMessage.includes(GOUTY_ALERTA_GROUP_URL), 'a resposta inclui o convite da comunidade');
assert.ok(formatRecentBlitz({ alerts: [] }).includes('Não apareceu nenhuma blitz ativa registrada'));
assert.equal(extractBlitzSearchLocation('Onde tem blitz na Avenida Augusto Montenegro agora?'), 'Avenida Augusto Montenegro');
assert.equal(extractBlitzSearchLocation('Alguém sabe se tem blitz?'), '');
const missingTokenClient = new GoutyAlertaClient({ apiBase: 'https://alerta-teste.invalid/api.php', apiToken: '', fetchImpl: mockAlertaFetch, minIntervalMs: 0 });
await assert.rejects(missingTokenClient.query(-1.455, -48.49, 10), /ainda não está vinculado ao GOUTY ALERTA/);
const badKeyClient = new GoutyAlertaClient({
  apiBase: 'https://alerta-teste.invalid/api.php', apiToken: apiKey, minIntervalMs: 0,
  fetchImpl: async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ code: 'bot_unauthorized', error: 'Chave inválida' }) })
});
await assert.rejects(badKeyClient.query(-1.455, -48.49, 10), /não está vinculado ou foi revogado/i);
await assert.rejects(alertaClientTest.query(999, 999, 10), /ler as coordenadas dessa localização/i);
await assert.rejects(alertaClientTest.query(-1.455, -48.49, 5), /raio fixo de 10 km/);

const member = '5511999999999@s.whatsapp.net';
assert.equal(addStrike(groupId, member, 'teste'), 1);
assert.equal(getStrikes(groupId, member).length, 1);
clearStrikes(groupId, member);
assert.equal(getStrikes(groupId, member).length, 0);

addBan(groupId, member, 'teste de ban');
assert.equal(isBanned(groupId, member), true);
assert.equal(Object.keys(getBans(groupId)).length, 1);
assert.equal(removeBan(groupId, member), true);
assert.equal(isBanned(groupId, member), false);

setMute(groupId, member, 60_000, 'teste');
assert.ok(getMute(groupId, member));
assert.equal(removeMute(groupId, member), true);
assert.equal(getMute(groupId, member), null);

assert.equal(getMessageText({ conversation: 'mensagem de grupo' }), 'mensagem de grupo');
assert.equal(getMessageText({ extendedTextMessage: { text: '!menu' } }), '!menu');
const ownerMetadata = { participants: [{ id: `${OWNER}@s.whatsapp.net`, phoneNumber: OWNER, admin: 'admin' }] };
assert.equal(matchesOwner(`${OWNER}@s.whatsapp.net`, ownerMetadata), true);
assert.equal(matchesOwner('91981448300@s.whatsapp.net', ownerMetadata), true, 'aceita o número nacional de 11 dígitos do proprietário');
const groupCreatorLidForUnit = '998800001111222233@lid';
const groupCreatorPnForUnit = '5511987654321@s.whatsapp.net';
const groupCreatorMetadataForUnit = { owner: groupCreatorLidForUnit, ownerPn: groupCreatorPnForUnit, participants: [] };
assert.equal(matchesGroupCreator(groupCreatorLidForUnit, groupCreatorMetadataForUnit), true, 'reconhece o criador pelo campo owner mesmo com identificador LID');
assert.equal(matchesGroupCreator(groupCreatorPnForUnit, groupCreatorMetadataForUnit), true, 'reconhece o criador pelo campo ownerPn quando o remetente chega em PN');
assert.equal(matchesGroupCreator('5511888777666@s.whatsapp.net', groupCreatorMetadataForUnit), false, 'não confunde outros administradores com o criador');

const botId = '5591888888888@s.whatsapp.net';
const target = '5511999999999@s.whatsapp.net';
const admin = '551188888888@s.whatsapp.net';
const actionCalls = [];
const mockSocket = {
  user: { id: botId },
  groupFetchAllParticipating: async () => ({ [groupId]: { id: groupId, subject: 'Grupo de teste', size: 4 } }),
  groupMetadata: async () => ({ subject: 'Grupo de teste', participants: [
    { id: botId, phoneNumber: '5591888888888', admin: 'admin' },
    { id: `${OWNER}@s.whatsapp.net`, phoneNumber: OWNER, admin: 'admin' },
    { id: target, phoneNumber: '5511999999999', admin: null },
    { id: admin, phoneNumber: '551188888', admin: 'admin' }
  ] }),
  sendMessage: async (...args) => actionCalls.push(['sendMessage', ...args]),
  groupParticipantsUpdate: async (...args) => actionCalls.push(['groupParticipantsUpdate', ...args]),
  groupSettingUpdate: async (...args) => actionCalls.push(['groupSettingUpdate', ...args]),
  groupUpdateSubject: async (...args) => actionCalls.push(['groupUpdateSubject', ...args]),
  groupUpdateDescription: async (...args) => actionCalls.push(['groupUpdateDescription', ...args]),
  groupInviteCode: async () => 'invite-code',
  groupRevokeInvite: async () => 'new-invite-code',
  groupRequestParticipantsList: async () => [{ jid: target, request_method: 'invite_link' }],
  groupRequestParticipantsUpdate: async (...args) => actionCalls.push(['groupRequestParticipantsUpdate', ...args]),
  groupJoinApprovalMode: async (...args) => actionCalls.push(['groupJoinApprovalMode', ...args]),
  groupToggleEphemeral: async (...args) => actionCalls.push(['groupToggleEphemeral', ...args]),
  groupMemberAddMode: async (...args) => actionCalls.push(['groupMemberAddMode', ...args])
};

// Explicitly verify that production scope checks reject all other groups.
const scopeTestGroup = '120363000000000098@g.us';
const callsBeforeScopeTest = actionCalls.length;
process.env.GOUTY_SELFTEST = '0';
await handleGroupMessage(mockSocket, { key: { remoteJid: scopeTestGroup, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: '!menu' } });
await handleGroupParticipantsUpdate(mockSocket, { id: scopeTestGroup, action: 'add', participants: [target] });
await handleGroupJoinRequest(mockSocket, { id: scopeTestGroup, participant: target });
await assert.rejects(performGroupAction(mockSocket, scopeTestGroup, 'getInvite', {}), /exclusivamente/i);
assert.equal(actionCalls.length, callsBeforeScopeTest, 'nenhuma mensagem/evento/ação sai ou é processada em grupo não autorizado');
process.env.GOUTY_SELFTEST = '1';

const actionGroup = '120363000000000002@g.us';
const warning = await performGroupAction(mockSocket, actionGroup, 'warn', { target, reason: 'Teste' });
assert.equal(warning.strikes, 1);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'kick', { target: `${OWNER}@s.whatsapp.net` }), /protegido/i);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'warn', { target: admin }), /administrador/i);
const promoteCallsBefore = actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === actionGroup && call[3] === 'promote').length;
await performGroupAction(mockSocket, actionGroup, 'promote', { target });
const promoteCallsAfter = actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === actionGroup && call[3] === 'promote').length;
assert.equal(promoteCallsAfter - promoteCallsBefore, 1, 'o painel promove uma única vez');
assert.equal(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === actionGroup && call[2][0] === target), true);
await performGroupAction(mockSocket, actionGroup, 'setFeature', { feature: 'antiLink', enabled: true });
assert.equal(getGroupConfig(actionGroup).features.antiLink, true);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'setFeature', { feature: 'antiMedia', enabled: true }), /removidos/i);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'setFeature', { feature: 'antiForward', enabled: true }), /removidos/i);
for (const feature of ['antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce']) {
  await assert.rejects(performGroupAction(mockSocket, actionGroup, 'setFeature', { feature, enabled: true }), /filtros de mídia/i);
}

const activationGroup = '120363000000000003@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: activationGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!ativarbot' }
});
assert.equal(getGroupConfig(activationGroup).active, true);
await handleGroupMessage(mockSocket, {
  key: { remoteJid: activationGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!desativarbot' }
});
assert.equal(getGroupConfig(activationGroup).active, false);


// O dono consegue selecionar um grupo e executar comandos diretamente no PV do bot.
const ownerPv = `${OWNER}@s.whatsapp.net`;
const privateMessage = (conversation, sender = ownerPv) => ({
  key: { remoteJid: sender, fromMe: false },
  message: { conversation }
});
await handleOwnerPrivateMessage(mockSocket, privateMessage('!grupos'));
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === ownerPv && String(call[2]?.text || '').includes('GRUPO FIXO DO GOUTY GUARD')), true, 'o dono recebe a lista de grupos no PV');
await handleOwnerPrivateMessage(mockSocket, privateMessage('!grupo 1'));
assert.equal(getStore().settings.ownerSelectedGroup, groupId, 'a seleção do grupo é salva');
const closeCallsBeforePv = actionCalls.filter(call => call[0] === 'groupSettingUpdate' && call[1] === groupId && call[2] === 'announcement').length;
await handleOwnerPrivateMessage(mockSocket, privateMessage('!fechar'));
const closeCallsAfterPv = actionCalls.filter(call => call[0] === 'groupSettingUpdate' && call[1] === groupId && call[2] === 'announcement').length;
assert.equal(closeCallsAfterPv - closeCallsBeforePv, 1, 'o comando enviado no PV fecha o grupo selecionado');

const unrelatedPrivate = '5511990000000@s.whatsapp.net';
const groupActionsBeforeUnauthorized = actionCalls.filter(call => call[0] === 'groupSettingUpdate').length;
assert.equal(await handleOwnerPrivateMessage(mockSocket, privateMessage('!abrir', unrelatedPrivate)), false, 'mensagens privadas de outros números são ignoradas');
assert.equal(actionCalls.filter(call => call[0] === 'groupSettingUpdate').length, groupActionsBeforeUnauthorized, 'usuário não autorizado não executa ações');

await handleOwnerPrivateMessage(mockSocket, privateMessage('!enviarapk'));
const apkSend = actionCalls.find(call => call[0] === 'sendMessage' && call[1] === groupId && call[2]?.document);
assert.ok(apkSend, 'o APK do GOUTY ALERTA é enviado ao grupo selecionado');
assert.equal(apkSend[2].mimetype, 'application/vnd.android.package-archive');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === groupId && Array.isArray(call[2]?.mentions) && call[2].mentions.length > 0), true, 'o bot envia menções aos participantes do grupo');

// O controle privado também reconhece PN/LID conforme os campos Baileys 7.x.
const ownerLid = '998877665544332211@lid';
const ownerPn = `${OWNER}@s.whatsapp.net`;
const lidPvCalls = [];
const lidPvSocket = {
  ...mockSocket,
  signalRepository: { lidMapping: { getPNForLID: async lid => lid === ownerLid ? ownerPn : null } },
  sendMessage: async (...args) => lidPvCalls.push(['sendMessage', ...args])
};
await handleOwnerPrivateMessage(lidPvSocket, {
  key: { remoteJid: ownerLid, fromMe: false },
  message: { conversation: '!grupos' }
});
assert.ok(lidPvCalls.some(call => call[0] === 'sendMessage' && call[1] === ownerPn && String(call[2]?.text || '').includes('GRUPO FIXO DO GOUTY GUARD')), 'PV com @lid resolve o proprietário e responde no PN quando a sessão conhece o mapeamento');

// senderPn é considerado mesmo quando remoteJidAlt e o mapeamento não vêm no evento.
const senderPnCalls = [];
const senderPnSocket = { ...mockSocket, sendMessage: async (...args) => senderPnCalls.push(['sendMessage', ...args]) };
await handleOwnerPrivateMessage(senderPnSocket, {
  key: { remoteJid: ownerLid, senderPn: ownerPn, fromMe: false },
  message: { conversation: '!menu' }
});
assert.ok(senderPnCalls.some(call => call[0] === 'sendMessage' && call[1] === ownerPn && String(call[2]?.text || '').includes('CONTROLE PRIVADO')), 'senderPn autoriza o proprietário e define o destino da resposta no PV');

const pvTestCalls = [];
const pvTestSocket = { ...mockSocket, sendMessage: async (...args) => pvTestCalls.push(['sendMessage', ...args]) };
await handleOwnerPrivateMessage(pvTestSocket, privateMessage('!teste-pv'));
assert.ok(pvTestCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('CONTROLE PRIVADO ATIVO')), '!teste-pv confirma ao dono que a autorização privada está ativa');

let targetMetadataFetches = 0;
const freshSelectionSocket = {
  ...mockSocket,
  groupFetchAllParticipating: async () => { throw new Error('Não deve enumerar outros grupos'); },
  groupMetadata: async requestedGroup => { targetMetadataFetches += 1; assert.equal(requestedGroup, TARGET_GROUP_ID); return { subject: 'Grupo exclusivo', participants: [] }; },
  sendMessage: async () => {}
};
await handleOwnerPrivateMessage(freshSelectionSocket, privateMessage('!grupo 1'));
assert.equal(targetMetadataFetches, 1, '!grupo 1 consulta somente o grupo fixo e nunca enumera outros grupos');
const otherGroupSelectionCalls = [];
await handleOwnerPrivateMessage({ ...freshSelectionSocket, sendMessage: async (...args) => otherGroupSelectionCalls.push(args) }, privateMessage('!grupo 120363000000000099@g.us'));
assert.ok(otherGroupSelectionCalls.some(call => String(call[1]?.text || '').includes('grupo não tá liberado')), 'o controle privado rejeita qualquer ID diferente do grupo fixo');

// A configuração da consulta de alertas não exige que o próprio bot seja ADM.
const alertaConfigGroup = '120363000000000020@g.us';
const nonAdminBotSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ subject: 'Grupo de alertas', participants: [
    { id: botId, phoneNumber: '5591888888888', admin: null },
    { id: `${OWNER}@s.whatsapp.net`, phoneNumber: OWNER, admin: 'admin' }
  ] })
};
await handleGroupMessage(nonAdminBotSocket, {
  key: { remoteJid: alertaConfigGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!alertas desligar' }
});
assert.equal(getGroupConfig(alertaConfigGroup).features.goutyAlerts, false, 'ADM consegue configurar alertas mesmo antes de promover o bot');

// Comandos principais em português simples e opções ligar/desligar.
const portugueseGroup = '120363000000000014@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-link ligar' }
});
assert.equal(getGroupConfig(portugueseGroup).features.antiLink, true, 'atalho anti-link liga a proteção');


// Anti-link detects URLs with protocol, www and bare domain names, including admins.
const strictLinkGroup = '120363000000000040@g.us';
updateGroupConfig(strictLinkGroup, { active: true, maxStrikes: 2, strikeAction: 'ban', features: { antiLink: true, antiInvite: true } });
const linkTexts = ['https://site-teste.example/path', 'www.site-teste.example/oferta', 'site-teste.example/sem-protocolo', 'chat.whatsapp.com/convite123'];
for (let index = 0; index < linkTexts.length; index += 1) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: strictLinkGroup, participant: index === 0 ? admin : target, id: `anti-link-${index}` },
    message: { conversation: `Confira ${linkTexts[index]}` }
  });
}
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === strictLinkGroup && call[2]?.delete?.id === 'anti-link-0'), false, 'administrador não tem mensagem apagada por anti-link');
assert.equal(getStrikes(strictLinkGroup, admin).length, 0, 'administrador não recebe advertência automática');
updateGroupConfig(strictLinkGroup, { features: { antiMedia: true, antiForward: true } });
await handleGroupMessage(mockSocket, {
  key: { remoteJid: strictLinkGroup, participant: admin, id: 'admin-photo-1' },
  message: { imageMessage: { caption: 'Foto da blitz', mimetype: 'image/jpeg' } }
});
await handleGroupMessage(mockSocket, {
  key: { remoteJid: strictLinkGroup, participant: admin, id: 'admin-forward-1' },
  message: { extendedTextMessage: { text: 'Informe encaminhado', contextInfo: { forwardingScore: 1, isForwarded: true } } }
});
assert.equal(getStrikes(strictLinkGroup, admin).length, 0, 'ADM não recebe advertência por mídia ou encaminhamento');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === strictLinkGroup && ['admin-photo-1','admin-forward-1'].includes(call[2]?.delete?.id)), false, 'mensagens de ADM permanecem no grupo');
assert.equal(getGroupConfig(strictLinkGroup).features.antiMedia, false, 'tentativa de ligar anti-mídia é ignorada');
assert.equal(getGroupConfig(strictLinkGroup).features.antiForward, false, 'tentativa de ligar anti-encaminhado é ignorada');
for (let index = 1; index < linkTexts.length; index += 1) {
  assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === strictLinkGroup && call[2]?.delete?.id === `anti-link-${index}`), `anti-link apaga o formato de link ${index + 1}`);
}
assert.equal(actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === strictLinkGroup && call[3] === 'remove').length, 0, 'mesmo com strikeAction legado ban, a automoderação nunca remove ou bane');
assert.equal(getStrikes(strictLinkGroup, target).length, 3, 'reincidência gera apenas advertências registradas');

// Baileys 7 can identify a participant by LID and expose the phone number as
// an alternate field. Owner/admin protection must work for either identity.
const lidOwner = '100000000000001@lid';
const lidAdmin = '100000000000002@lid';
const lidRoleGroup = '120363000000000045@g.us';
const lidRoleSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ subject: 'Grupo de teste LID', participants: [
    { id: botId, phoneNumber: '5591888888888', admin: 'admin' },
    { id: lidOwner, phoneNumber: OWNER, admin: 'admin' },
    { id: lidAdmin, phoneNumber: '5511888888888', admin: 'admin' },
    { id: target, phoneNumber: '5511999999999', admin: null }
  ] })
};
assert.equal(matchesOwner(lidOwner, { participants: [{ id: lidOwner, phoneNumber: OWNER, admin: 'admin' }] }), true, 'o proprietário configurado é reconhecido mesmo quando a sessão usa LID');
for (const [id, participant] of [['lid-owner-link', lidOwner], ['lid-admin-link', lidAdmin]]) {
  await handleGroupMessage(lidRoleSocket, {
    key: { remoteJid: lidRoleGroup, participant, id },
    message: { conversation: 'https://site-teste.example/administrador' }
  });
  assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === lidRoleGroup && call[2]?.delete?.id === id), false, 'dono/ADM identificado por LID não sofre anti-link');
}
assert.equal(getStrikes(lidRoleGroup, lidOwner).length, 0, 'proprietário em LID não recebe advertência');
assert.equal(getStrikes(lidRoleGroup, lidAdmin).length, 0, 'administrador em LID não recebe advertência');

// Regression: the configured owner must be able to use !banir from the group
// even when Baileys supplies only @lid in the message event and the phone
// exists only in the session's LID→PN map. A different group admin remains denied.
const ownerBanLid = '998877665544332212@lid';
const ownerBanPn = `${OWNER}@s.whatsapp.net`;
const otherAdminBan = '5511888777666@s.whatsapp.net';
const ownerBanCalls = [];
const ownerBanSocket = {
  ...mockSocket,
  signalRepository: { lidMapping: { getPNForLID: async lid => lid === ownerBanLid ? ownerBanPn : null } },
  groupMetadata: async () => ({ subject: 'Grupo exclusivo', participants: [
    { id: botId, admin: 'admin' },
    { id: ownerBanLid, admin: 'admin' },
    { id: otherAdminBan, admin: 'admin' },
    { id: target, admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => { ownerBanCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => ownerBanCalls.push(['sendMessage', ...args])
};
await handleGroupMessage(ownerBanSocket, {
  key: { remoteJid: TARGET_GROUP_ID, participant: ownerBanLid, id: 'owner-ban-via-lid' },
  message: { extendedTextMessage: { text: '!banir @5511999999999 teste do dono', contextInfo: { mentionedJid: [target] } } }
});
assert.ok(ownerBanCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === TARGET_GROUP_ID && call[2][0] === target && call[3] === 'remove'), 'o dono configurado consegue executar !banir no grupo mesmo quando a mensagem chega apenas como @lid');
assert.equal(isBanned(TARGET_GROUP_ID, target), true, 'o banimento autorizado pelo proprietário fica registrado');
const ownerBanActionCount = ownerBanCalls.filter(call => call[0] === 'groupParticipantsUpdate').length;
await handleGroupMessage(ownerBanSocket, {
  key: { remoteJid: TARGET_GROUP_ID, participant: otherAdminBan, id: 'admin-ban-denied' },
  message: { extendedTextMessage: { text: '!banir @5511999999999 teste da ADM', contextInfo: { mentionedJid: [target] } } }
});
assert.equal(ownerBanCalls.filter(call => call[0] === 'groupParticipantsUpdate').length, ownerBanActionCount, 'outro administrador não recebe permissão para !banir');
assert.ok(ownerBanCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('criador do grupo ou com o dono configurado')), 'outro administrador recebe a orientação de que banir é exclusivo do dono/criador');

// The actual WhatsApp group creator is also authorized to use !banir. In
// Baileys 7.x the metadata can expose both owner (@lid) and ownerPn (phone JID).
// This scenario intentionally has no LID→PN session mapping: `metadata.owner`
// alone is enough to prove the creator identity, while a different admin stays denied.
const creatorLid = '998800001111222233@lid';
const creatorPn = '5511987654321@s.whatsapp.net';
const targetForCreatorBan = '5511999999998@s.whatsapp.net';
const targetForCreatorPnBan = '5511999999997@s.whatsapp.net';
const creatorOtherAdmin = '5511888777667@s.whatsapp.net';
const creatorBanCalls = [];
const creatorBanSocket = {
  ...mockSocket,
  signalRepository: { lidMapping: { getPNForLID: async () => null } },
  groupMetadata: async () => ({
    subject: 'Grupo exclusivo',
    owner: creatorLid,
    ownerPn: creatorPn,
    participants: [
      { id: botId, admin: 'admin' },
      { id: creatorLid, admin: 'superadmin' },
      { id: creatorOtherAdmin, admin: 'admin' },
      { id: targetForCreatorBan, admin: null },
      { id: targetForCreatorPnBan, admin: null }
    ]
  }),
  groupParticipantsUpdate: async (...args) => { creatorBanCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => creatorBanCalls.push(['sendMessage', ...args])
};
await handleGroupMessage(creatorBanSocket, {
  key: { remoteJid: TARGET_GROUP_ID, participant: creatorLid, id: 'creator-ban-by-owner-lid' },
  message: { extendedTextMessage: { text: '!banir @5511999999998 teste do criador', contextInfo: { mentionedJid: [targetForCreatorBan] } } }
});
assert.ok(creatorBanCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === TARGET_GROUP_ID && call[2][0] === targetForCreatorBan && call[3] === 'remove'), 'o criador do grupo consegue executar !banir pela identidade metadata.owner LID sem depender do mapa PN/LID');
assert.equal(isBanned(TARGET_GROUP_ID, targetForCreatorBan), true, 'banimento do criador do grupo é registrado');
await handleGroupMessage(creatorBanSocket, {
  key: { remoteJid: TARGET_GROUP_ID, participant: creatorPn, id: 'creator-ban-by-owner-pn' },
  message: { extendedTextMessage: { text: '!banir @5511999999997 teste do criador por PN', contextInfo: { mentionedJid: [targetForCreatorPnBan] } } }
});
assert.ok(creatorBanCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === TARGET_GROUP_ID && call[2][0] === targetForCreatorPnBan && call[3] === 'remove'), 'o criador também consegue executar !banir por ownerPn, quando a mensagem chega como PN');
assert.equal(isBanned(TARGET_GROUP_ID, targetForCreatorPnBan), true, 'banimento do criador por ownerPn é registrado');
const creatorBanActionCount = creatorBanCalls.filter(call => call[0] === 'groupParticipantsUpdate').length;
await handleGroupMessage(creatorBanSocket, {
  key: { remoteJid: TARGET_GROUP_ID, participant: creatorOtherAdmin, id: 'creator-other-admin-denied' },
  message: { extendedTextMessage: { text: '!banir @5511999999998 tentativa de outro ADM', contextInfo: { mentionedJid: [targetForCreatorBan] } } }
});
assert.equal(creatorBanCalls.filter(call => call[0] === 'groupParticipantsUpdate').length, creatorBanActionCount, 'outro administrador continua sem permissão mesmo quando o criador é autorizado');
assert.ok(creatorBanCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('criador do grupo ou com o dono configurado')), 'outro ADM recebe a mensagem de acesso restrito');

// In the blitz profile, ordinary members may also send media and forwarded reports.
// A caption with blitz context alerts the team but is not deleted or warned.
const mediaAllowedGroup = '120363000000000043@g.us';
updateGroupConfig(mediaAllowedGroup, { active: true, features: { antiMedia: true, antiForward: true } });
const memberMediaWarningsBefore = getStrikes(mediaAllowedGroup, target).length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: mediaAllowedGroup, participant: target, id: 'member-blitz-photo' },
  message: { imageMessage: { caption: 'Foto da blitz na avenida de teste', mimetype: 'image/jpeg' } }
});
await handleGroupMessage(mockSocket, {
  key: { remoteJid: mediaAllowedGroup, participant: target, id: 'member-forwarded-report' },
  message: { extendedTextMessage: { text: 'Informe encaminhado sobre o trânsito', contextInfo: { forwardingScore: 1, isForwarded: true } } }
});
assert.equal(getStrikes(mediaAllowedGroup, target).length, memberMediaWarningsBefore, 'membro comum não recebe advertência por foto nem encaminhamento no perfil de blitz');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === mediaAllowedGroup && ['member-blitz-photo','member-forwarded-report'].includes(call[2]?.delete?.id)), false, 'fotos e encaminhamentos de membro comum são preservados');
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === mediaAllowedGroup && String(call[2]?.text || '').includes('CHEGOU INFORME DE BLITZ')), 'legenda da foto da blitz marca a equipe para verificar');

// A burst of blitz photos and forwarded reports is evidence sharing, not spam.
// It must not receive warnings from anti-repeat or anti-flood.
const rapidEvidenceGroup = '120363000000000055@g.us';
const rapidEvidenceWarningsBefore = getStrikes(rapidEvidenceGroup, target).length;
for (let index = 0; index < 8; index += 1) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: rapidEvidenceGroup, participant: target, id: `rapid-blitz-photo-${index}` },
    message: { imageMessage: { caption: 'Foto da blitz na avenida', mimetype: 'image/jpeg' } }
  });
}
for (let index = 0; index < 8; index += 1) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: rapidEvidenceGroup, participant: target, id: `rapid-forward-report-${index}` },
    message: { extendedTextMessage: { text: 'Informe encaminhado sobre o trânsito', contextInfo: { forwardingScore: 1, isForwarded: true } } }
  });
}
assert.equal(getStrikes(rapidEvidenceGroup, target).length, rapidEvidenceWarningsBefore, 'sequências de fotos e encaminhamentos não geram advertência por flood/repetição');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === rapidEvidenceGroup && call[2]?.delete && /rapid-(?:blitz-photo|forward-report)-/.test(call[2]?.delete?.id || '')), false, 'fotos e mensagens encaminhadas em sequência são mantidas');

// The media exemption does not create a loophole for links in captions.
const photoLinkGroup = '120363000000000056@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: photoLinkGroup, participant: target, id: 'blitz-photo-with-link' },
  message: { imageMessage: { caption: 'Foto da blitz: https://site-teste.example/aviso', mimetype: 'image/jpeg' } }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === photoLinkGroup && call[2]?.delete?.id === 'blitz-photo-with-link'), 'anti-link continua bloqueando URL na legenda de foto');

// Administradores têm modo protegido: links, mídia e encaminhamentos não geram advertência.
const otherAdminBanGroup = '120363000000000041@g.us';
const removalsBeforeOtherAdmin = actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === otherAdminBanGroup && call[3] === 'remove').length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: otherAdminBanGroup, participant: admin, id: 'admin-ban-command' },
  message: { extendedTextMessage: { text: '!banir @5511999999999', contextInfo: { mentionedJid: [target] } } }
});
const removalsAfterOtherAdmin = actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === otherAdminBanGroup && call[3] === 'remove').length;
assert.equal(removalsAfterOtherAdmin, removalsBeforeOtherAdmin, 'somente o proprietário pode executar !banir');

const ownerBanGroup = '120363000000000042@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: ownerBanGroup, participant: `${OWNER}@s.whatsapp.net`, id: 'owner-ban-command' },
  message: { extendedTextMessage: { text: '!banir @5511999999999 motivo confirmado pelo dono', contextInfo: { mentionedJid: [target] } } }
});
assert.ok(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === ownerBanGroup && call[3] === 'remove'), 'o proprietário ainda consegue banir manualmente');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-spam ligar' }
});
assert.equal(getGroupConfig(portugueseGroup).features.antiFlood, true, 'atalho anti-spam liga o controle de excesso de mensagens');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-spam desligar' }
});
assert.equal(getGroupConfig(portugueseGroup).features.antiFlood, false, 'desligar funciona em português');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { extendedTextMessage: { text: '!tirar @5511999999999', contextInfo: { mentionedJid: [target] } } }
});
assert.ok(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === portugueseGroup && call[3] === 'remove'), 'atalho !tirar remove participante');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!convite' }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === portugueseGroup && String(call[2]?.text || '').includes('chat.whatsapp.com/invite-code')), 'atalho !convite mostra o convite');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!menu' }
});
const portugueseMenu = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === portugueseGroup).at(-1)?.[2]?.text || '';
assert.ok(portugueseMenu.includes('!banir') && portugueseMenu.includes('!tirar') && portugueseMenu.includes('ligar/desligar'), 'menu mostra comandos em português simples');
assert.ok(!portugueseMenu.includes('!kick') && !portugueseMenu.includes('!close'), 'menu não mostra comandos antigos em inglês');
assert.ok(portugueseMenu.includes('!alertas ligar/desligar'), 'menu explica a consulta do GOUTY ALERTA');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!admins' }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === portugueseGroup && String(call[2]?.text || '').includes('ADMs DO GRUPO')), '!admins lista administradores reconhecidos');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!modo-dono' }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === portugueseGroup && String(call[2]?.text || '').includes('MODO DONO / ADM')), '!modo-dono informa o modo de proteção ativo');

// All media/status formats remain allowed, even if an old panel/database tries
// to turn their filters on. No media type is deleted or warned by this profile.
const extraProtectionGroup = '120363000000000030@g.us';
updateGroupConfig(extraProtectionGroup, {
  active: true,
  botIsAdmin: true,
  maxStrikes: 20,
  strikeAction: 'warn',
  features: { antiStatus: true, antiPoll: true, antiContact: true, antiSticker: true, antiViewOnce: true, antiMedia: true, antiForward: true, antiWords: true, antiMention: true },
  blockedWords: ['censurado'], maxMentions: 2
});
for (const feature of ['antiMedia', 'antiForward', 'antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce']) {
  assert.equal(getGroupConfig(extraProtectionGroup).features[feature], false, `${feature} permanece desligado mesmo com configuração antiga`);
}
const mediaWarnsBefore = getStrikes(extraProtectionGroup, target).length;
const mediaDeletesBefore = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete).length;
const acceptedMedia = [
  ['media-caption-word-mentions', { imageMessage: { caption: 'censurado informe de trânsito', contextInfo: { mentionedJid: ['5511000000001@s.whatsapp.net', '5511000000002@s.whatsapp.net', '5511000000003@s.whatsapp.net'] } } }],
  ['media-image', { imageMessage: { mimetype: 'image/jpeg' } }],
  ['media-video', { videoMessage: { mimetype: 'video/mp4' } }],
  ['media-audio', { audioMessage: { mimetype: 'audio/ogg' } }],
  ['media-document', { documentMessage: { mimetype: 'application/pdf', fileName: 'informe.pdf' } }],
  ['media-sticker', { stickerMessage: { mimetype: 'image/webp' } }],
  ['media-contact', { contactMessage: { displayName: 'Contato', vcard: 'BEGIN:VCARD\\nEND:VCARD' } }],
  ['media-contacts', { contactsArrayMessage: { displayName: 'Contatos', contacts: [] } }],
  ['media-poll', { pollCreationMessage: { name: 'Enquete', options: [] } }],
  ['media-viewonce', { viewOnceMessage: { message: { imageMessage: { mimetype: 'image/jpeg' } } } }],
  ['media-ptv', { ptvMessage: { mimetype: 'video/mp4' } }],
  ['media-forward', { extendedTextMessage: { text: 'Informe encaminhado', contextInfo: { forwardingScore: 1, isForwarded: true } } }],
  ['media-group-status', { groupStatusMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } }],
  ['media-status-mention', { groupStatusMentionMessage: { message: { conversation: 'status pessoal' } } }]
];
for (const [id, message] of acceptedMedia) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: extraProtectionGroup, participant: target, id },
    isGroupStatus: id === 'media-group-status',
    message
  });
}
const mediaDeletesAfter = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete).length;
assert.equal(mediaDeletesAfter, mediaDeletesBefore, 'nenhum tipo de mídia, Status ou encaminhamento é apagado');
assert.equal(getStrikes(extraProtectionGroup, target).length, mediaWarnsBefore, 'nenhum tipo de mídia, Status ou encaminhamento gera advertência');

const statusCommandGroup = '120363000000000031@g.us';
for (const [command, feature] of [
  ['!anti-status ligar', 'antiStatus'], ['!anti-enquete ligar', 'antiPoll'],
  ['!anti-contato ligar', 'antiContact'], ['!anti-figurinha ligar', 'antiSticker'],
  ['!anti-visualizacaounica ligar', 'antiViewOnce']
]) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: statusCommandGroup, participant: `${OWNER}@s.whatsapp.net`, id: `blocked-command-${feature}` },
    message: { conversation: command }
  });
  assert.equal(getGroupConfig(statusCommandGroup).features[feature], false, `${command} não pode reativar filtro de mídia`);
}
await handleGroupMessage(mockSocket, {
  key: { remoteJid: statusCommandGroup, participant: `${OWNER}@s.whatsapp.net`, id: 'config-legacy-media-toggle' },
  message: { conversation: '!config antistatus ligar' }
});
assert.equal(getGroupConfig(statusCommandGroup).features.antiStatus, false, '!config também não reativa filtros removidos');

const alertsToggleGroup = '120363000000000021@g.us';
await handleGroupMessage(mockSocket, { key: { remoteJid: alertsToggleGroup, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: '!alertas desligar' } });
assert.equal(getGroupConfig(alertsToggleGroup).features.goutyAlerts, false, 'ADM pode desligar consulta de alertas no grupo');
await handleGroupMessage(mockSocket, { key: { remoteJid: alertsToggleGroup, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: '!alertas ligar' } });
assert.equal(getGroupConfig(alertsToggleGroup).features.goutyAlerts, true, 'ADM pode ligar consulta de alertas no grupo');

// Informes de blitz mantêm a mensagem original e marcam os administradores.
const blitzReportGroup = '120363000000000023@g.us';
const blitzWarnsBefore = getStrikes(blitzReportGroup, target).length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: blitzReportGroup, participant: target, id: 'blitz-report-1' },
  message: { extendedTextMessage: { text: 'Pessoal, blitz na avenida de teste, perto do posto.' } }
});
const blitzNotice = actionCalls.find(call => call[0] === 'sendMessage' && call[1] === blitzReportGroup && String(call[2]?.text || '').includes('CHEGOU INFORME DE BLITZ'));
assert.ok(blitzNotice, 'mensagem sobre blitz gera aviso de verificação');
assert.ok(blitzNotice[2].mentions?.includes(`${OWNER}@s.whatsapp.net`), 'informe afirmativo marca o dono configurado');
assert.ok(blitzNotice[2].mentions?.includes(admin), 'informe afirmativo marca os outros administradores');
assert.equal(blitzNotice[2].mentions?.includes(botId), false, 'o próprio bot não é marcado como integrante da equipe');
assert.ok(String(blitzNotice[2].text || '').includes('@'), 'aviso inclui os marcadores visíveis de ADM/dono no texto');
assert.equal(getStrikes(blitzReportGroup, target).length, blitzWarnsBefore, 'informe de blitz não gera advertência');

// Repeated text reports and questions about blitz are valid group traffic:
// anti-repeat and anti-flood must not delete them or create warnings.
const repeatedBlitzTextGroup = '120363000000000060@g.us';
const repeatedBlitzWarningsBefore = getStrikes(repeatedBlitzTextGroup, target).length;
const repeatedBlitzIds = [];
for (let index = 0; index < 9; index += 1) {
  const id = `repeated-blitz-report-${index}`;
  repeatedBlitzIds.push(id);
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: repeatedBlitzTextGroup, participant: target, id },
    message: { conversation: 'Blitz na avenida de teste, sentido centro.' }
  });
}
for (let index = 0; index < 9; index += 1) {
  const id = `repeated-blitz-question-${index}`;
  repeatedBlitzIds.push(id);
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: repeatedBlitzTextGroup, participant: target, id },
    message: { conversation: 'Alguém sabe se tem blitz na avenida de teste?' }
  });
}
assert.equal(getStrikes(repeatedBlitzTextGroup, target).length, repeatedBlitzWarningsBefore, 'informes e perguntas repetidos sobre blitz nunca geram advertência por flood/repetição');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === repeatedBlitzTextGroup && call[2]?.delete && repeatedBlitzIds.includes(call[2]?.delete?.id)), false, 'informes e perguntas repetidos sobre blitz não são apagados por flood/repetição');

// The exemption is specific to blitz content; ordinary repeated/flooding text
// remains subject to the enabled group protections.
const ordinaryFloodGroup = '120363000000000061@g.us';
const ordinaryFloodWarningsBefore = getStrikes(ordinaryFloodGroup, target).length;
for (let index = 0; index < 8; index += 1) {
  await handleGroupMessage(mockSocket, {
    key: { remoteJid: ordinaryFloodGroup, participant: target, id: `ordinary-flood-${index}` },
    message: { conversation: `Mensagem comum de teste número ${index}.` }
  });
}
assert.ok(getStrikes(ordinaryFloodGroup, target).length > ordinaryFloodWarningsBefore, 'anti-flood continua advertindo excesso de mensagens comuns fora do assunto blitz');

const blitzQuestionGroup = '120363000000000024@g.us';
const questionCallsStart = actionCalls.length;
const previousQuestionClient = configureGoutyAlertaClient({
  queryRecentBlitz: async search => ({ count: 1, search, alerts: [{ t: 'blitz', ad: 'Avenida de teste', ts: Date.now(), ok: 2 }] })
});
await handleGroupMessage(mockSocket, {
  key: { remoteJid: blitzQuestionGroup, participant: target, id: 'blitz-question-1' },
  message: { conversation: 'Alguém sabe se tem blitz na avenida?' }
});
const questionCalls = actionCalls.slice(questionCallsStart).filter(call => call[0] === 'sendMessage' && call[1] === blitzQuestionGroup);
const questionNotice = questionCalls.find(call => String(call[2]?.text || '').includes('PERGUNTARAM SOBRE BLITZ'));
assert.ok(questionNotice, 'pergunta sobre blitz gera aviso específico');
assert.deepEqual(questionNotice[2].mentions, [`${OWNER}@s.whatsapp.net`], 'pergunta marca exclusivamente o dono 91981448300');
assert.ok(String(questionNotice[2].text || '').includes(`@${OWNER}`), 'pergunta inclui a menção visível do dono');
const questionList = questionCalls.find(call => String(call[2]?.text || '').includes('BLITZ REGISTRADAS — AVENIDA'));
assert.ok(questionList, 'pergunta textual dispara uma lista consultada no GOUTY ALERTA');
assert.ok(String(questionList[2].text || '').includes('Avenida de teste'), 'lista mostra o local do informe ativo');
assert.ok(String(questionList[2].text || '').includes('https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW'), 'lista divulga o link do aplicativo');
assert.ok(String(questionList[2].text || '').includes('https://chat.whatsapp.com/EZdtbBoP4UrLl81dw94FT4?s=cl&p=a&iam=2'), 'lista divulga o link do grupo');
assert.equal(getStrikes(blitzQuestionGroup, target).length, 0, 'pergunta e consulta não geram advertência');
configureGoutyAlertaClient(previousQuestionClient);

const adminBlitzGroup = '120363000000000025@g.us';
const adminMessageCallsStart = actionCalls.length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: adminBlitzGroup, participant: admin, id: 'admin-blitz-report' },
  message: { conversation: 'Blitz na avenida de teste, sentido centro.' }
});
await handleGroupMessage(mockSocket, {
  key: { remoteJid: adminBlitzGroup, participant: admin, id: 'admin-blitz-location' },
  message: { locationMessage: { degreesLatitude: -1.455, degreesLongitude: -48.49 } }
});
const adminMessageCalls = actionCalls.slice(adminMessageCallsStart).filter(call => call[0] === 'sendMessage' && call[1] === adminBlitzGroup);
assert.equal(adminMessageCalls.length, 0, 'mensagens de ADM não geram alerta, marcação ou resposta de localização');
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === blitzReportGroup && call[2]?.delete?.id === 'blitz-report-1'), false, 'mensagem de blitz não é apagada');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: blitzReportGroup, participant: target, id: 'blitz-report-2' },
  message: { conversation: 'PRF fazendo fiscalização de trânsito perto da rodovia.' }
});
assert.equal(actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === blitzReportGroup && String(call[2]?.text || '').includes('CHEGOU INFORME DE BLITZ')).length, 2, 'cada informe diferente gera sua própria marcação da equipe');

const blitzLinkGroup = '120363000000000044@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: blitzLinkGroup, participant: target, id: 'blitz-report-with-link' },
  message: { conversation: 'Possível blitz neste link: https://site-teste.example/aviso' }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === blitzLinkGroup && String(call[2]?.text || '').includes('CHEGOU INFORME DE BLITZ')), 'a equipe é marcada mesmo quando o informe também contém um link');
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === blitzLinkGroup && call[2]?.delete?.id === 'blitz-report-with-link'), 'a detecção de blitz não cria exceção para links proibidos');

// Uma localização compartilhada dispara a consulta sem ser apagada ou advertida.
const locationGroup = '120363000000000022@g.us';
let locationLookupCount = 0;
const previousAlertClient = configureGoutyAlertaClient({ query: async (lat, lng, radius) => {
  locationLookupCount += 1;
  assert.equal(lat, -1.455);
  assert.equal(lng, -48.49);
  assert.equal(radius, 10);
  return { count: 1, radiusKm: 10, alerts: [{ t: 'blitz', distanceMeters: 750, ad: 'Avenida de teste', ts: Date.now(), ok: 1 }] };
} });
const admLocationCallsStart = actionCalls.length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: locationGroup, participant: admin, id: 'admin-location-no-alert' },
  message: { locationMessage: { degreesLatitude: -1.455, degreesLongitude: -48.49 } }
});
assert.equal(locationLookupCount, 0, 'localização enviada por ADM não dispara consulta ao GOUTY ALERTA');
assert.equal(actionCalls.slice(admLocationCallsStart).filter(call => call[0] === 'sendMessage' && call[1] === locationGroup).length, 0, 'localização de ADM não gera alerta nem resposta');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: locationGroup, participant: target, id: 'location-msg-1' },
  message: { locationMessage: { degreesLatitude: -1.455, degreesLongitude: -48.49 } }
});
assert.equal(locationLookupCount, 1, 'localização compartilhada consulta o GOUTY ALERTA');
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === locationGroup && String(call[2]?.text || '').includes('GOUTY ALERTA')),
  'resultado da consulta é enviado ao grupo');
configureGoutyAlertaClient(previousAlertClient);

const locationMediaExemptGroup = '120363000000000024@g.us';
updateGroupConfig(locationMediaExemptGroup, { features: { antiMedia: true, goutyAlerts: false } });
const locationExemptWarnsBefore = getStrikes(locationMediaExemptGroup, target).length;
const locationExemptDeletesBefore = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === locationMediaExemptGroup && call[2]?.delete).length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: locationMediaExemptGroup, participant: target, id: 'location-no-media-warning' },
  message: { locationMessage: { degreesLatitude: -1.455, degreesLongitude: -48.49 } }
});
assert.equal(getStrikes(locationMediaExemptGroup, target).length, locationExemptWarnsBefore, 'localização nunca gera advertência, mesmo com anti-mídia ligado');
assert.equal(actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === locationMediaExemptGroup && call[2]?.delete).length, locationExemptDeletesBefore, 'localização nunca é apagada pelo anti-mídia');

const groupAdminGroup = '120363000000000008@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!pedidos' }
});
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('PEDIDOS PRA ENTRAR')), true, 'lista de pedidos de entrada é apresentada');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { extendedTextMessage: { text: '!aprovar @5511999999999', contextInfo: { mentionedJid: [target] } } }
});
assert.equal(actionCalls.some(call => call[0] === 'groupRequestParticipantsUpdate' && call[1] === groupAdminGroup && call[3] === 'approve'), true, 'pedido de entrada pode ser aprovado');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!aprovacao on' }
});
assert.equal(actionCalls.some(call => call[0] === 'groupJoinApprovalMode' && call[2] === 'on'), true, 'aprovação de entrada é configurável');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!temporarias 7d' }
});
assert.equal(actionCalls.some(call => call[0] === 'groupToggleEphemeral' && call[2] === 604800), true, 'mensagens temporárias aplicam duração correta');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!entrada admins' }
});
assert.equal(actionCalls.some(call => call[0] === 'groupMemberAddMode' && call[2] === 'admin_add'), true, 'modo de adição de participantes é configurável');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!adicionar 5511888777666' }
});
assert.equal(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === groupAdminGroup && call[3] === 'add'), true, 'admin consegue solicitar inclusão de participante');
assert.ok(getCachedGroupMetadata(groupAdminGroup), 'metadados recentes ficam disponíveis para o cache da Baileys');

// Regression: some WhatsApp group events identify an admin with an @lid JID
// and expose the phone-number JID separately in participantAlt.
const lidAdminGroup = '120363000000000011@g.us';
const lidAdminId = '123456789012345@lid';
const lidMetadata = { subject: 'Grupo LID', participants: [
  { id: botId, admin: 'admin' },
  { id: lidAdminId, phoneNumber: OWNER, admin: 'admin' },
  { id: target, phoneNumber: '5511999999999', admin: null }
] };
const lidCalls = [];
const lidSocket = {
  ...mockSocket,
  groupMetadata: async () => lidMetadata,
  groupSettingUpdate: async (...args) => lidCalls.push(['groupSettingUpdate', ...args]),
  groupParticipantsUpdate: async (...args) => lidCalls.push(['groupParticipantsUpdate', ...args]),
  sendMessage: async (...args) => lidCalls.push(['sendMessage', ...args])
};
await handleGroupMessage(lidSocket, {
  key: { remoteJid: lidAdminGroup, participant: lidAdminId, participantAlt: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!close' }
});
assert.ok(lidCalls.some(call => call[0] === 'groupSettingUpdate' && call[1] === lidAdminGroup && call[2] === 'announcement'), 'ADM com identificador LID e alternativo PN é reconhecido');
await handleGroupMessage(lidSocket, {
  key: { remoteJid: lidAdminGroup, participant: lidAdminId, participantAlt: `${OWNER}@s.whatsapp.net` },
  message: { extendedTextMessage: { text: '!prom @5511999999999', contextInfo: { mentionedJid: [target] } } }
});
assert.ok(lidCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === lidAdminGroup && call[3] === 'promote'), 'atalho !prom executa promoção quando o remetente é ADM');

// Regression: commands sent from the very WhatsApp account linked to the bot
// are allowed; ordinary self-sent messages remain ignored.
const selfCommandGroup = '120363000000000012@g.us';
const selfCalls = [];
const selfSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ subject: 'Grupo próprio', participants: [
    { id: botId, admin: true },
    { id: target, admin: null }
  ] }),
  groupSettingUpdate: async (...args) => selfCalls.push(['groupSettingUpdate', ...args]),
  sendMessage: async (...args) => selfCalls.push(['sendMessage', ...args])
};
await handleGroupMessage(selfSocket, {
  key: { remoteJid: selfCommandGroup, fromMe: true },
  message: { conversation: '!close' }
});
assert.ok(selfCalls.some(call => call[0] === 'groupSettingUpdate' && call[2] === 'announcement'), 'comandos enviados pelo próprio número conectado são processados');

const adminActionGroup = '120363000000000005@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: adminActionGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { extendedTextMessage: { text: '!banir @5511999999999 motivo de teste', contextInfo: { mentionedJid: [target] } } }
});
assert.equal(isBanned(adminActionGroup, target), true, 'banir registra a lista persistente');
assert.equal(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[3] === 'remove'), true);
const failedBanGroup = '120363000000000009@g.us';
const failedActionSocket = { ...mockSocket, groupParticipantsUpdate: async () => [{ status: '403' }] };
await assert.rejects(performGroupAction(failedActionSocket, failedBanGroup, 'ban', { target, reason: 'sem permissão' }), /WhatsApp recusou/i);
assert.equal(isBanned(failedBanGroup, target), false, 'banimento recusado pelo WhatsApp não entra na lista persistente');
await assert.rejects(performGroupAction({ user: { id: botId }, groupMetadata: async () => ({ participants: [{ id: botId, admin: null }, { id: target, admin: null }] }), groupInviteCode: async () => 'unexpected' }, actionGroup, 'getInvite', {}), /administrador/i);
const inviteResult = await performGroupAction(mockSocket, '120363000000000010@g.us', 'getInvite', {});
assert.equal(inviteResult.inviteUrl, 'https://chat.whatsapp.com/invite-code', 'painel consulta link somente com o bot administrador');

const muteGroup = '120363000000000006@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: muteGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { extendedTextMessage: { text: '!silenciar @5511999999999 5m', contextInfo: { mentionedJid: [target] } } }
});
assert.ok(getMute(muteGroup, target), 'comando silenciar persiste o prazo');
updateGroupConfig(muteGroup, { active: true });
const deleteCountBefore = actionCalls.filter(call => call[0] === 'sendMessage' && call[2]?.delete).length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: muteGroup, participant: target, id: 'muted-message-1' },
  message: { conversation: 'não posso falar' }
});
const deleteCountAfter = actionCalls.filter(call => call[0] === 'sendMessage' && call[2]?.delete).length;
assert.ok(deleteCountAfter > deleteCountBefore, 'mensagens de usuário silenciado são apagadas');

const bannedJoinGroup = '120363000000000007@g.us';
addBan(bannedJoinGroup, target, 'ban de teste');
await handleGroupParticipantsUpdate(mockSocket, { id: bannedJoinGroup, action: 'add', participants: [target] });
assert.ok(actionCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[3] === 'remove'), 'usuário banido é removido ao retornar');
let rejectedJoin = false;
const joinSocket = { groupRequestParticipantsUpdate: async (id, participants, action) => { rejectedJoin = action === 'reject' && participants[0] === target; } };
await handleGroupJoinRequest(joinSocket, { id: bannedJoinGroup, participant: target });
assert.equal(rejectedJoin, true, 'solicitação de entrada de usuário banido é recusada');

// Brazilian-only entry policy: foreign numbers are removed on add and refused
// at the join-request stage. Valid Brazilian numbers remain untouched.
const foreignEntryGroup = '120363000000000071@g.us';
const foreignPn = '447700900123@s.whatsapp.net';
const foreignCalls = [];
const foreignSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: foreignPn, phoneNumber: '447700900123', admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => { foreignCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => foreignCalls.push(['sendMessage', ...args])
};
await handleGroupParticipantsUpdate(foreignSocket, {
  id: foreignEntryGroup,
  action: 'add',
  participants: [{ id: foreignPn, phoneNumber: '447700900123' }]
});
assert.ok(foreignCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[1] === foreignEntryGroup && call[2][0] === foreignPn && call[3] === 'remove'), 'número estrangeiro é removido assim que entra');
assert.ok(foreignCalls.some(call => call[0] === 'sendMessage' && call[1] === foreignEntryGroup && String(call[2]?.text || '').includes('não aceitamos spam ou números fora do Brasil')), 'grupo recebe o aviso sobre números de fora do Brasil');

const brazilEntryGroup = '120363000000000072@g.us';
const brazilCalls = [];
const brazilPn = '5591981448300@s.whatsapp.net';
const brazilSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: brazilPn, phoneNumber: '5591981448300', admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => { brazilCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => brazilCalls.push(['sendMessage', ...args])
};
await handleGroupParticipantsUpdate(brazilSocket, {
  id: brazilEntryGroup,
  action: 'add',
  participants: [{ id: brazilPn, phoneNumber: '5591981448300' }]
});
assert.equal(brazilCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[3] === 'remove'), false, 'número brasileiro com DDI +55 permanece no grupo');

const invalidDddGroup = '120363000000000076@g.us';
const invalidDddCalls = [];
const invalidDddPn = '5590181448300@s.whatsapp.net';
const invalidDddSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: invalidDddPn, phoneNumber: '5590181448300', admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => { invalidDddCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => invalidDddCalls.push(['sendMessage', ...args])
};
await handleGroupParticipantsUpdate(invalidDddSocket, {
  id: invalidDddGroup,
  action: 'add',
  participants: [{ id: invalidDddPn, phoneNumber: '5590181448300' }]
});
assert.ok(invalidDddCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[2][0] === invalidDddPn && call[3] === 'remove'), 'número com prefixo +55, mas DDD não brasileiro, também é removido');

const foreignLid = '123456789012345@lid';
const foreignLidGroup = '120363000000000073@g.us';
const lidForeignCalls = [];
const foreignLidSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: foreignLid, phoneNumber: '447700900123', admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => { lidForeignCalls.push(['groupParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => lidForeignCalls.push(['sendMessage', ...args])
};
await handleGroupParticipantsUpdate(foreignLidSocket, {
  id: foreignLidGroup,
  action: 'add',
  participants: [{ id: foreignLid, phoneNumber: '447700900123' }]
});
assert.ok(lidForeignCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[2][0] === foreignLid && call[3] === 'remove'), 'LID acompanhado de phoneNumber estrangeiro também é removido');

const unknownLidGroup = '120363000000000074@g.us';
const unknownLidCalls = [];
const unknownLid = '987654321098765@lid';
const unknownLidSocket = {
  ...mockSocket,
  signalRepository: { lidMapping: { getPNForLID: async () => null } },
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: unknownLid, admin: null }
  ] }),
  groupParticipantsUpdate: async (...args) => unknownLidCalls.push(['groupParticipantsUpdate', ...args]),
  sendMessage: async (...args) => unknownLidCalls.push(['sendMessage', ...args])
};
updateGroupConfig(unknownLidGroup, { features: { welcome: true } });
await handleGroupParticipantsUpdate(unknownLidSocket, { id: unknownLidGroup, action: 'add', participants: [unknownLid] });
assert.equal(unknownLidCalls.some(call => call[0] === 'groupParticipantsUpdate' && call[3] === 'remove'), false, 'LID sem número resolvido não é expulso por suposição');
assert.equal(unknownLidCalls.some(call => call[0] === 'sendMessage' && /Salve,|Bem-vindo/i.test(String(call[2]?.text || ''))), false, 'LID sem número resolvido não recebe boas-vindas como se o DDI tivesse sido conferido');

const foreignRequestGroup = '120363000000000075@g.us';
const foreignRequestCalls = [];
const foreignRequestSocket = {
  groupRequestParticipantsUpdate: async (...args) => { foreignRequestCalls.push(['groupRequestParticipantsUpdate', ...args]); return [{ status: '200' }]; },
  sendMessage: async (...args) => foreignRequestCalls.push(['sendMessage', ...args])
};
await handleGroupJoinRequest(foreignRequestSocket, {
  id: foreignRequestGroup,
  participant: '998877665544332211@lid',
  participantPn: foreignPn
});
assert.ok(foreignRequestCalls.some(call => call[0] === 'groupRequestParticipantsUpdate' && call[1] === foreignRequestGroup && call[3] === 'reject'), 'pedido de entrada com PN estrangeiro é recusado antes da entrada');
assert.ok(foreignRequestCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('não aceitamos spam ou números fora do Brasil')), 'o grupo recebe aviso quando um pedido estrangeiro é recusado');

let privateMetadataCalls = 0;
await handleGroupMessage({ groupMetadata: async () => { privateMetadataCalls += 1; } }, {
  key: { remoteJid: '5511999999999@s.whatsapp.net', participant: member },
  message: { conversation: '!menu' }
});
assert.equal(privateMetadataCalls, 0, 'mensagens privadas são ignoradas antes de consultar grupo');

const inactiveWhenNotAdmin = '120363000000000004@g.us';
updateGroupConfig(inactiveWhenNotAdmin, { active: true });
const noAdminSocket = {
  user: { id: botId },
  groupMetadata: async () => ({ participants: [{ id: botId, admin: null }, { id: target, admin: null }] }),
  sendMessage: async () => {}
};
await handleGroupMessage(noAdminSocket, {
  key: { remoteJid: inactiveWhenNotAdmin, participant: target },
  message: { conversation: 'link sem permissão' }
});
assert.equal(getGroupConfig(inactiveWhenNotAdmin).active, true, 'grupo continua armado enquanto o bot aguarda privilégio de administrador');
assert.equal(getGroupConfig(inactiveWhenNotAdmin).botIsAdmin, false, 'o estado registra que o bot ainda não é administrador');

const denialGroup = '120363000000000013@g.us';
const denialCalls = [];
const denialSocket = {
  ...mockSocket,
  groupMetadata: async () => ({ participants: [
    { id: botId, admin: 'admin' },
    { id: target, admin: null }
  ] }),
  groupSettingUpdate: async (...args) => denialCalls.push(['groupSettingUpdate', ...args]),
  sendMessage: async (...args) => denialCalls.push(['sendMessage', ...args])
};
await handleGroupMessage(denialSocket, {
  key: { remoteJid: denialGroup, participant: target },
  message: { conversation: '!close' }
});
assert.equal(denialCalls.some(call => call[0] === 'groupSettingUpdate'), false, 'membro comum não executa comandos ADM');
assert.ok(denialCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('só pra ADM')), 'membro comum recebe mensagem explicando a falta de permissão');

await store.saveStore();
fs.rmSync(process.env.GOUTY_DATA_DIR, { recursive: true, force: true });
console.log('TESTES APROVADOS: administração de grupos, comandos em português, localização WhatsApp, integração GOUTY ALERTA, controle remoto por PV do proprietário, autorização separada do número do bot, destino único de grupo e controle privado, envio de APK, menções, proteções de grupo, isenção de administradores, localização sem punição, detecção/classificação de informes de blitz por autor e intenção, permissões, painel e persistência.');
