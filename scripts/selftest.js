import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.GOUTY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gouty-bot-v1-test-'));
const store = await import('../src/store.js');
const {
  initStore, getStore, getGroupConfig, updateGroupConfig, addStrike, getStrikes,
  clearStrikes, addBan, removeBan, getBans, isBanned, setMute, removeMute, getMute
} = store;
const moderation = await import('../src/moderation.js');
const { getMessageText, matchesOwner, performGroupAction, handleGroupMessage, handleOwnerPrivateMessage, handleGroupParticipantsUpdate, handleGroupJoinRequest, getCachedGroupMetadata, extractSharedLocation, configureGoutyAlertaClient } = moderation;
const { GoutyAlertaClient, formatNearbyAlerts } = await import('../src/gouty-alerta.js');
initStore();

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

const OWNER = '5591981448300';
assert.equal(getStore().settings.ownerNumber, OWNER, 'proprietário é configurado na distribuição solicitada');

const groupId = '120363000000000000@g.us';
const config = getGroupConfig(groupId);
assert.equal(config.active, true, 'grupos já começam armados');
assert.equal(Object.entries(config.features).filter(([key, value]) => key !== 'goutyAlerts' && value).length, 13, 'proteções de segurança começam todas ligadas');
assert.equal(config.features.antiLink, true, 'anti-link vem ligado por padrão');
assert.equal(config.strikeAction, 'warn', 'a configuração padrão é somente advertir');
assert.equal(config.features.goutyAlerts, true, 'consulta de alertas por localização fica ligada por padrão');
updateGroupConfig(groupId, { active: true, features: { antiLink: true, antiFlood: true } });
assert.equal(getGroupConfig(groupId).features.antiLink, true);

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
assert.ok(formatNearbyAlerts({ alerts: [] }).includes('Nenhum alerta público ativo'));
const missingTokenClient = new GoutyAlertaClient({ apiBase: 'https://alerta-teste.invalid/api.php', apiToken: '', fetchImpl: mockAlertaFetch, minIntervalMs: 0 });
await assert.rejects(missingTokenClient.query(-1.455, -48.49, 10), /GOUTY_ALERTA_API_TOKEN/);
const badKeyClient = new GoutyAlertaClient({
  apiBase: 'https://alerta-teste.invalid/api.php', apiToken: apiKey, minIntervalMs: 0,
  fetchImpl: async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ code: 'bot_unauthorized', error: 'Chave inválida' }) })
});
await assert.rejects(badKeyClient.query(-1.455, -48.49, 10), /não confere com a chave/i);
await assert.rejects(alertaClientTest.query(999, 999, 10), /coordenadas válidas/);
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
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === ownerPv && String(call[2]?.text || '').includes('GRUPOS DO GOUTY GUARD')), true, 'o dono recebe a lista de grupos no PV');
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
assert.ok(lidPvCalls.some(call => call[0] === 'sendMessage' && call[1] === ownerPn && String(call[2]?.text || '').includes('GRUPOS DO GOUTY GUARD')), 'PV com @lid resolve o proprietário e responde no PN quando a sessão conhece o mapeamento');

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

let freshGroupFetches = 0;
const freshSelectionSocket = {
  ...mockSocket,
  groupFetchAllParticipating: async () => { freshGroupFetches += 1; return { [groupId]: { id: groupId, subject: 'Grupo de teste', size: 4 } }; },
  sendMessage: async () => {}
};
await handleOwnerPrivateMessage(freshSelectionSocket, privateMessage('!grupo 1'));
assert.equal(freshGroupFetches, 1, '!grupo N atualiza a lista de grupos antes de selecionar');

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
for (let index = 0; index < linkTexts.length; index += 1) {
  assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === strictLinkGroup && call[2]?.delete?.id === `anti-link-${index}`), `anti-link apaga o formato de link ${index + 1}`);
}
assert.equal(actionCalls.filter(call => call[0] === 'groupParticipantsUpdate' && call[1] === strictLinkGroup && call[3] === 'remove').length, 0, 'mesmo com strikeAction legado ban, a automoderação nunca remove ou bane');
assert.equal(getStrikes(strictLinkGroup, target).length, 3, 'reincidência gera apenas advertências registradas');

// Other group administrators are not exempt from anti-link, but cannot ban anyone.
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

// Proteções adicionais: status do grupo, aviso de menção a status pessoal,
// enquetes, contatos, figurinhas, encaminhamentos e visualização única.
const extraProtectionGroup = '120363000000000030@g.us';
updateGroupConfig(extraProtectionGroup, {
  active: true,
  botIsAdmin: true,
  maxStrikes: 20,
  strikeAction: 'warn',
  features: { antiStatus: true, antiPoll: true, antiContact: true, antiSticker: true, antiForward: true, antiViewOnce: true }
});
const extraDeleteCallsBefore = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete).length;
await handleGroupMessage(mockSocket, {
  key: { remoteJid: extraProtectionGroup, participant: target, id: 'group-status-1' },
  isGroupStatus: true,
  message: { groupStatusMessageV2: { message: { conversation: 'status de teste dentro do grupo' } } }
});
const groupStatusDelete = actionCalls.find(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete?.id === 'group-status-1');
assert.ok(groupStatusDelete, 'anti-status apaga publicação de status feita dentro do grupo');
assert.equal(groupStatusDelete[3]?.groupStatus, true, 'remoção de Status de grupo usa a opção groupStatus');

