import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { goutyAlertaClient, formatNearbyAlerts, distanceMeters } from './gouty-alerta.js';
let alertaClient = goutyAlertaClient;
export function configureGoutyAlertaClient(client) { const previous = alertaClient; alertaClient = client || goutyAlertaClient; return previous; }
import {
  BOT_CONFIG, getStore, getGroupConfig, updateGroupConfig, logEvent,
  addStrike, getStrikes, clearStrikes, addBan, removeBan, getBans,
  isBanned, setMute, removeMute, getMute, getMutes, getOwnerSelectedGroup, setOwnerSelectedGroup,
  TARGET_GROUP_ID, isTargetGroup, isAllowedGroup
} from './store.js';

const floodMap = new Map();
const repeatedMap = new Map();
const recentMessages = new Map();
const metadataCache = new Map();
const botAdminNotice = new Set();
const METADATA_TTL = 20_000;
const MAX_PURGE = 50;
const locationCooldown = new Map();
const groupLocationThrottle = new Map();
const blitzAlertCooldown = new Map();
const LOCATION_REPEAT_MS = 120_000;
const LOCATION_MOVE_METERS = 250;
const LOCATION_GROUP_MIN_MS = 2_500;
const BOT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOUTY_ALERTA_APK = path.join(BOT_ROOT, 'media', 'GOUTY-ALERTA-1.0.32.apk');

const digits = value => String(value || '').replace(/\D/g, '');
const bareJid = jid => String(jid || '').split('@')[0].split(':')[0];
const isGroup = jid => String(jid || '').endsWith('@g.us');
const isAdminParticipant = participant => {
  if (!participant || typeof participant !== 'object') return false;
  const role = String(participant.admin ?? participant.role ?? '').toLowerCase();
  return ['admin', 'superadmin', 'administrator', 'owner'].includes(role)
    || participant.admin === true
    || participant.isAdmin === true
    || participant.isSuperAdmin === true;
};
const unwrap = message => {
  let current = message || {};
  for (let i = 0; i < 7; i += 1) {
    const key = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage', 'deviceSentMessage'].find(name => current?.[name]?.message);
    if (!key) break;
    current = current[key].message;
  }
  return current || {};
};

export function getMessageText(message) {
  const m = unwrap(message);
  return m.conversation
    || m.extendedTextMessage?.text
    || m.imageMessage?.caption
    || m.videoMessage?.caption
    || m.documentMessage?.caption
    || m.documentWithCaptionMessage?.message?.documentMessage?.caption
    || m.buttonsResponseMessage?.selectedDisplayText
    || m.buttonsResponseMessage?.selectedButtonId
    || m.listResponseMessage?.title
    || m.listResponseMessage?.singleSelectReply?.selectedRowId
    || m.templateButtonReplyMessage?.selectedDisplayText
    || m.templateButtonReplyMessage?.selectedId
    || '';
}

function getContextInfo(message) {
  const m = unwrap(message);
  for (const value of Object.values(m)) {
    if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo;
  }
  return {};
}

function getMessageMentions(message) {
  const mentions = getContextInfo(message).mentionedJid;
  return Array.isArray(mentions) ? mentions : [];
}

function isGroupStatusPost(msg) {
  const content = unwrap(msg?.message);
  return Boolean(msg?.isGroupStatus || content.groupStatusMessageV2);
}

function isGroupStatusMention(message) {
  return Boolean(unwrap(message).groupStatusMentionMessage);
}

function isForwardedMessage(message) {
  const context = getContextInfo(message);
  return context.isForwarded === true || Number(context.forwardingScore || 0) > 0;
}

function isViewOnceMessage(message) {
  let current = message || {};
  for (let i = 0; i < 7; i += 1) {
    const key = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage', 'deviceSentMessage'].find(name => current?.[name]?.message);
    if (!key) break;
    if (key.startsWith('viewOnce')) return true;
    current = current[key].message;
  }
  return false;
}

function messageType(message) {
  const m = unwrap(message);
  const types = [
    ['imageMessage', 'imagem'], ['videoMessage', 'vídeo'], ['audioMessage', 'áudio'],
    ['documentMessage', 'documento'], ['stickerMessage', 'figurinha'], ['ptvMessage', 'vídeo'],
    ['contactMessage', 'contato'], ['contactsArrayMessage', 'contatos'], ['locationMessage', 'localização'],
    ['liveLocationMessage', 'localização ao vivo'], ['productMessage', 'produto'], ['pollCreationMessage', 'enquete'],
    ['pollCreationMessageV2', 'enquete'], ['pollCreationMessageV3', 'enquete']
  ];
  return types.find(([key]) => m[key])?.[1] || '';
}

export function extractSharedLocation(message) {
  const m = unwrap(message);
  const candidates = [
    m.locationMessage,
    m.liveLocationMessage,
    m.liveLocationMessage?.location
  ].filter(value => value && typeof value === 'object');
  for (const location of candidates) {
    const lat = Number(location.degreesLatitude ?? location.latitude ?? location.lat);
    const lng = Number(location.degreesLongitude ?? location.longitude ?? location.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng, live: Boolean(m.liveLocationMessage) };
    }
  }
  return null;
}

function shouldQuerySharedLocation(groupId, senderId, location, now = Date.now()) {
  const userKey = `${groupId}:${senderId}`;
  const previous = locationCooldown.get(userKey);
  if (previous) {
    const elapsed = now - previous.at;
    const moved = distanceMeters(previous.lat, previous.lng, location.lat, location.lng);
    if (elapsed < LOCATION_REPEAT_MS && moved < LOCATION_MOVE_METERS) return false;
    if (elapsed < 20_000) return false;
  }
  const groupLast = groupLocationThrottle.get(groupId) || 0;
  if (now - groupLast < LOCATION_GROUP_MIN_MS) return false;
  locationCooldown.set(userKey, { lat: location.lat, lng: location.lng, at: now });
  groupLocationThrottle.set(groupId, now);
  return true;
}

function normalizeJid(value) {
  return String(value || '').trim().toLowerCase().replace(/:\d+(?=@)/g, '');
}

function identityParts(value) {
  if (Array.isArray(value)) return value.flatMap(identityParts);
  if (!value) return [];
  if (typeof value === 'object') {
    const entries = [
      ['id', value.id], ['jid', value.jid], ['lid', value.lid],
      ['phoneNumber', value.phoneNumber], ['participantAlt', value.participantAlt],
      ['participantPn', value.participantPn], ['participantLid', value.participantLid]
    ];
    return entries.flatMap(([field, raw]) => {
      if (!raw) return [];
      const normalized = normalizeJid(raw);
      const out = [normalized];
      // Only phone-number fields and standard phone JIDs are compared numerically.
      // An @lid identifier is never interpreted as a phone number.
      if (field === 'phoneNumber' || normalized.endsWith('@s.whatsapp.net')) {
        const number = digits(normalized);
        if (number.length >= 10 && number.length <= 15) out.push(`phone:${number}`);
      }
      return out;
    });
  }
  const normalized = normalizeJid(value);
  if (!normalized) return [];
  const out = [normalized];
  if (normalized.endsWith('@s.whatsapp.net') || !normalized.includes('@')) {
    const number = digits(normalized);
    if (number.length >= 10 && number.length <= 15) out.push(`phone:${number}`);
  }
  return out;
}

function sameParticipant(a, b) {
  const left = new Set(identityParts(a));
  return identityParts(b).some(value => left.has(value));
}

function findParticipant(metadata, jid) {
  if (!jid) return null;
  const candidates = Array.isArray(jid) ? jid : [jid];
  return (metadata?.participants || []).find(participant => candidates.some(candidate => sameParticipant(participant, candidate))) || null;
}

function isConfiguredOwnerIdentity(candidate) {
  const ownerNumber = digits(getStore().settings.ownerNumber);
  if (!ownerNumber) return false;
  return identityParts(candidate).some(part => {
    if (!part.startsWith('phone:')) return false;
    const number = part.slice(6);
    // Aceita o formato salvo com DDI 55 e o formato nacional de 11 dígitos informado pelo dono.
    return number === ownerNumber
      || (ownerNumber.length === 11 && number === `55${ownerNumber}`)
      || (ownerNumber.length === 13 && ownerNumber.startsWith('55') && number === ownerNumber.slice(2));
  });
}

function matchesOwner(jid, metadata) {
  const candidates = Array.isArray(jid) ? jid : [jid];
  if (candidates.some(isConfiguredOwnerIdentity)) return true;
  const member = findParticipant(metadata, candidates);
  return Boolean(member && isConfiguredOwnerIdentity(member));
}

function isGroupOwnerParticipant(participant, metadata) {
  if (!participant || !metadata) return false;
  return [metadata.owner, metadata.ownerPn].filter(Boolean).some(owner => sameParticipant(participant, owner));
}

function isGroupAdminParticipant(participant, metadata) {
  return isAdminParticipant(participant) || isGroupOwnerParticipant(participant, metadata);
}

function groupAdmins(metadata) {
  return (metadata?.participants || []).filter(participant => isGroupAdminParticipant(participant, metadata));
}

function isProtectedAdmin(participant, metadata) {
  return isGroupAdminParticipant(participant, metadata) || matchesOwner(participant, metadata);
}

function isBotAdmin(socket, metadata) {
  const botCandidates = [socket?.user?.id, socket?.user?.lid, socket?.user?.phoneNumber].filter(Boolean);
  return isGroupAdminParticipant(findParticipant(metadata, botCandidates), metadata);
}

function isAuthorized(socket, metadata, sender) {
  return matchesOwner(sender, metadata) || isGroupAdminParticipant(findParticipant(metadata, sender), metadata);
}

async function getMetadata(socket, groupId, force = false) {
  const cached = metadataCache.get(groupId);
  if (!force && cached && Date.now() - cached.at < METADATA_TTL) return cached.value;
  const value = await socket.groupMetadata(groupId);
  metadataCache.set(groupId, { at: Date.now(), value });
  return value;
}

export function getCachedGroupMetadata(groupId) {
  const cached = metadataCache.get(groupId);
  if (!cached || Date.now() - cached.at >= METADATA_TTL) return undefined;
  return cached.value;
}

function resolveRequestParticipant(message, args) {
  const context = getContextInfo(message);
  const mentioned = context.mentionedJid?.[0];
  const quoted = context.participant;
  const raw = mentioned || quoted || String(args?.[0] || '').replace(/^@/, '');
  if (!raw) return null;
  if (String(raw).includes('@')) return String(raw);
  const number = digits(raw);
  return /^\d{10,15}$/.test(number) ? `${number}@s.whatsapp.net` : null;
}

function parseEphemeralSeconds(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (['off', 'desativado', 'desligado', 'desligar', '0'].includes(raw)) return 0;
  const choices = { '24h': 86_400, '1d': 86_400, '7d': 604_800, '90d': 7_776_000 };
  if (choices[raw]) return choices[raw];
  const duration = parseDuration(raw, null);
  return duration ? Math.floor(duration / 1000) : null;
}

function resolveTarget(message, args, metadata) {
  const context = getContextInfo(message);
  const mentioned = context.mentionedJid?.[0];
  const quoted = context.participant;
  const raw = mentioned || quoted || (args?.[0] ? String(args[0]).replace(/^@/, '') : '');
  if (!raw) return null;
  const match = findParticipant(metadata, raw);
  if (match) return match.id || match.jid || match.lid || raw;
  const number = digits(raw);
  if (number) {
    const byPhone = (metadata?.participants || []).find(member => digits(member.phoneNumber || member.id || member.lid) === number);
    return byPhone?.id || byPhone?.jid || byPhone?.lid || `${number}@s.whatsapp.net`;
  }
  return null;
}

