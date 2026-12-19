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
const { getMessageText, matchesOwner, performGroupAction, handleGroupMessage, handleGroupParticipantsUpdate, handleGroupJoinRequest, getCachedGroupMetadata } = moderation;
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

const OWNER = '5591991234567';
assert.equal(getStore().settings.ownerNumber, '', 'distribuição não contém telefone pessoal');
getStore().settings.ownerNumber = OWNER;

const groupId = '120363000000000000@g.us';
const config = getGroupConfig(groupId);
assert.equal(config.active, false, 'grupos começam pausados');
assert.equal(Object.values(config.features).some(Boolean), false, 'proteções começam desligadas');
updateGroupConfig(groupId, { active: true, features: { antiLink: true, antiFlood: true } });
assert.equal(getGroupConfig(groupId).features.antiLink, true);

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

const botId = '5591888888888@s.whatsapp.net';
const target = '5511999999999@s.whatsapp.net';
const admin = '551188888888@s.whatsapp.net';
const actionCalls = [];
const mockSocket = {
  user: { id: botId },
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

// Comandos principais em português simples e opções ligar/desligar.
const portugueseGroup = '120363000000000014@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: portugueseGroup, participant: `${OWNER}@s.whatsapp.net` },
  message: { conversation: '!anti-link ligar' }
});
assert.equal(getGroupConfig(portugueseGroup).features.antiLink, true, 'atalho anti-link liga a proteção');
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
assert.equal(getGroupConfig(inactiveWhenNotAdmin).active, false, 'proteções pausam se o bot perder admin');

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
console.log('TESTES APROVADOS: reconhecimento de ADM, atalhos em português, bloqueio de membros comuns, banimento, remoção, promoção, permissões do bot, convites, avisos, silenciamento, proteção contra spam, pedidos de entrada, aprovação, mensagens temporárias, painel e salvamento de dados.');
