import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.GOUTY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gouty-dev-test-'));
const { initStore, getStore, getGroupConfig, updateGroupConfig, addStrike, getStrikes, clearStrikes } = await import('../src/store.js');
const { getMessageText, matchesOwner, performGroupAction, handleGroupMessage } = await import('../src/moderation.js');
initStore();

const { classifyDisconnect, reconnectDelay, normalizePhone, isValidPhone } = await import('../src/connection-policy.js');
const testDisconnectReasons = { loggedOut: 401, restartRequired: 515, connectionReplaced: 440, badSession: 500, multideviceMismatch: 411, forbidden: 403 };
assert.equal(classifyDisconnect(testDisconnectReasons.loggedOut, testDisconnectReasons).retry, false);
assert.equal(classifyDisconnect(testDisconnectReasons.restartRequired, testDisconnectReasons).kind, 'restart_required');
assert.equal(classifyDisconnect(testDisconnectReasons.connectionReplaced, testDisconnectReasons).retry, false);
assert.equal(classifyDisconnect(408, testDisconnectReasons).retry, true);
assert.equal(reconnectDelay(0), 3000);
assert.equal(reconnectDelay(2), 12000);
assert.equal(reconnectDelay(0, 'restart_required'), 800);
assert.equal(normalizePhone('+55 (91) 99999-9999'), '5591999999999');
assert.equal(isValidPhone('5591999999999'), true);
assert.equal(isValidPhone('abc'), false);

const TEST_OWNER_PHONE = '5591991234567';
assert.equal(getStore().settings.ownerNumber, '', 'a distribuição pública não inclui telefone pessoal do proprietário');
getStore().settings.ownerNumber = TEST_OWNER_PHONE;

const groupId = '120363000000000000@g.us';
const config = getGroupConfig(groupId);
assert.equal(config.active, false, 'grupos iniciam pausados');
assert.equal(Object.values(config.features).some(Boolean), false, 'proteções começam desligadas');
assert.equal(getStore().settings.ownerNumber, TEST_OWNER_PHONE);

updateGroupConfig(groupId, { active: true, features: { antiLink: true } });
assert.equal(getGroupConfig(groupId).features.antiLink, true);

const member = '5511999999999@s.whatsapp.net';
assert.equal(addStrike(groupId, member, 'teste'), 1);
assert.equal(getStrikes(groupId, member).length, 1);
clearStrikes(groupId, member);
assert.equal(getStrikes(groupId, member).length, 0);

assert.equal(getMessageText({ conversation: 'mensagem de grupo' }), 'mensagem de grupo');
assert.equal(getMessageText({ extendedTextMessage: { text: '!menu' } }), '!menu');
const ownerMetadata = { participants: [{ id: `${TEST_OWNER_PHONE}@s.whatsapp.net`, phoneNumber: TEST_OWNER_PHONE, admin: 'admin' }] };
assert.equal(matchesOwner(`${TEST_OWNER_PHONE}@s.whatsapp.net`, ownerMetadata), true);

const botJid = '5591888888888@s.whatsapp.net';
const targetJid = '5511999999999@s.whatsapp.net';
const adminJid = '5511888888888@s.whatsapp.net';
const actionCalls = [];
const mockSocket = {
  user: { id: botJid },
  groupMetadata: async () => ({ participants: [
    { id: botJid, phoneNumber: '5591888888888', admin: 'admin' },
    { id: `${TEST_OWNER_PHONE}@s.whatsapp.net`, phoneNumber: TEST_OWNER_PHONE, admin: 'admin' },
    { id: targetJid, phoneNumber: '5511999999999', admin: null },
    { id: adminJid, phoneNumber: '551188888888', admin: 'admin' }
  ] }),
  sendMessage: async (...args) => actionCalls.push(['sendMessage', ...args]),
  groupParticipantsUpdate: async (...args) => actionCalls.push(['groupParticipantsUpdate', ...args])
};

const actionGroup = '120363000000000002@g.us';
const warning = await performGroupAction(mockSocket, actionGroup, 'warn', { target: targetJid, reason: 'Teste' });
assert.equal(warning.strikes, 1);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'kick', { target: `${TEST_OWNER_PHONE}@s.whatsapp.net` }), /protegido/i);
await assert.rejects(performGroupAction(mockSocket, actionGroup, 'warn', { target: adminJid }), /administrador/i);
await performGroupAction(mockSocket, actionGroup, 'promote', { target: targetJid });
assert.equal(actionCalls.some(call => call[0] === 'groupParticipantsUpdate'), true);

const activationGroup = '120363000000000003@g.us';
await handleGroupMessage(mockSocket, {
  key: { remoteJid: activationGroup, participant: `${TEST_OWNER_PHONE}@s.whatsapp.net` },
  message: { conversation: '!ativarbot' }
});
assert.equal(getGroupConfig(activationGroup).active, true, 'admin pode ativar o bot quando o bot também é admin');
await handleGroupMessage(mockSocket, {
  key: { remoteJid: activationGroup, participant: `${TEST_OWNER_PHONE}@s.whatsapp.net` },
  message: { conversation: '!desativarbot' }
});
assert.equal(getGroupConfig(activationGroup).active, false, 'admin pode pausar o gerenciamento');

let privateMetadataCalls = 0;
await handleGroupMessage({ groupMetadata: async () => { privateMetadataCalls += 1; } }, {
  key: { remoteJid: '5511999999999@s.whatsapp.net', participant: member },
  message: { conversation: '!menu' }
});
assert.equal(privateMetadataCalls, 0, 'mensagens privadas são ignoradas antes de consultar grupo');

const inactiveWhenNotAdmin = '120363000000000004@g.us';
updateGroupConfig(inactiveWhenNotAdmin, { active: true });
const noAdminSocket = {
  user: { id: botJid },
  groupMetadata: async () => ({ participants: [{ id: botJid, admin: null }, { id: targetJid, admin: null }] }),
  sendMessage: async () => {}
};
await handleGroupMessage(noAdminSocket, {
  key: { remoteJid: inactiveWhenNotAdmin, participant: targetJid },
  message: { conversation: 'link sem permissão' }
});
assert.equal(getGroupConfig(inactiveWhenNotAdmin).active, false, 'gerenciamento pausa se o bot perder admin');

await (await import('../src/store.js')).saveStore();
fs.rmSync(process.env.GOUTY_DATA_DIR, { recursive: true, force: true });
console.log('SELFTEST OK: grupos exclusivos, ativação/pausa, permissões, proprietário, advertências e persistência.');