function getCommandTail(text, command, message) {
  let tail = String(text || '').replace(/^\S+\s*/, '').trim();
  const mentions = getMessageMentions(message);
  if (mentions.length) {
    for (const mention of mentions) tail = tail.replace(new RegExp(`@?${escapeRegExp(bareJid(mention))}`, 'g'), ' ');
  } else if (!getContextInfo(message).participant && /^@?\d{10,15}(?:\s|$)/.test(tail)) {
    tail = tail.replace(/^@?\d{10,15}\s*/, '');
  }
  return tail.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
}

function isBlitzReport(value) {
  const text = normalizeText(value);
  if (!text) return false;
  return /\bblitz(?:es)?\b|\bbarreira(?:\s+policial)?\b|\bfiscalizacao(?:\s+(?:de\s+)?(?:transito|veicular))?\b|\bponto\s+de\s+fiscalizacao\b|\boperacao\s+(?:policial|rodoviaria|de\s+transito|(?:da\s+)?prf)\b|\bprf\b|\bdetran\b|\blei\s+seca\b|\bpolicia\s+rodoviaria\b|\bpoliciamento\s+rodoviario\b|\bradar(?:\s+movel)?\b|\bposto\s+(?:(?:da\s+)?prf|policial)\b|\bguarda\s+municipal\s+na\s+(?:avenida|via|rodovia)\b/.test(text);
}

// A question mark is the clearest signal. Also recognize common Portuguese
// question openings when users omit punctuation in WhatsApp messages.
export function isBlitzQuestion(value) {
  const raw = String(value || '');
  if (/[?？]/u.test(raw)) return true;
  const text = normalizeText(raw);
  if (!text) return false;
  return /^(?:alguem(?:\s+ai)?\s+(?:sabe|viu|tem\s+noticia)|sera\s+que|onde\s+(?:tem|fica|esta|passa|ta)|quando\s+(?:tem|vai\s+ter|foi)|como\s+(?:esta|ta)|qual\s+(?:o|a|os|as)|quem\s+(?:viu|sabe)|existe\s+(?:alguma\s+)?(?:blitz|fiscalizacao)|vai\s+ter\s+(?:alguma\s+)?(?:blitz|fiscalizacao)|tem\s+(?:alguma|algum)\s+(?:blitz|fiscalizacao)|alguem\s+consegue\s+confirmar|alguem\s+sabe\s+se)\b/.test(text);
}

function mentionJidForParticipant(participant) {
  const raw = participant?.id || participant?.jid || participant?.lid || participant?.phoneNumber;
  if (!raw) return null;
  const value = String(raw).trim();
  if (value.includes('@')) return value;
  const number = digits(value);
  return number ? `${number}@s.whatsapp.net` : null;
}

function configuredOwnerNumberVariants() {
  const configured = digits(getStore().settings.ownerNumber);
  if (!configured) return [];
  const national = configured.startsWith('55') && configured.length > 11 ? configured.slice(2) : configured;
  const international = configured.startsWith('55') ? configured : `55${configured}`;
  return [...new Set([configured, national, international])];
}

function configuredOwnerRecipient(metadata) {
  const variants = configuredOwnerNumberVariants();
  if (!variants.length) return null;
  const owner = findParticipant(metadata, variants);
  if (owner) return mentionJidForParticipant(owner);
  // WhatsApp group mentions require the international PN form. A member
  // visible as @lid is preferred above; this fallback covers PN-only records.
  const phone = variants.find(value => value.startsWith('55')) || variants[0];
  return phone ? `${phone}@s.whatsapp.net` : null;
}

function blitzAdminRecipients(metadata, socket, ownerOnly = false) {
  const ownerRecipient = configuredOwnerRecipient(metadata);
  const botIdentities = [socket?.user?.id, socket?.user?.lid, socket?.user?.phoneNumber].filter(Boolean);
  const candidates = ownerOnly
    ? [ownerRecipient]
    : [...groupAdmins(metadata), ownerRecipient];
  const seen = new Set();
  return candidates.map(candidate => typeof candidate === 'string' ? candidate : mentionJidForParticipant(candidate))
    .filter(Boolean)
    .filter(jid => !sameParticipant(jid, botIdentities))
    .filter(jid => {
      const key = identityParts(jid).find(part => part.startsWith('phone:')) || normalizeJid(jid);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

async function notifyBlitzAdmins(socket, groupId, metadata, msg, detail, options = {}) {
  const now = Date.now();
  // Deduplicate retries of the same WhatsApp message, but never suppress a
  // different report from the same or another member in a busy blitz group.
  const messageId = String(msg?.key?.id || '');
  const alertKey = messageId ? `${groupId}:${messageId}` : '';
  if (alertKey && blitzAlertCooldown.has(alertKey)) return false;
  const ownerOnly = options.ownerOnly === true;
  const recipients = blitzAdminRecipients(metadata, socket, ownerOnly);
  const text = String(detail || '').trim().slice(0, 300);
  const mentionTokens = recipients.map(jid => `@${bareJid(jid)}`).join(' ');
  const message = [
    ownerOnly ? '❓ *PERGUNTA SOBRE POSSÍVEL BLITZ*' : '🚨 *POSSÍVEL INFORME DE BLITZ*',
    ownerOnly
      ? 'Uma pessoa perguntou sobre fiscalização ou blitz. O aviso foi direcionado somente ao proprietário para verificar.'
      : 'Um membro compartilhou uma informação afirmativa relacionada a fiscalização ou blitz. A equipe foi marcada para conferir.',
    text ? `📌 Mensagem: ${text}` : '',
    recipients.length
      ? `${ownerOnly ? '👤 Verificação do dono:' : '🛡️ Verificação da equipe:'} ${mentionTokens}\n${ownerOnly ? 'O proprietário deve confirmar a informação antes de repassar.' : 'Administradores: confiram antes de confirmar ou repassar.'}`
      : (ownerOnly ? '⚠️ Não consegui resolver a menção do proprietário configurado.' : '⚠️ Não consegui identificar os administradores para marcar. Confiram a lista de ADM com !admins.'),
    '_O GOUTY GUARD apenas sinaliza para conferência; não confirma que a blitz existe._'
  ].filter(Boolean).join('\n');
  try {
    await socket.sendMessage(groupId, { text: message, ...(recipients.length ? { mentions: recipients } : {}) }, msg ? { quoted: msg } : {});
    if (alertKey) {
      blitzAlertCooldown.set(alertKey, now);
      if (blitzAlertCooldown.size > 2000) {
        const oldest = [...blitzAlertCooldown.keys()].slice(0, blitzAlertCooldown.size - 1500);
        for (const key of oldest) blitzAlertCooldown.delete(key);
      }
    }
    logEvent('informe-blitz', ownerOnly
      ? 'Pergunta sobre blitz encaminhada somente ao proprietário para verificação.'
      : 'Informe afirmativo de blitz encaminhado à equipe administrativa para verificação.', 'info', { groupId });
    return true;
  } catch (error) {
    logEvent('informe-blitz', `Não foi possível marcar os administradores: ${error.message}`, 'warning', { groupId });
    return false;
  }
}

function parseToggle(value) {
  const normalized = normalizeText(value);
  if (['ligar', 'ligado', 'ativar', 'ativado', 'sim', 's', 'on', '1'].includes(normalized)) return true;
  if (['desligar', 'desligado', 'desativar', 'desativado', 'nao', 'n', 'off', '0'].includes(normalized)) return false;
  return null;
}

function extractUrls(text) {
  // Accept full URLs, www links and bare domains (example.com/path).
  // This catches common WhatsApp shares that omit the protocol prefix.
  const value = String(text || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"']+|(?<![\w@])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63})(?::\d{2,5})?(?:\/[^\s<>"']*)?|(?<![\w@])(?:\d{1,3}\.){3}\d{1,3}(?::\d{2,5})?(?:\/[^\s<>"']*)?/giu;
  return value.match(pattern) || [];
}

function isAllowedLink(raw, config) {
  let url;
  try { url = new URL(raw.startsWith('www.') ? `https://${raw}` : (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)); }
  catch { return false; }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const allowed = [...(config.allowedDomains || []), ...(config.allowedLinks || [])]
    .map(item => String(item).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0])
    .filter(Boolean);
  return allowed.some(domain => host === domain || host.endsWith(`.${domain}`));
}

function rememberMessage(groupId, key) {
  if (!key?.id) return;
  if (!recentMessages.has(groupId)) recentMessages.set(groupId, []);
  const items = recentMessages.get(groupId);
  items.push(key);
  if (items.length > MAX_PURGE) items.splice(0, items.length - MAX_PURGE);
}

async function deleteMessage(socket, groupId, key, options = {}) {
  try {
    await socket.sendMessage(groupId, { delete: key }, options);
    return true;
  } catch (error) {
    logEvent('moderação', `Não foi possível apagar mensagem: ${error.message}`, 'warning', { groupId });
    return false;
  }
}

function formatDuration(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds >= 86400) return `${Math.ceil(seconds / 86400)} dia(s)`;
  if (seconds >= 3600) return `${Math.ceil(seconds / 3600)} hora(s)`;
  if (seconds >= 60) return `${Math.ceil(seconds / 60)} minuto(s)`;
  return `${seconds} segundo(s)`;
}

function parseDuration(value, fallback = 10 * 60_000) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return fallback;
  const match = raw.match(/^(\d{1,5})(s|m|min|h|d)?$/);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2] || 'm';
  const factor = unit === 's' ? 1000 : ['m', 'min'].includes(unit) ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
  const result = n * factor;
  return result >= 1000 && result <= 30 * 86_400_000 ? result : null;
}


function assertActionResult(result, actionLabel) {
  const rows = Array.isArray(result) ? result : (result ? [result] : []);
  const failed = rows.find(item => item?.status !== undefined && !['200', '201'].includes(String(item.status)));
  if (failed) throw new Error(`O WhatsApp recusou ${actionLabel} (status ${String(failed.status)}). Confira a função de administrador do bot e a permissão do grupo.`);
  return rows;
}

function isProtectedTarget(target, metadata, socket) {
  const member = findParticipant(metadata, target);
  if (!member) return { ok: false, reason: 'Participante não encontrado neste grupo.' };
  if (isProtectedAdmin(member, metadata)) return { ok: false, reason: 'Administradores e proprietário estão protegidos.' };
  if (sameParticipant(member, [socket.user?.id, socket.user?.lid, socket.user?.phoneNumber].filter(Boolean))) return { ok: false, reason: 'O bot não pode executar ações contra a própria conta.' };
  return { ok: true, member };
}

function getStrikesFor(groupId, participantId) {
  const direct = getStrikes(groupId, participantId);
  if (direct.length) return direct;
  const wanted = bareJid(participantId);
  for (const [jid, rows] of Object.entries(getStore().strikes[groupId] || {})) {
    if (bareJid(jid) === wanted) return rows;
  }
  return [];
}