await handleGroupMessage(mockSocket, {
  key: { remoteJid: extraProtectionGroup, participant: target, id: 'status-mention-1' },
  message: { groupStatusMentionMessage: { message: { conversation: 'status pessoal' } } }
});
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete?.id === 'status-mention-1'), 'anti-status apaga o aviso de que o grupo foi mencionado em um Status pessoal');

const protectedPayloads = [
  ['poll-1', { pollCreationMessage: { name: 'Enquete', options: [] } }, 'antiPoll'],
  ['contact-1', { contactMessage: { displayName: 'Contato', vcard: 'BEGIN:VCARD\nEND:VCARD' } }, 'antiContact'],
  ['sticker-1', { stickerMessage: { mimetype: 'image/webp' } }, 'antiSticker'],
  ['forward-1', { extendedTextMessage: { text: 'encaminhada', contextInfo: { forwardingScore: 1, isForwarded: true } } }, 'antiForward'],
  ['viewonce-1', { viewOnceMessage: { message: { imageMessage: { mimetype: 'image/jpeg' } } } }, 'antiViewOnce']
];
for (const [id, message] of protectedPayloads) {
  await handleGroupMessage(mockSocket, { key: { remoteJid: extraProtectionGroup, participant: target, id }, message });
  assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete?.id === id), `proteção remove mensagem ${id}`);
}
const extraDeleteCallsAfter = actionCalls.filter(call => call[0] === 'sendMessage' && call[1] === extraProtectionGroup && call[2]?.delete).length;
assert.equal(extraDeleteCallsAfter - extraDeleteCallsBefore, 7, 'todas as sete situações detectadas são apagadas');

const statusCommandGroup = '120363000000000031@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: statusCommandGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-status ligar' }
});
assert.equal(getGroupConfig(statusCommandGroup).features.antiStatus, true, 'comando anti-status ativa a nova proteção');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: statusCommandGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-enquete ligar' }
});
assert.equal(getGroupConfig(statusCommandGroup).features.antiPoll, true, 'comando anti-enquete ativa a proteção');

const alertsToggleGroup = '120363000000000021@g.us';
await handleGroupMessage(mockSocket, { key: { remoteJid: alertsToggleGroup, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: '!alertas desligar' } });
assert.equal(getGroupConfig(alertsToggleGroup).features.goutyAlerts, false, 'ADM pode desligar consulta de alertas no grupo');
await handleGroupMessage(mockSocket, { key: { remoteJid: alertsToggleGroup, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: '!alertas ligar' } });
assert.equal(getGroupConfig(alertsToggleGroup).features.goutyAlerts, true, 'ADM pode ligar consulta de alertas no grupo');

// Uma localização compartilhada dispara a consulta sem exigir que as proteções gerais estejam ativas.
const locationGroup = '120363000000000022@g.us';
let locationLookupCount = 0;
const previousAlertClient = configureGoutyAlertaClient({ query: async (lat, lng, radius) => {
  locationLookupCount += 1;
  assert.equal(lat, -1.455);
  assert.equal(lng, -48.49);
  assert.equal(radius, 10);
  return { count: 1, radiusKm: 10, alerts: [{ t: 'blitz', distanceMeters: 750, ad: 'Avenida de teste', ts: Date.now(), ok: 1 }] };
} });
await handleGroupMessage(mockSocket, {
  key: { remoteJid: locationGroup, participant: target, id: 'location-msg-1' },
  message: { locationMessage: { degreesLatitude: -1.455, degreesLongitude: -48.49 } }
});
assert.equal(locationLookupCount, 1, 'localização compartilhada consulta o GOUTY ALERTA');
assert.ok(actionCalls.some(call => call[0] === 'sendMessage' && call[1] === locationGroup && String(call[2]?.text || '').includes('GOUTY ALERTA')),
  'resultado da consulta é enviado ao grupo');
configureGoutyAlertaClient(previousAlertClient);

const groupAdminGroup = '120363000000000008@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: groupAdminGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!pedidos' }
});
assert.equal(actionCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('PEDIDOS DE ENTRADA')), true, 'lista de pedidos de entrada é apresentada');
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
assert.ok(denialCalls.some(call => call[0] === 'sendMessage' && String(call[2]?.text || '').includes('exclusivo dos administradores')), 'membro comum recebe mensagem explicando a falta de permissão');

await store.saveStore();
fs.rmSync(process.env.GOUTY_DATA_DIR, { recursive: true, force: true });
console.log('TESTES APROVADOS: administração de grupos, comandos em português, localização WhatsApp, integração GOUTY ALERTA, controle remoto por PV do proprietário, autorização separada do número do bot, seleção persistente de grupos, envio de APK, menções, proteções de grupo, permissões, painel e persistência.');