async function applyWarning(socket, groupId, target, reason, config, actor = 'GOUTY GUARD', metadata = null) {
  // Final safety net: no automatic or manual warning may target a group admin
  // or the configured bot owner, even if a caller forgets the role check.
  const targetMember = metadata ? findParticipant(metadata, target) : null;
  if (matchesOwner(target, metadata) || isGroupAdminParticipant(targetMember, metadata)) {
    logEvent('moderação-isenta', `Advertência ignorada para administrador/proprietário: ${bareJid(target)}`, 'info', { groupId, participantId: target });
    return 0;
  }
  const count = addStrike(groupId, target, reason, actor);
  const username = bareJid(target);
  // Automatic moderation is warning-only. Reaching the strike threshold never
  // triggers a removal or ban; only an explicit owner command can ban.
  await socket.sendMessage(groupId, {
    text: `⚠️ @${username}, advertência registrada nº ${count}.\nMotivo: ${reason}\nPolítica automática: somente advertência.`,
    mentions: [target]
  });
  logEvent('advertência', `${username}: ${reason} (advertência ${count})`, 'warning', { groupId, participantId: target });
  return count;
}

function protectionCounts(features = {}) {
  const available = Object.entries(features).filter(([key]) => !['antiMedia', 'antiForward', 'goutyAlerts'].includes(key));
  return { enabled: available.filter(([, value]) => value).length, total: available.length };
}

function configSummary(config) {
  const labels = {
    antiLink: 'Bloqueio de links', antiInvite: 'Bloqueio de convites', antiFlood: 'Controle de mensagens em excesso', antiRepeat: 'Bloqueio de repetição',
    antiWords: 'Bloqueio de palavras', antiMention: 'Limite de marcações', antiStatus: 'Bloqueio de Status no grupo e avisos de menção',
    antiPoll: 'Bloqueio de enquetes', antiContact: 'Bloqueio de cartões de contato', antiSticker: 'Bloqueio de figurinhas',
    antiViewOnce: 'Bloqueio de visualização única',
    welcome: 'Boas-vindas', goodbye: 'Despedida', goutyAlerts: 'Consulta GOUTY ALERTA ao receber localização'
  };
  return Object.entries(labels).map(([key, label]) => `${config.features?.[key] ? '🟢' : '⚪'} ${label}`).join('\n');
}

function commandMenu(prefix) {
  return [
    '╭━━〔 *GOUTY GUARD* 〕━━╮',
    '│ Administração simples de grupos',
    '╰━━━━━━━━━━━━━━━━━━━━━━╯',
    '',
    '*ATALHOS*',
    `• ${prefix}menu — ver este menu`,
    `• ${prefix}adm — conferir se você é ADM`,
    `• ${prefix}admins — listar todos os administradores`,
    `• ${prefix}modo-dono — ver proteção de dono/ADM`,
    `• ${prefix}estado — situação do bot`,
    `• ${prefix}grupo — informações do grupo`,
    '',
    '*MEMBROS*',
    `• ${prefix}banir @membro — banir (somente proprietário)`,
    `• ${prefix}tirar @membro — remover`,
    `• ${prefix}promover @membro — dar ADM`,
    `• ${prefix}rebaixar @membro — retirar ADM`,
    `• ${prefix}aviso @membro motivo — advertir`,
    `• ${prefix}calar @membro 10m — silenciar`,
    `• ${prefix}liberar @membro — retirar silêncio`,
    `• ${prefix}avisos @membro — ver avisos`,
    `• ${prefix}zeraravisos @membro — apagar avisos`,
    '',
    '*GRUPO*',
    `• ${prefix}abrir / ${prefix}fechar — liberar ou travar mensagens`,
    `• ${prefix}convite / ${prefix}novolink — link do grupo`,
    `• ${prefix}nome texto / ${prefix}desc texto`,
    `• ${prefix}regras / ${prefix}definir-regras texto`,
    `• ${prefix}marcar — marcar todos`,
    `• ${prefix}enviarapk — enviar o GOUTY ALERTA e marcar os membros (somente dono)`,
    `• ${prefix}pedidos / ${prefix}aprovar / ${prefix}recusar`,
    '',
    '*PROTEÇÃO*',
    `• ${prefix}anti-link ligar/desligar`,
    `• ${prefix}anti-convite ligar/desligar`,
    `• ${prefix}anti-spam ligar/desligar`,
    `• ${prefix}anti-repeticao ligar/desligar`,
    `• ${prefix}anti-palavra ligar/desligar`,
    `• ${prefix}anti-mencao ligar/desligar`,
    `• ${prefix}anti-status ligar/desligar — Status no grupo e avisos de menção`,
    `• ${prefix}anti-enquete ligar/desligar`,
    `• ${prefix}anti-contato ligar/desligar`,
    `• ${prefix}anti-figurinha ligar/desligar`,
    `• ${prefix}anti-visualizacaounica ligar/desligar`,
    `• ${prefix}bem-vindo ligar/desligar`,
    `• ${prefix}despedida ligar/desligar`,
    `• ${prefix}alertas ligar/desligar — consultar alertas em até 10 km quando alguém compartilhar localização`,
    '',
    '*BOT*',
    `• ${prefix}ativar / ${prefix}pausar`,
    `• ${prefix}config — ver configurações`,
    '',
    '_Use a marcação ou responda à mensagem do membro. Quem envia precisa ser ADM. Para ações no grupo, o GOUTY GUARD também precisa ser ADM._',
    '_ADM e proprietário são isentos da moderação automática. O GOUTY GUARD apenas adverte membros; somente o proprietário configurado pode usar !banir._',
    '_Nas proteções, use sempre: ligar ou desligar._'
  ].join('\n');
}

const COMMAND_ALIASES = Object.freeze({
  // Atalhos em português — forma recomendada.
  tirar: 'expulsar', remover: 'expulsar', exp: 'expulsar',
  aviso: 'advertir', advertencia: 'advertir', adv: 'advertir',
  calar: 'silenciar', silencio: 'silenciar', liberar: 'dessilenciar', soltar: 'dessilenciar',
  zeraravisos: 'zeraradv', limparavisos: 'zeraradv',
  convite: 'link', novolink: 'revogarlink', 'novo-link': 'revogarlink',
  'definir-regras': 'regras-set', definirregras: 'regras-set',
  desc: 'descricao', grupo: 'info', estado: 'status', veradmins: 'admins', administradores: 'admins', adms: 'admins', listaradmins: 'admins', 'lista-adm': 'admins', teste: 'ping',
  'modo-dono': 'mododono', donomodo: 'mododono',
  todos: 'marcar', marcar: 'marcar',
  ativar: 'ativarbot', pausar: 'desativarbot', iniciar: 'ativarbot', parar: 'desativarbot',
  'anti-link': 'antilink', 'anti-convite': 'anticonvite',
  'anti-spam': 'antiflood', 'anti-flood': 'antiflood',
  'anti-repeticao': 'antirepeticao', 'anti-palavra': 'antipalavra',
  'anti-midia': 'antimedia', 'anti-mencao': 'antimencao',
  'anti-status': 'antistatus', 'anti-enquete': 'antienquete', 'anti-contato': 'anticontato',
  'anti-figurinha': 'antifigurinha', 'anti-encaminhado': 'antiencaminhado',
  'anti-visualizacaounica': 'antivisualizacaounica', 'anti-visualizacao-unica': 'antivisualizacaounica',
  'bem-vindo': 'bemvindo', 'boas-vindas': 'bemvindo',
  // Compatibilidade com comandos antigos.
  b: 'banir', ban: 'banir', kick: 'expulsar', add: 'adicionar',
  prom: 'promover', up: 'promover', down: 'rebaixar', demote: 'rebaixar',
  warn: 'advertir', warns: 'avisos', clearwarns: 'zeraradv',
  mute: 'silenciar', unmute: 'dessilenciar',
  open: 'abrir', unlock: 'abrir', close: 'fechar', lock: 'fechar',
  newlink: 'revogarlink', url: 'link', cfg: 'config',
  on: 'ativarbot', off: 'desativarbot', peds: 'pedidos', yes: 'aprovar', no: 'recusar',
  me: 'admcheck', adm: 'admcheck', checkadm: 'admcheck',
  setrules: 'regras-set', rules: 'regras', name: 'nome',
  tag: 'marcar', del: 'apagar', antispam: 'antiflood', repeat: 'antirepeticao',
  words: 'antipalavra', media: 'antimedia', mention: 'antimencao',
  welcome: 'bemvindo', bye: 'despedida', allowlink: 'permitirlink',
  dellink: 'removerlink', addword: 'addpalavra', delword: 'delpalavra'
});

function canonicalCommand(raw) {
  const command = normalizeText(raw);
  return COMMAND_ALIASES[command] || command;
}

async function runCommand(socket, msg, groupId, sender, senderIdentity, metadata, config, command, args, fullText, options = {}) {
  if (!isAllowedGroup(groupId)) throw new Error(`Este bot atua exclusivamente no grupo ${TARGET_GROUP_ID}.`);
  const prefix = getStore().settings.prefix || BOT_CONFIG.prefix;
  const authorized = isAuthorized(socket, metadata, senderIdentity);
  const botAdmin = isBotAdmin(socket, metadata);
  const responseJid = options.replyJid || groupId;
  const reply = text => socket.sendMessage(responseJid, { text }, options.replyJid ? {} : { quoted: msg });
  if (['antimedia', 'antiencaminhado'].includes(command)) {
    return reply('ℹ️ Esta proteção foi removida do perfil de blitz. Fotos, vídeos, localizações e mensagens encaminhadas ficam liberados para os informes do grupo.');
  }
  const adminOnly = new Set([
    'ban', 'banir', 'desbanir', 'unban', 'banlist', 'kick', 'expulsar', 'promover', 'rebaixar', 'abrir', 'fechar',
    'trancar', 'destrancar', 'marcar', 'advertir', 'warn', 'avisos', 'warnings', 'zeraradv', 'resetar', 'mute', 'silenciar',
    'unmute', 'dessilenciar', 'mutes', 'limpar', 'regras-set', 'setregras', 'antilink', 'anticonvite', 'antiflood',
    'antirepeticao', 'antipalavra', 'antimedia', 'antimencao', 'antistatus', 'antienquete', 'anticontato',
    'antifigurinha', 'antiencaminhado', 'antivisualizacaounica', 'addpalavra', 'delpalavra', 'rmpalavra', 'palavras',
    'bemvindo', 'despedida', 'link', 'revogarlink', 'nome', 'descricao', 'apagar', 'del', 'ativarbot', 'desativarbot',
    'config', 'setboasvindas', 'setdespedida', 'setsaida', 'permitirlink', 'removerlink',
    'adicionar', 'pedidos', 'aprovar', 'aceitar', 'recusar', 'rejeitar', 'aprovacao', 'temporarias', 'entrada', 'getInvite', 'alertas'
  ]);
  if (command === 'enviarapk' && !matchesOwner(senderIdentity, metadata)) return reply('⛔ Somente o proprietário do GOUTY GUARD pode divulgar o APK.');
  if (['ban', 'banir'].includes(command) && !matchesOwner(senderIdentity, metadata)) return reply('⛔ Somente o proprietário do GOUTY GUARD pode banir participantes. Outros administradores podem apenas advertir.');
  if (adminOnly.has(command) && !authorized) return reply('⛔ Este comando é exclusivo dos administradores do grupo.');

  const requiresBotAdmin = new Set([
    'ban', 'banir', 'desbanir', 'unban', 'kick', 'expulsar', 'promover', 'rebaixar', 'abrir', 'fechar', 'trancar',
    'destrancar', 'limpar', 'link', 'revogarlink', 'nome', 'descricao', 'apagar', 'del', 'ativarbot', 'mute', 'silenciar',
    'adicionar', 'pedidos', 'aprovar', 'aceitar', 'recusar', 'rejeitar', 'aprovacao', 'temporarias', 'entrada', 'getInvite'
  ]);
  if (requiresBotAdmin.has(command) && !botAdmin) return reply('⚠️ Promova o GOUTY GUARD a administrador para executar esta ação.');

  if (['menu', 'ajuda', 'help'].includes(command)) return reply(commandMenu(prefix));
  if (command === 'ping') return reply('🏓 GOUTY GUARD funcionando.');
  if (command === 'mododono' || command === 'dono') {
    const admins = groupAdmins(metadata);
    return reply(`👑 *MODO DONO / ADMINISTRADORES*\nStatus: ✅ ATIVO\nAdministradores reconhecidos: ${admins.length}\nProteção automática: ADM e proprietário não recebem advertência nem têm mensagens moderadas.\nBanimento automático: DESATIVADO.\n!banir: exclusivo do proprietário configurado.\n\nUse !admins para ver quem o WhatsApp identifica como administrador.`);
  }
  if (command === 'admcheck') {
    const member = findParticipant(metadata, senderIdentity);
    const senderAdmin = matchesOwner(senderIdentity, metadata) || isGroupAdminParticipant(member, metadata);
    const senderLabel = member ? `@${bareJid(member.id || member.jid || member.lid || sender)}` : 'não identificado';
    return reply(`🔎 *VERIFICAÇÃO DE ADMINISTRADOR*\nVocê: ${senderAdmin ? '✅ ADMINISTRADOR' : '❌ NÃO reconhecido como ADM'}\nGOUTY GUARD: ${botAdmin ? '✅ ADMINISTRADOR' : '❌ NÃO é administrador'}\nParticipante: ${senderLabel}\n\nSe você acabou de receber ADM, envie o comando novamente em alguns segundos.`);
  }
  if (['status', 'statusbot'].includes(command)) {
    const { enabled, total } = protectionCounts(config.features);
    return reply(`╭━━〔 *GOUTY GUARD* 〕━━╮\n│ Grupo: ${metadata.subject || 'Sem nome'}\n│ Gerenciamento: ${config.active ? 'ATIVO' : 'PAUSADO'}\n│ Bot é ADM: ${botAdmin ? 'SIM' : 'NÃO'}\n│ Proteções: ${enabled}/${total}\n│ Membros: ${(metadata.participants || []).length}\n╰━━━━━━━━━━━━━━━━━━━━╯`);
  }
  if (command === 'alertas') {
    const enabled = parseToggle(args[0]);
    if (enabled === null) {
      return reply(`📍 Consulta do GOUTY ALERTA: ${config.features.goutyAlerts === false ? 'DESLIGADA' : 'LIGADA'}.\nQuando alguém compartilhar uma localização, o bot procura alertas ativos em até 10 km.\nUse ${prefix}alertas ligar ou ${prefix}alertas desligar.`);
    }
    updateGroupConfig(groupId, { features: { goutyAlerts: enabled } });
    config.features.goutyAlerts = enabled;
    return reply(enabled
      ? '✅ Consulta GOUTY ALERTA ligada. Ao receber uma localização, vou listar os alertas ativos em até 10 km.'
      : '⏸️ Consulta GOUTY ALERTA desligada neste grupo.');
  }

  if (command === 'ativarbot') {
    if (!botAdmin) return reply('⚠️ Primeiro promova o GOUTY GUARD a administrador deste grupo.');
    updateGroupConfig(groupId, { active: true, botIsAdmin: true });
    return reply('✅ GOUTY GUARD ativado. Anti-link, anti-convite, anti-flood e anti-repetição ficam ligados; mídia, encaminhamentos e filtros opcionais começam liberados. O bot apenas adverte membros comuns.');
  }
  if (command === 'desativarbot') {
    updateGroupConfig(groupId, { active: false });
    return reply('⏸️ Gerenciamento automático pausado neste grupo. Os comandos administrativos continuam disponíveis.');
  }
  if (command === 'config') {
    const option = String(args[0] || '').toLowerCase();
    const featureMap = {
      antilink: 'antiLink', anticonvite: 'antiInvite', antiflood: 'antiFlood', antirepeticao: 'antiRepeat',
      antipalavra: 'antiWords', antimencao: 'antiMention', antistatus: 'antiStatus',
      antienquete: 'antiPoll', anticontato: 'antiContact', antifigurinha: 'antiSticker',
      antivisualizacaounica: 'antiViewOnce', bemvindo: 'welcome', despedida: 'goodbye'
    };
    if (!option) return reply(`⚙️ *CONFIGURAÇÃO DO GRUPO*\n\n${configSummary(config)}\n\nUse ${prefix}anti-link ligar ou desligar.\nLimite de flood: ${config.maxMessages} mensagens / ${config.floodWindowSeconds}s\nLimite de menções: ${config.maxMentions}\nAdvertências: registro contínuo (sem expulsão ou banimento automático).\nBanimento manual: exclusivo do proprietário.`);
    const feature = featureMap[option];
    const enabled = parseToggle(args[1]);
    if (!feature || enabled === null) return reply(`Uso: ${prefix}config antilink ligar ou desligar.`);
    updateGroupConfig(groupId, { features: { [feature]: enabled } });
    return reply(`✅ ${option}: ${enabled ? 'ATIVADO' : 'DESATIVADO'}.`);
  }

  if (command === 'info') {
    const admins = groupAdmins(metadata).length;
    const { enabled, total } = protectionCounts(config.features);
    return reply(`📋 *${metadata.subject || 'Grupo'}*\nParticipantes: ${(metadata.participants || []).length}\nAdministradores: ${admins}\nGOUTY GUARD: ${config.active ? 'ativo' : 'pausado'}\nProteções: ${enabled}/${total}`);
  }
  if (command === 'admins') {
    const admins = groupAdmins(metadata);
    if (!admins.length) return reply('Não encontrei administradores neste grupo.');
    const labels = admins.map(p => {
      const jid = p.id || p.jid || p.lid || p.phoneNumber;
      const tags = [];
      if (isGroupOwnerParticipant(p, metadata)) tags.push('dono do grupo');
      if (isConfiguredOwnerIdentity(p)) tags.push('proprietário do GOUTY');
      if (String(p.admin || p.role || '').toLowerCase() === 'superadmin' || p.isSuperAdmin === true) tags.push('superadministrador');
      return `• @${bareJid(jid)}${tags.length ? ` — ${tags.join(' / ')}` : ' — administrador'}`;
    });
    const mentions = admins.map(mentionJidForParticipant).filter(Boolean);
    return socket.sendMessage(responseJid, { text: `🛡️ *ADMINISTRADORES IDENTIFICADOS (${admins.length})*\n${labels.join('\n')}\n\nTodos os administradores listados estão protegidos contra advertências automáticas.`, mentions }, options.replyJid ? {} : { quoted: msg });
  }
  if (command === 'regras') return reply(`📜 *REGRAS DO GRUPO*\n\n${config.rules || 'As regras ainda não foram configuradas.'}`);

  if (command === 'regras-set' || command === 'setregras') {
    const text = getCommandTail(fullText, command, msg.message);
    if (!text) return reply(`Uso: ${prefix}${command} escreva as regras do grupo.`);
    updateGroupConfig(groupId, { rules: text.slice(0, 3000) });
    return reply('✅ Regras atualizadas.');
  }
  if (command === 'nome' || command === 'descricao') {
    const value = args.join(' ').trim();
    if (!value) return reply(`Uso: ${prefix}${command} novo texto`);
    if (command === 'nome') {
      if (value.length > 100) return reply('O nome pode ter no máximo 100 caracteres.');
      await socket.groupUpdateSubject(groupId, value);
      updateGroupConfig(groupId, { name: value });
      return reply('✅ Nome do grupo atualizado.');
    }
    if (value.length > 2048) return reply('A descrição pode ter no máximo 2048 caracteres.');
    await socket.groupUpdateDescription(groupId, value);
    updateGroupConfig(groupId, { description: value });
    return reply('✅ Descrição atualizada.');
  }
  if (command === 'abrir' || command === 'destrancar') {
    await socket.groupSettingUpdate(groupId, 'not_announcement');
    return reply('🔓 Grupo aberto. Todos podem enviar mensagens.');
  }
  if (command === 'fechar' || command === 'trancar') {
    await socket.groupSettingUpdate(groupId, 'announcement');
    return reply('🔒 Grupo fechado. Somente administradores podem enviar mensagens.');
  }
  if (command === 'link') {
    const code = await socket.groupInviteCode(groupId);
    return reply(`🔗 *Link de convite*\nhttps://chat.whatsapp.com/${code}`);
  }
  if (command === 'revogarlink') {
    const code = await socket.groupRevokeInvite(groupId);
    return reply(`✅ Link anterior revogado.\nNovo link: https://chat.whatsapp.com/${code}`);
  }

  if (command === 'adicionar') {
    const number = digits(args[0]);
    if (!/^\d{10,15}$/.test(number)) return reply(`Uso: ${prefix}adicionar 5591999999999 (com DDI e DDD)`);
    const result = await socket.groupParticipantsUpdate(groupId, [`${number}@s.whatsapp.net`], 'add');
    const item = Array.isArray(result) ? result[0] : result;
    const status = String(item?.status || '');
    if (status && !['200', '201'].includes(status)) return reply(`⚠️ O WhatsApp não adicionou o participante (status ${status}). Talvez seja necessário enviar um convite.`);
    return reply(`✅ Solicitação de inclusão enviada para ${number}. O WhatsApp pode exigir aprovação ou convite do participante.`);
  }
  if (command === 'pedidos') {
    if (typeof socket.groupRequestParticipantsList !== 'function') return reply('⚠️ Esta versão da conexão não disponibiliza a lista de pedidos de entrada. Atualize as dependências do bot.');
    const result = await socket.groupRequestParticipantsList(groupId);
    const requests = Array.isArray(result) ? result : (result?.participants || result?.requests || []);
    if (!requests.length) return reply('✅ Não há pedidos de entrada pendentes.');
    const lines = requests.slice(0, 30).map((item, index) => {
      const jid = item.jid || item.id || item.participant || '';
      const method = item.request_method || item.method || 'solicitação';
      return `${index + 1}. ${jid ? `@${bareJid(jid)}` : 'Participante'} — ${method}`;
    });
    const mentions = requests.slice(0, 30).map(item => item.jid || item.id || item.participant).filter(Boolean);
    return socket.sendMessage(responseJid, { text: `📨 *PEDIDOS DE ENTRADA (${requests.length})*\n${lines.join('\n')}\n\nUse ${prefix}aprovar @membro ou ${prefix}recusar @membro.`, mentions }, options.replyJid ? {} : { quoted: msg });
  }
  if (['aprovar', 'aceitar', 'recusar', 'rejeitar'].includes(command)) {
    const participant = resolveRequestParticipant(msg.message, args);
    if (!participant) return reply(`Marque o participante ou informe o telefone. Exemplo: ${prefix}${command} 5591999999999`);
    const action = ['aprovar', 'aceitar'].includes(command) ? 'approve' : 'reject';
    const result = await socket.groupRequestParticipantsUpdate(groupId, [participant], action);
    const item = Array.isArray(result) ? result[0] : result;
    const status = String(item?.status || '');
    if (status && !['200', '201'].includes(status)) return reply(`⚠️ O WhatsApp não concluiu a solicitação (status ${status}). Confira se ela ainda está pendente.`);
    return reply(action === 'approve' ? `✅ Pedido de @${bareJid(participant)} aprovado.` : `🚫 Pedido de @${bareJid(participant)} recusado.`);
  }
  if (command === 'aprovacao') {
    const enabled = parseToggle(args[0]);
    if (enabled === null) return reply(`Uso: ${prefix}aprovacao ligar ou desligar.`);
    await socket.groupJoinApprovalMode(groupId, enabled ? 'on' : 'off');
    return reply(`✅ Aprovação de novos participantes ${enabled ? 'ATIVADA' : 'DESATIVADA'}.`);
  }
  if (command === 'temporarias') {
    const seconds = parseEphemeralSeconds(args[0]);
    if (seconds === null) return reply(`Uso: ${prefix}temporarias off, 24h, 7d ou 90d.`);
    await socket.groupToggleEphemeral(groupId, seconds);
    return reply(seconds ? `✅ Mensagens temporárias ativadas por ${formatDuration(seconds * 1000)}.` : '✅ Mensagens temporárias desativadas.');
  }
  if (command === 'entrada') {
    const value = String(args[0] || '').toLowerCase();
    if (!['todos', 'admins', 'todos-podem', 'somente-admins'].includes(value)) return reply(`Uso: ${prefix}entrada todos/admins`);
    const mode = ['admins', 'somente-admins'].includes(value) ? 'admin_add' : 'all_member_add';
    await socket.groupMemberAddMode(groupId, mode);
    return reply(mode === 'admin_add' ? '🔐 Somente administradores podem adicionar participantes.' : '👥 Todos os participantes podem adicionar pessoas.');
  }
  if (command === 'enviarapk') {
    if (!fs.existsSync(GOUTY_ALERTA_APK)) return reply('❌ Não encontrei o APK. Confira se media/GOUTY-ALERTA-1.0.32.apk está presente na instalação do bot.');
    const members = [...new Set((metadata.participants || [])
      .map(p => p.id || p.jid || p.lid)
      .filter(Boolean)
      .filter(jid => !sameParticipant(jid, [socket?.user?.id, socket?.user?.lid].filter(Boolean))))];
    if (!members.length) return reply('⚠️ Não encontrei participantes para marcar neste grupo.');

    const caption = [
      '╭━━━〔 *GOUTY ALERTA* 〕━━━╮',
      '🚨 *INFORMAÇÃO E ALERTA NA PALMA DA SUA MÃO*',
      '╰━━━━━━━━━━━━━━━━━━━━━━╯',
      '',
      '📲 O aplicativo *GOUTY ALERTA* está disponível para instalação!',
      'Baixe o arquivo APK anexado e tenha o aplicativo no seu celular.',
      '',
      '✅ *Como instalar:*',
      '1. Baixe o arquivo enviado nesta conversa.',
      '2. Abra o APK no seu aparelho Android.',
      '3. Autorize a instalação quando o Android solicitar.',
      '4. Conclua a instalação e abra o GOUTY ALERTA.',
      '',
      '🛡️ *GOUTY ALERTA — informação que ajuda a proteger.*',
      '_Instale somente se você reconhece e confia neste envio._'
    ].join('\n');

    await socket.sendMessage(groupId, {
      document: { url: GOUTY_ALERTA_APK },
      mimetype: 'application/vnd.android.package-archive',
      fileName: 'GOUTY-ALERTA-1.0.32.apk',
      caption
    });

    for (let offset = 0; offset < members.length; offset += 100) {
      const batch = members.slice(offset, offset + 100);
      const tags = batch.map(jid => `@${bareJid(jid)}`).join(' ');
      const text = offset === 0
        ? `📣 *ATENÇÃO, MEMBROS DO GRUPO!*\n\nO APK do *GOUTY ALERTA* foi enviado logo acima. Baixe e instale o aplicativo para acompanhar os alertas.\n\n${tags}`
        : `📣 *Mais participantes:*\n${tags}`;
      await socket.sendMessage(groupId, { text, mentions: batch });
      if (offset + 100 < members.length) await new Promise(resolve => setTimeout(resolve, 1200));
    }
    logEvent('gouty-alerta', `APK GOUTY ALERTA enviado e ${members.length} participantes marcados.`, 'info', { groupId });
    return reply(`✅ APK enviado ao grupo *${metadata.subject || 'Grupo'}*.\n👥 ${members.length} participantes marcados.`);
  }

  if (command === 'marcar') {
    const members = (metadata.participants || []).map(p => p.id || p.jid || p.lid).filter(Boolean).slice(0, 100);
    if (!members.length) return reply('Não há participantes para marcar.');
    const message = args.join(' ').trim() || 'Atenção, pessoal!';
    const lines = members.map(jid => `• @${bareJid(jid)}`);
    await socket.sendMessage(groupId, { text: `📢 *${message}*\n\n${lines.join('\n')}`, mentions: members }, options.replyJid ? {} : { quoted: msg });
    return options.replyJid ? reply(`✅ Marcação publicada no grupo *${metadata.subject || 'Grupo'}* (${members.length} participantes).`) : undefined;
  }
  if (command === 'limpar') {
    const amount = Math.max(1, Math.min(MAX_PURGE, Number(args[0] || 10)));
    const items = recentMessages.get(groupId) || [];
    const targets = items.splice(Math.max(0, items.length - amount), amount);
    let deleted = 0;
    for (const key of targets.reverse()) if (await deleteMessage(socket, groupId, key)) deleted += 1;
    return reply(`🧹 Limpeza concluída: ${deleted}/${targets.length} mensagens removidas. O WhatsApp pode limitar a exclusão de mensagens antigas.`);
  }
  if (command === 'apagar' || command === 'del') {
    const context = getContextInfo(msg.message);
    if (!context.stanzaId) return reply(`Responda à mensagem que deseja apagar e envie ${prefix}apagar.`);
    const fromMe = Boolean(context.participant && sameParticipant(context.participant, socket.user?.id || ''));
    await socket.sendMessage(groupId, { delete: { remoteJid: groupId, fromMe, id: context.stanzaId, participant: context.participant } });
    return reply('🗑️ Mensagem apagada.');
  }

  const memberCommands = ['ban', 'banir', 'kick', 'expulsar', 'promover', 'rebaixar', 'advertir', 'warn', 'avisos', 'warnings', 'zeraradv', 'resetar', 'mute', 'silenciar', 'unmute', 'dessilenciar'];
  if (memberCommands.includes(command)) {
    const target = resolveTarget(msg.message, args, metadata);
    if (!target) return reply(`Marque o participante ou responda à mensagem dele. Exemplo: ${prefix}${command} @membro`);
    const member = findParticipant(metadata, target);
    if (!member) return reply('Não encontrei esse participante no grupo. Confira a menção e tente novamente.');
    const safe = isProtectedTarget(target, metadata, socket);
    if (!safe.ok && !['avisos', 'warnings', 'zeraradv', 'resetar', 'unmute', 'dessilenciar'].includes(command)) return reply(`🛡️ ${safe.reason}`);
    if (isProtectedAdmin(member, metadata) && ['ban', 'banir', 'kick', 'expulsar', 'promover', 'rebaixar', 'mute', 'silenciar', 'advertir', 'warn'].includes(command)) {
      return reply('🛡️ Por segurança, este comando não pode ser aplicado a outro administrador ou proprietário.');
    }

    if (['ban', 'banir', 'kick', 'expulsar'].includes(command)) {
      const reason = getCommandTail(fullText, command, msg.message) || 'Quebra das regras do grupo';
      const result = await socket.groupParticipantsUpdate(groupId, [member.id], 'remove');
      assertActionResult(result, 'a remoção do participante');
      if (command === 'ban' || command === 'banir') addBan(groupId, member.id, reason, sender);
      logEvent('administração', `${command} executado em ${member.id}`, 'warning', { groupId, participantId: member.id });
      return reply(command === 'ban' || command === 'banir' ? `⛔ @${bareJid(member.id)} foi banido. Novas entradas serão recusadas.` : `✅ @${bareJid(member.id)} foi removido do grupo.`,);
    }
    if (command === 'promover' || command === 'rebaixar') {
      if (command === 'promover' && isGroupAdminParticipant(member, metadata)) return reply('Esse participante já é administrador.');
      if (command === 'rebaixar' && !isGroupAdminParticipant(member, metadata)) return reply('Esse participante não é administrador.');
      const result = await socket.groupParticipantsUpdate(groupId, [member.id], command === 'promover' ? 'promote' : 'demote');
      assertActionResult(result, command === 'promover' ? 'a promoção' : 'o rebaixamento');
      return reply(command === 'promover' ? `✅ @${bareJid(member.id)} agora é administrador.` : `✅ @${bareJid(member.id)} foi rebaixado.`,);
    }
    if (command === 'advertir' || command === 'warn') {
      if (isProtectedAdmin(member, metadata)) return reply('Administradores e proprietário estão protegidos contra advertências do bot.');
      const reason = getCommandTail(fullText, command, msg.message) || 'Descumprimento das regras do grupo';
      await applyWarning(socket, groupId, member.id, reason, config, sender, metadata);
      return;
    }
    if (['avisos', 'warnings'].includes(command)) {
      const rows = getStrikesFor(groupId, member.id);
      return reply(`📋 *ADVERTÊNCIAS — @${bareJid(member.id)}*\n${rows.length ? rows.map((item, index) => `${index + 1}. ${new Date(item.at).toLocaleString('pt-BR')} — ${item.reason}`).join('\n') : 'Nenhuma advertência registrada.'}`);
    }
    if (command === 'zeraradv' || command === 'resetar') {
      clearStrikes(groupId, member.id);
      return reply(`✅ Advertências de @${bareJid(member.id)} foram zeradas.`);
    }
    if (command === 'mute' || command === 'silenciar') {
      const tail = getCommandTail(fullText, command, msg.message);
      const duration = parseDuration(tail.split(/\s+/)[0], 10 * 60_000);
      if (!duration) return reply('Duração inválida. Use, por exemplo: 10m, 2h ou 1d (máximo 30 dias).');
      setMute(groupId, member.id, duration, 'Silenciado pela administração', sender);
      return reply(`🔇 @${bareJid(member.id)} foi silenciado por ${formatDuration(duration)}. As mensagens serão removidas enquanto durar o silêncio.`);
    }
    if (command === 'unmute' || command === 'dessilenciar') {
      const removed = removeMute(groupId, member.id);
      return reply(removed ? `🔊 Silêncio removido de @${bareJid(member.id)}.` : 'Esse participante não está silenciado.');
    }
  }

  if (command === 'desbanir' || command === 'unban') {
    const raw = args[0] || '';
    if (raw.toLowerCase() === 'all') {
      const count = Object.keys(getBans(groupId)).length;
      delete getStore().bans[groupId];
      await import('./store.js').then(({ saveStore }) => saveStore());
      return reply(`✅ Lista de banimentos limpa (${count} registro(s)).`);
    }
    const target = resolveTarget(msg.message, args, metadata) || (digits(raw) ? `${digits(raw)}@s.whatsapp.net` : null);
    if (!target) return reply(`Uso: ${prefix}desbanir @membro ou ${prefix}desbanir all`);
    const removed = removeBan(groupId, target);
    return reply(removed ? `✅ Banimento de @${bareJid(target)} removido.` : 'Esse participante não consta na lista de banimentos.');
  }
  if (command === 'banlist') {
    const entries = Object.entries(getBans(groupId));
    return reply(entries.length ? `⛔ *MEMBROS BANIDOS*\n${entries.map(([jid, item], index) => `${index + 1}. ${bareJid(jid)} — ${item.reason || 'Sem motivo'}`).join('\n')}` : 'A lista de banimentos está vazia.');
  }
  if (command === 'mutes') {
    const entries = Object.entries(getMutes(groupId));
    return reply(entries.length ? `🔇 *MEMBROS SILENCIADOS*\n${entries.map(([jid, item]) => `• ${bareJid(jid)} — até ${new Date(item.until).toLocaleString('pt-BR')}`).join('\n')}` : 'Não há participantes silenciados.');
  }

  const featureAliases = {
    antilink: 'antiLink', anticonvite: 'antiInvite', antiflood: 'antiFlood', antirepeticao: 'antiRepeat',
    antipalavra: 'antiWords', antimencao: 'antiMention', antistatus: 'antiStatus',
    antienquete: 'antiPoll', anticontato: 'antiContact', antifigurinha: 'antiSticker',
    antivisualizacaounica: 'antiViewOnce', bemvindo: 'welcome', boasvindas: 'welcome', despedida: 'goodbye'
  };
  if (featureAliases[command]) {
    const enabled = parseToggle(args[0]);
    if (enabled === null) return reply(`Uso: ${prefix}${command} ligar ou desligar.`);
    updateGroupConfig(groupId, { features: { [featureAliases[command]]: enabled } });
    const featureNames = {
      antiLink: 'Bloqueio de links', antiInvite: 'Bloqueio de convites', antiFlood: 'Controle de mensagens em excesso',
      antiRepeat: 'Bloqueio de repetição', antiWords: 'Bloqueio de palavras',
      antiMention: 'Limite de marcações', antiStatus: 'Bloqueio de Status', antiPoll: 'Bloqueio de enquetes',
      antiContact: 'Bloqueio de contatos', antiSticker: 'Bloqueio de figurinhas',
      antiViewOnce: 'Bloqueio de visualização única', welcome: 'Boas-vindas', goodbye: 'Despedida'
    };
    return reply(`✅ ${featureNames[featureAliases[command]]}: ${enabled ? 'LIGADO' : 'DESLIGADO'}.`);
  }
  if (command === 'addpalavra' || command === 'delpalavra' || command === 'rmpalavra') {
    const word = args.join(' ').trim().toLowerCase();
    if (!word || word.length > 60) return reply(`Uso: ${prefix}${command} palavra`);
    const words = new Set((config.blockedWords || []).map(item => String(item).toLowerCase()));
    if (command === 'addpalavra') words.add(word); else words.delete(word);
    updateGroupConfig(groupId, { blockedWords: [...words].slice(0, 300) });
    return reply(command === 'addpalavra' ? `✅ Palavra adicionada: ${word}` : `✅ Palavra removida, se estava cadastrada: ${word}`);
  }
  if (command === 'palavras') {
    return reply(config.blockedWords?.length ? `📚 *PALAVRAS BLOQUEADAS*\n${config.blockedWords.map(word => `• ${word}`).join('\n')}` : 'Nenhuma palavra personalizada foi cadastrada.');
  }
  if (command === 'permitirlink' || command === 'removerlink') {
    const domain = String(args[0] || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return reply(`Uso: ${prefix}${command} exemplo.com`);
    const domains = new Set(config.allowedDomains || []);
    if (command === 'permitirlink') domains.add(domain); else domains.delete(domain);
    updateGroupConfig(groupId, { allowedDomains: [...domains].slice(0, 100) });
    return reply(command === 'permitirlink' ? `✅ Domínio liberado: ${domain}` : `✅ Domínio removido da lista: ${domain}`);
  }
  if (command === 'setboasvindas' || command === 'setdespedida' || command === 'setsaida') {
    const text = getCommandTail(fullText, command, msg.message);
    const field = command === 'setboasvindas' ? 'welcomeText' : 'goodbyeText';
    const fallback = command === 'setboasvindas' ? 'Bem-vindo(a), @membro! Leia as regras do grupo.' : 'Até mais, @membro!';
    updateGroupConfig(groupId, { [field]: text.toLowerCase() === 'reset' || !text ? fallback : text.slice(0, 500) });
    return reply(`✅ Mensagem de ${field === 'welcomeText' ? 'boas-vindas' : 'despedida'} atualizada.`);
  }

  return reply(`Não reconheci o comando. Envie ${prefix}menu para ver as opções.`);
}

let lastCacheSweep = 0;
function sweepCaches(now = Date.now()) {
  if (now - lastCacheSweep < 60_000) return;
  lastCacheSweep = now;
  for (const [key, entry] of metadataCache) if (now - entry.at > METADATA_TTL * 5) metadataCache.delete(key);
  for (const [key, entry] of repeatedMap) if (now - entry.at > 10 * 60_000) repeatedMap.delete(key);
  for (const [key, entry] of locationCooldown) if (now - entry.at > 10 * 60_000) locationCooldown.delete(key);
  for (const [key, at] of groupLocationThrottle) if (now - at > 10 * 60_000) groupLocationThrottle.delete(key);
  for (const [key, at] of blitzAlertCooldown) if (now - at > 10 * 60_000) blitzAlertCooldown.delete(key);
  for (const [key, entries] of floodMap) {
    const fresh = entries.filter(at => now - at < 2 * 60_000);
    if (fresh.length) floodMap.set(key, fresh); else floodMap.delete(key);
  }
  if (metadataCache.size > 2000) {
    const oldest = [...metadataCache.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [key] of oldest.slice(0, metadataCache.size - 1500)) metadataCache.delete(key);
  }
}

export async function handleGroupMessage(socket, msg) {
  sweepCaches();
  const groupId = msg.key?.remoteJid || '';
  if (!isGroup(groupId) || !isAllowedGroup(groupId)) return;
  const prefix = getStore().settings.prefix || BOT_CONFIG.prefix;
  const text = getMessageText(msg.message).trim();
  const isCommandMessage = text.startsWith(prefix);
  // Commands sent by the linked WhatsApp account itself should work too;
  // ignore only its ordinary messages to prevent moderation loops.
  if (msg.key?.fromMe && !isCommandMessage) return;
  const senderCandidates = [
    msg.key?.participant,
    msg.key?.participantAlt,
    msg.key?.participantPn,
    msg.key?.participantLid,
    msg.participant,
    msg.participantAlt,
    ...(msg.key?.fromMe ? [socket?.user?.id, socket?.user?.lid, socket?.user?.phoneNumber] : [])
  ].filter(Boolean);
  if (!senderCandidates.length) return;
  let metadata;
  try {
    // For commands always refresh roles so recent admin promotions/demotions
    // are not hidden by the short metadata cache.
    metadata = await getMetadata(socket, groupId, isCommandMessage);
  } catch (error) {
    logEvent('grupo', `Falha ao consultar metadados: ${error.message}`, 'warning', { groupId });
    return;
  }

  const senderMember = findParticipant(metadata, senderCandidates);
  const sender = senderMember?.id || senderMember?.jid || senderMember?.lid || senderCandidates[0];
  const senderIdentity = [...senderCandidates, senderMember].filter(Boolean);
  const senderCanBypassModeration = matchesOwner(senderIdentity, metadata)
    || isGroupAdminParticipant(senderMember, metadata)
    || senderCandidates.some(candidate => sameParticipant(candidate, [socket?.user?.id, socket?.user?.lid, socket?.user?.phoneNumber].filter(Boolean)));

  const config = getGroupConfig(groupId);
  const botAdmin = isBotAdmin(socket, metadata);
  if (config.active && !botAdmin) {
    // Keep the group armed. Enforcement resumes automatically once the bot is
    // promoted again; while it is not an admin WhatsApp will not let it delete links.
    if (config.botIsAdmin !== false) updateGroupConfig(groupId, { botIsAdmin: false });
    config.botIsAdmin = false;
    if (!isCommandMessage && !senderCanBypassModeration && !botAdminNotice.has(groupId)) {
      botAdminNotice.add(groupId);
      await socket.sendMessage(groupId, {
        text: '⚠️ As proteções do GOUTY GUARD estão ativadas, mas preciso ser administrador para apagar links e mensagens. Promova o bot a administrador para concluir a proteção.'
      }).catch(() => {});
    }
  } else if (botAdmin) {
    botAdminNotice.delete(groupId);
    if (config.active && config.botIsAdmin !== true) updateGroupConfig(groupId, { botIsAdmin: true });
    config.botIsAdmin = true;
  }

  if (isCommandMessage) {
    const body = text.slice(prefix.length).trim();
    const parts = body.split(/\s+/);
    const rawCommand = String(parts.shift() || '');
    const command = canonicalCommand(rawCommand);
    if (!command) return;
    try {
      await runCommand(socket, msg, groupId, sender, senderIdentity, metadata, config, command, parts, text);
      logEvent('comando', `${prefix}${command} usado por ${sender}`, 'info', { groupId, participantId: sender });
    } catch (error) {
      logEvent('comando', `Erro em ${command}: ${error.message}`, 'error', { groupId });
      await socket.sendMessage(groupId, { text: `❌ Não consegui concluir ${prefix}${command}: ${error.message}` }, { quoted: msg }).catch(() => {});
    }
    rememberMessage(groupId, msg.key);
    return;
  }

  // Group admins, the WhatsApp group owner, and the configured bot owner are
  // never part of the blitz-notification workflow. Their normal messages,
  // media and locations do not trigger team tags or location lookups.
  if (senderCanBypassModeration) {
    rememberMessage(groupId, msg.key);
    return;
  }

  const sharedLocation = extractSharedLocation(msg.message);
  const containsLocation = Boolean(unwrap(msg.message).locationMessage || unwrap(msg.message).liveLocationMessage);
  if (containsLocation) {
    // In a blitz group, sharing a location is valid content and must never be
    // deleted or warned, regardless of the anti-media toggle.
    await notifyBlitzAdmins(socket, groupId, metadata, msg,
      text || 'Uma localização foi compartilhada no grupo; verificar se é um informe de blitz.',
      { ownerOnly: isBlitzQuestion(text) });
    if (config.features.goutyAlerts !== false) {
      if (!sharedLocation) {
        await socket.sendMessage(groupId, { text: '⚠️ Não consegui ler as coordenadas desta localização. A mensagem foi mantida e nenhum aviso foi aplicado.' }, { quoted: msg }).catch(() => {});
      } else if (shouldQuerySharedLocation(groupId, sender, sharedLocation)) {
        try {
          const result = await alertaClient.query(sharedLocation.lat, sharedLocation.lng, 10);
          await socket.sendMessage(groupId, { text: formatNearbyAlerts(result, 10) }, { quoted: msg });
          logEvent('gouty-alerta', `${result.count} alerta(s) consultado(s) em raio de 10 km.`, 'info', { groupId });
        } catch (error) {
          logEvent('gouty-alerta', `Falha na consulta: ${error.message}`, 'warning', { groupId });
          await socket.sendMessage(groupId, { text: '⚠️ Não consegui consultar o GOUTY ALERTA agora. Verifique a internet e tente novamente em instantes.' }, { quoted: msg }).catch(() => {});
        }
      }
    }
    rememberMessage(groupId, msg.key);
    return;
  }

  // Captions and ordinary text are checked for likely traffic-enforcement
  // reports. The original message is kept; admins are tagged to verify it.
  if (isBlitzReport(text)) {
    await notifyBlitzAdmins(socket, groupId, metadata, msg, text, { ownerOnly: isBlitzQuestion(text) });
    // Alert the team, then continue normal protections. Mentioning "blitz"
    // must never become a way to smuggle a prohibited link into the group.
  }

  if (!config.active || !botAdmin) return;
  // Photos, videos, documents and forwarded reports are normal group content.
  // Do not let anti-repeat / anti-flood punish a stream of blitz evidence.
  // Caption links are still checked below by anti-link / anti-invite.
  const kind = messageType(msg.message);
  const isEvidenceOrForward = Boolean(kind) || isForwardedMessage(msg.message);
  const now = Date.now();
  const messageKey = `${groupId}:${sender}`;
  const mute = getMute(groupId, sender);
  if (mute) {
    await deleteMessage(socket, groupId, msg.key);
    return;
  }

  if (config.features.antiStatus && isGroupStatusPost(msg)) {
    await deleteMessage(socket, groupId, msg.key, { groupStatus: true });
    await applyWarning(socket, groupId, sender, 'Publicação de Status dentro do grupo não permitida', config, 'GOUTY GUARD', metadata);
    return;
  }

  if (config.features.antiStatus && isGroupStatusMention(msg.message)) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, 'Aviso de menção ao grupo em Status pessoal removido. O Status original não pode ser bloqueado pelo bot.', config, 'GOUTY GUARD', metadata);
    return;
  }

  if (config.features.antiViewOnce && isViewOnceMessage(msg.message)) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, 'Mensagem de visualização única não permitida', config, 'GOUTY GUARD', metadata);
    return;
  }

  if (config.features.antiForward && isForwardedMessage(msg.message)) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, 'Mensagem encaminhada não permitida', config, 'GOUTY GUARD', metadata);
    return;
  }

  const blockedKind = (config.features.antiPoll && kind === 'enquete')
    || (config.features.antiContact && ['contato', 'contatos'].includes(kind))
    || (config.features.antiSticker && kind === 'figurinha');
  if (blockedKind) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, `Envio de ${kind} não permitido`, config, 'GOUTY GUARD', metadata);
    return;
  }

  if (config.features.antiMedia && kind) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, `Envio de ${kind} não permitido`, config, 'GOUTY GUARD', metadata);
    return;
  }

  const mentioned = getMessageMentions(msg.message);
  if (config.features.antiMention && mentioned.length > Math.max(1, Number(config.maxMentions || 8))) {
    await deleteMessage(socket, groupId, msg.key);
    await applyWarning(socket, groupId, sender, `Excesso de menções (${mentioned.length})`, config, 'GOUTY GUARD', metadata);
    return;
  }

  if (text && config.features.antiWords) {
    const normalized = normalizeText(text);
    const found = (config.blockedWords || []).find(word => word && normalized.includes(normalizeText(word)));
    if (found) {
      await deleteMessage(socket, groupId, msg.key);
      await applyWarning(socket, groupId, sender, `Palavra bloqueada: ${found}`, config, 'GOUTY GUARD', metadata);
      return;
    }
  }

  if (text && (config.features.antiLink || config.features.antiInvite)) {
    const links = extractUrls(text);
    const offending = links.find(raw => {
      const clean = raw.replace(/[),.!?]+$/, '');
      const invite = /(?:chat\.whatsapp\.com|wa\.me)\//i.test(clean);
      if (invite && config.features.antiInvite) return true;
      return config.features.antiLink && !isAllowedLink(clean, config);
    });
    if (offending) {
      const deleted = await deleteMessage(socket, groupId, msg.key);
      if (!deleted) {
        await socket.sendMessage(groupId, {
          text: '⚠️ Detectei um link, mas não consegui apagar a mensagem. Confirme se o GOUTY GUARD continua como administrador do grupo.'
        }).catch(() => {});
      }
      await applyWarning(socket, groupId, sender, 'Envio de link não autorizado', config, 'GOUTY GUARD', metadata);
      return;
    }
  }

  if (text && config.features.antiRepeat && !isEvidenceOrForward) {
    const normalized = normalizeText(text);
    const previous = repeatedMap.get(messageKey);
    if (previous && previous.text === normalized && now - previous.at < 60_000) {
      await deleteMessage(socket, groupId, msg.key);
      await applyWarning(socket, groupId, sender, 'Mensagem repetida', config, 'GOUTY GUARD', metadata);
      return;
    }
    repeatedMap.set(messageKey, { text: normalized, at: now });
  }

  if (config.features.antiFlood && !isEvidenceOrForward) {
    const windowMs = Math.max(3, Number(config.floodWindowSeconds || 8)) * 1000;
    const times = (floodMap.get(messageKey) || []).filter(timestamp => now - timestamp < windowMs);
    times.push(now);
    floodMap.set(messageKey, times);
    if (times.length > Math.max(2, Number(config.maxMessages || 6))) {
      await deleteMessage(socket, groupId, msg.key);
      await applyWarning(socket, groupId, sender, 'Excesso de mensagens em pouco tempo (flood)', config, 'GOUTY GUARD', metadata);
      floodMap.set(messageKey, []);
      return;
    }
  }
  rememberMessage(groupId, msg.key);
}

export async function handleGroupParticipantsUpdate(socket, event) {
  const groupId = event?.id || '';
  if (!isGroup(groupId) || !isAllowedGroup(groupId)) return;
  metadataCache.delete(groupId);
  const botId = String(socket.user?.id || '');
  const botRemoved = (event.participants || []).some(item => sameParticipant(item, botId));
  if (botRemoved && ['remove', 'demote'].includes(event.action)) {
    updateGroupConfig(groupId, { botIsAdmin: false });
    logEvent('segurança', 'Proteções aguardando: o GOUTY GUARD precisa voltar a ser administrador para apagar mensagens.', 'warning', { groupId });
  }

  for (const item of event.participants || []) {
    const jid = typeof item === 'string' ? item : (item.id || item.jid || item.lid || '');
    if (!jid) continue;
    if (event.action === 'add' && isBanned(groupId, jid)) {
      try {
        const metadata = await getMetadata(socket, groupId, true);
        const member = findParticipant(metadata, jid);
        if (isBotAdmin(socket, metadata) && member) {
          const result = await socket.groupParticipantsUpdate(groupId, [member.id || jid], 'remove');
          assertActionResult(result, 'a remoção de participante banido');
          logEvent('segurança', `Entrada recusada para participante banido: ${jid}`, 'warning', { groupId, participantId: jid });
          continue;
        }
      } catch (error) {
        logEvent('segurança', `Falha ao remover participante banido: ${error.message}`, 'error', { groupId, participantId: jid });
      }
    }
    const config = getGroupConfig(groupId);
    try {
      if (event.action === 'add' && config.active && config.features.welcome) {
        const text = String(config.welcomeText || 'Bem-vindo(a), @membro!').replaceAll('@membro', `@${bareJid(jid)}`);
        await socket.sendMessage(groupId, { text, mentions: [jid] });
      }
      if (event.action === 'remove' && config.active && config.features.goodbye) {
        const text = String(config.goodbyeText || 'Até mais, @membro!').replaceAll('@membro', `@${bareJid(jid)}`);
        await socket.sendMessage(groupId, { text, mentions: [jid] });
      }
    } catch (error) {
      logEvent('grupo', `Falha ao enviar mensagem automática: ${error.message}`, 'warning', { groupId });
    }
  }
}

export async function handleGroupJoinRequest(socket, event) {
  const groupId = event?.id || '';
  const participant = event?.participant || '';
  if (!isGroup(groupId) || !isAllowedGroup(groupId) || !participant || !isBanned(groupId, participant)) return;
  try {
    const result = await socket.groupRequestParticipantsUpdate(groupId, [participant], 'reject');
    assertActionResult(result, 'a recusa de pedido de entrada');
    logEvent('segurança', `Solicitação de entrada recusada para usuário banido: ${participant}`, 'warning', { groupId, participantId: participant });
  } catch (error) {
    logEvent('segurança', `Não foi possível recusar pedido de entrada: ${error.message}`, 'warning', { groupId, participantId: participant });
  }
}

export async function performGroupAction(socket, groupId, action, payload = {}) {
  if (!isAllowedGroup(groupId)) throw new Error(`Ação bloqueada: o GOUTY GUARD atua exclusivamente no grupo ${TARGET_GROUP_ID}.`);
  if (!socket) throw new Error('WhatsApp não está conectado.');
  const metadata = await getMetadata(socket, groupId, true);
  const target = payload.target ? resolveTarget({ message: {} }, [payload.target], metadata) : null;
  const member = target ? findParticipant(metadata, target) : null;

  if (action === 'warn' || action === 'clearStrikes') {
    if (!member) throw new Error('Participante não encontrado.');
    if (isProtectedAdmin(member, metadata)) throw new Error('Administradores e proprietário estão protegidos.');
    if (action === 'warn') {
      const reason = String(payload.reason || 'Advertência aplicada pelo painel').slice(0, 250);
      const count = await applyWarning(socket, groupId, member.id, reason, getGroupConfig(groupId), 'Painel GOUTY', metadata);
      logEvent('painel', `Advertência aplicada em ${member.id}`, 'warning', { groupId, participantId: member.id });
      return { ok: true, strikes: count };
    }
    clearStrikes(groupId, member.id);
    return { ok: true };
  }

  if (action === 'setFeature') {
    if (['antiMedia', 'antiForward'].includes(String(payload.feature))) {
      throw new Error('Anti-mídia e anti-encaminhado foram removidos do perfil de blitz; fotos, vídeos, localizações e encaminhamentos devem permanecer liberados.');
    }
    const allowed = new Set(['antiLink', 'antiInvite', 'antiFlood', 'antiRepeat', 'antiWords', 'antiMention',
      'antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce', 'welcome', 'goodbye']);
    if (!allowed.has(String(payload.feature))) throw new Error('Proteção desconhecida.');
    updateGroupConfig(groupId, { features: { [payload.feature]: Boolean(payload.enabled) } });
    return { ok: true };
  }
  if (action === 'setGroupActive') {
    if (payload.enabled && !isBotAdmin(socket, metadata)) throw new Error('O bot precisa ser administrador para ativar este grupo.');
    updateGroupConfig(groupId, { active: Boolean(payload.enabled), botIsAdmin: isBotAdmin(socket, metadata) });
    return { ok: true };
  }
  if (action === 'unban') {
    if (!target) throw new Error('Informe um participante.');
    return { ok: removeBan(groupId, target) };
  }
  if (action === 'ban' || action === 'kick' || action === 'promote' || action === 'demote' || action === 'mute' || action === 'unmute') {
    if (!member) throw new Error('Participante não encontrado.');
    const safe = isProtectedTarget(target, metadata, socket);
    if (!safe.ok) throw new Error(safe.reason);
    if (isProtectedAdmin(member, metadata)) throw new Error('Não é permitido executar esta ação contra um administrador ou proprietário.');
    if (!isBotAdmin(socket, metadata)) throw new Error('O bot precisa ser administrador para executar esta ação.');
    if (action === 'ban' || action === 'kick') {
      const result = await socket.groupParticipantsUpdate(groupId, [member.id], 'remove');
      assertActionResult(result, action === 'ban' ? 'o banimento' : 'a remoção');
    }
    if (action === 'promote' || action === 'demote') {
      const result = await socket.groupParticipantsUpdate(groupId, [member.id], action);
      assertActionResult(result, action === 'promote' ? 'a promoção' : 'o rebaixamento');
    }
    if (action === 'ban') addBan(groupId, member.id, String(payload.reason || 'Banimento pelo painel'), 'Painel GOUTY');
    if (action === 'mute') {
      const duration = parseDuration(payload.duration || '10m');
      if (!duration) throw new Error('Duração de silêncio inválida. Use, por exemplo, 10m ou 2h.');
      setMute(groupId, member.id, duration, String(payload.reason || 'Silenciado pelo painel'), 'Painel GOUTY');
    }
    if (action === 'unmute') removeMute(groupId, member.id);
    return { ok: true, target: member.id };
  }

  if (['open', 'close', 'getInvite', 'revokeInvite', 'rename', 'description', 'joinApproval', 'ephemeral'].includes(action) && !isBotAdmin(socket, metadata)) {
    throw new Error('O bot precisa ser administrador deste grupo.');
  }
  if (action === 'open') {
    await socket.groupSettingUpdate(groupId, 'not_announcement');
    return { ok: true };
  }
  if (action === 'close') {
    await socket.groupSettingUpdate(groupId, 'announcement');
    return { ok: true };
  }
  if (action === 'revokeInvite') {
    const code = await socket.groupRevokeInvite(groupId);
    return { ok: true, inviteCode: code };
  }
  if (action === 'getInvite') {
    const code = await socket.groupInviteCode(groupId);
    return { ok: true, inviteUrl: `https://chat.whatsapp.com/${code}` };
  }
  if (action === 'rename') {
    const value = String(payload.value || '').trim();
    if (!value || value.length > 100) throw new Error('Nome do grupo deve ter de 1 a 100 caracteres.');
    await socket.groupUpdateSubject(groupId, value);
    updateGroupConfig(groupId, { name: value });
    return { ok: true };
  }
  if (action === 'description') {
    const value = String(payload.value || '').trim();
    if (value.length > 2048) throw new Error('Descrição muito longa (máximo 2048 caracteres).');
    await socket.groupUpdateDescription(groupId, value);
    updateGroupConfig(groupId, { description: value });
    return { ok: true };
  }
  if (action === 'joinApproval') {
    await socket.groupJoinApprovalMode(groupId, payload.enabled ? 'on' : 'off');
    return { ok: true, enabled: Boolean(payload.enabled) };
  }
  if (action === 'ephemeral') {
    const seconds = Number(payload.seconds);
    if (![0, 86_400, 604_800, 7_776_000].includes(seconds)) throw new Error('Duração de mensagens temporárias inválida.');
    await socket.groupToggleEphemeral(groupId, seconds);
    return { ok: true, seconds };
  }
  if (action === 'sendRules') {
    await socket.sendMessage(groupId, { text: `📜 *REGRAS DO GRUPO*\n\n${getGroupConfig(groupId).rules || 'Regras não configuradas.'}` });
    return { ok: true };
  }
  if (action === 'tagAll') {
    const participants = (metadata.participants || []).map(p => p.id).filter(Boolean).slice(0, 100);
    await socket.sendMessage(groupId, { text: String(payload.text || 'Atenção, pessoal!'), mentions: participants });
    return { ok: true, count: participants.length };
  }
  throw new Error('Ação de grupo desconhecida.');
}

const OWNER_PRIVATE_MENU = [
  '╭━━〔 *GOUTY GUARD — CONTROLE PRIVADO* 〕━━╮',
  '│ Controle remoto do grupo exclusivo.',
  `│ Grupo fixo: ${TARGET_GROUP_ID}`,
  '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
  '',
  '*GRUPO FIXO*',
  '• !grupo — conferir o grupo exclusivo',
  '• !grupos — conferir acesso ao grupo exclusivo',
  '• Não é possível selecionar ou controlar outros grupos.',
  '',
  '*ADMINISTRAÇÃO REMOTA*',
  'Envie aqui os comandos normais; eles sempre serão aplicados somente ao grupo fixo:',
  '• !abrir / !fechar',
  '• !banir 55DDDNUMERO / !tirar 55DDDNUMERO',
  '• !promover 55DDDNUMERO / !rebaixar 55DDDNUMERO',
  '• !anti-link ligar / !anti-spam ligar',
  '• !config / !estado / !regras',
  '• !marcar mensagem — marcar membros no grupo',
  '• !enviarapk — enviar o GOUTY ALERTA e marcar todos',
  '',
  '_Somente o número do proprietário pode usar este controle. Ações de grupo exigem que o GOUTY GUARD tenha as permissões necessárias._'
].join('\n');

async function getPrivateSenderCandidates(socket, msg) {
  const key = msg?.key || {};
  const candidates = [
    key.remoteJid,
    key.remoteJidAlt,
    key.senderPn,
    key.senderLid,
    key.participant,
    key.participantAlt,
    key.participantPn,
    key.participantLid,
    msg?.participant,
    msg?.participantAlt,
    msg?.participantPn,
    msg?.participantLid,
    msg?.senderPn,
    msg?.senderLid
  ].filter(Boolean);

  // Baileys 7.x can identify a direct-chat sender with an @lid JID. Prefer
  // explicit PN fields when present and use the session's cached LID mapping
  // only as a fallback. A LID is never treated as if its digits were a phone.
  const lidCandidates = [...new Set([
    key.remoteJid, key.senderLid, key.participantLid,
    msg?.senderLid, msg?.participantLid
  ].filter(value => typeof value === 'string' && value.endsWith('@lid')))];
  const mapping = socket?.signalRepository?.lidMapping;
  if (typeof mapping?.getPNForLID === 'function') {
    for (const lid of lidCandidates) {
      try {
        const pn = await mapping.getPNForLID(lid);
        if (pn) candidates.push(pn);
      } catch (error) {
        logEvent('identidade', `Não foi possível resolver um LID recebido no PV: ${error.message}`, 'warning');
      }
    }
  }

  return [...new Set(candidates.map(value => String(value).trim()).filter(Boolean))];
}

function getPrivateReplyJid(msg, senderCandidates) {
  const key = msg?.key || {};
  const preferred = [
    key.remoteJidAlt,
    key.senderPn,
    key.remoteJid,
    ...senderCandidates
  ].find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'));
  return preferred || String(key.remoteJid || '');
}

async function fetchOwnerGroups(socket) {
  // Deliberately never enumerate or expose other groups from the linked account.
  try {
    const metadata = await getMetadata(socket, TARGET_GROUP_ID, true);
    return [{
      id: TARGET_GROUP_ID,
      subject: String(metadata?.subject || 'Grupo exclusivo do GOUTY GUARD'),
      size: Number(metadata?.size || metadata?.participants?.length || 0)
    }];
  } catch (error) {
    throw new Error(`O bot precisa estar no grupo exclusivo ${TARGET_GROUP_ID}. Detalhe: ${error.message}`);
  }
}

export async function handleOwnerPrivateMessage(socket, msg) {
  const remoteJid = String(msg?.key?.remoteJid || '');
  if (!remoteJid || isGroup(remoteJid) || remoteJid === 'status@broadcast' || msg?.key?.fromMe) return false;

  const prefix = getStore().settings.prefix || BOT_CONFIG.prefix;
  const text = getMessageText(msg?.message).trim();
  if (!text.startsWith(prefix)) return false;

  const senderCandidates = await getPrivateSenderCandidates(socket, msg);
  if (!matchesOwner(senderCandidates, null)) return false;

  const privateReplyJid = getPrivateReplyJid(msg, senderCandidates) || remoteJid;
  const sendPrivate = message => socket.sendMessage(privateReplyJid, { text: message });
  const body = text.slice(prefix.length).trim();
  const parts = body.split(/\s+/).filter(Boolean);
  const rawCommand = String(parts.shift() || '');
  const command = normalizeText(rawCommand);
  const configuredOwner = digits(getStore().settings.ownerNumber);

  if (['menu', 'ajuda', 'help', 'painel'].includes(command)) {
    await sendPrivate(OWNER_PRIVATE_MENU);
    return true;
  }

  if (['teste-pv', 'testepv', 'status-pv'].includes(command)) {
    const botIdentity = String(socket?.user?.id || socket?.user?.lid || 'não identificado');
    const knownPn = senderCandidates.find(value => String(value).endsWith('@s.whatsapp.net')) || 'não disponível';
    const selected = getOwnerSelectedGroup();
    let selectedName = 'grupo exclusivo configurado';
    if (selected) {
      try {
        const selectedMetadata = await getMetadata(socket, selected, true);
        selectedName = selectedMetadata.subject || selected;
      } catch { selectedName = `${selected} (não acessível agora)`; }
    }
    await sendPrivate(`✅ *CONTROLE PRIVADO ATIVO*\nProprietário: autorizado\nNúmero reconhecido: ${knownPn}\nIdentidade da sessão: ${botIdentity}\nGrupo exclusivo: ${selectedName}\nID fixo: ${TARGET_GROUP_ID}\n\nEste bot não controla outros grupos.`);
    return true;
  }

  if (command === 'grupos' || command === 'grupo') {
    const selection = String(parts[0] || '').trim().toLowerCase();
    if (selection && !['1', 'atual', 'selecionado', TARGET_GROUP_ID].includes(selection)) {
      await sendPrivate(`⛔ Grupo não autorizado. O GOUTY GUARD está travado exclusivamente em:\n${TARGET_GROUP_ID}\nNenhum outro grupo pode ser selecionado.`);
      return true;
    }
    try {
      const [target] = await fetchOwnerGroups(socket);
      setOwnerSelectedGroup(TARGET_GROUP_ID);
      await sendPrivate(`🎯 *GRUPO EXCLUSIVO DO GOUTY GUARD*\n${target.subject}\nID: ${TARGET_GROUP_ID}\nParticipantes: ${target.size}\n\n✅ Controle remoto limitado a este grupo. Outros grupos são ignorados.`);
    } catch (error) {
      await sendPrivate(`⚠️ Não consegui confirmar o grupo exclusivo. ${error.message}`);
    }
    return true;
  }

  if (['sairgrupo', 'desselecionar', 'limpargrupo'].includes(command)) {
    setOwnerSelectedGroup(TARGET_GROUP_ID);
    await sendPrivate(`🔒 O grupo é fixo e não pode ser removido da configuração: ${TARGET_GROUP_ID}`);
    return true;
  }

  const groupId = TARGET_GROUP_ID;
  if (!isTargetGroup(groupId)) {
    await sendPrivate('⛔ Configuração de grupo exclusivo inválida. Nenhuma ação foi executada.');
    return true;
  }

  try {
    const metadata = await getMetadata(socket, groupId, true);
    const config = getGroupConfig(groupId);
    const ownerJid = senderCandidates.find(value => String(value).endsWith('@s.whatsapp.net')) || privateReplyJid;
    const syntheticMessage = {
      key: { remoteJid: groupId, participant: ownerJid, fromMe: false },
      message: { conversation: text }
    };
    await runCommand(
      socket, syntheticMessage, groupId, ownerJid, senderCandidates, metadata,
      config, canonicalCommand(rawCommand), parts, text, { replyJid: privateReplyJid }
    );
    logEvent('comando-pv', `${prefix}${canonicalCommand(rawCommand)} aplicado remotamente por ${configuredOwner} em ${groupId}`, 'info', { groupId });
    return true;
  } catch (error) {
    logEvent('comando-pv', `Erro no comando remoto ${rawCommand}: ${error.message}`, 'error', { groupId });
    await sendPrivate(`❌ Não consegui concluir ${prefix}${rawCommand}: ${error.message}`);
    return true;
  }
}

export { isAdminParticipant, isGroupAdminParticipant, findParticipant, matchesOwner, isBotAdmin, isBlitzReport };
