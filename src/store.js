import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.resolve(process.env.GOUTY_DATA_DIR || path.join(ROOT, 'data'));
export const DB_FILE = path.join(DATA_DIR, 'gouty.json');
export const BOT_CONFIG_FILE = path.join(ROOT, 'config', 'bot.json');

const BASE_FEATURES = {
  antiLink: true,
  antiInvite: true,
  antiFlood: true,
  antiRepeat: true,
  antiWords: false,
  antiMedia: false,
  antiMention: false,
  antiStatus: false,
  antiPoll: false,
  antiContact: false,
  antiSticker: false,
  antiForward: false,
  antiViewOnce: false,
  welcome: false,
  goodbye: false,
  goutyAlerts: true
};

// Explicit one-time upgrade policy: activate all security protections on groups
// already stored by earlier releases, while preserving optional welcome/goodbye.
const SECURITY_FEATURES = ['antiLink', 'antiInvite', 'antiFlood', 'antiRepeat'];
// This profile is for a blitz-information group: no media, attachment,
// forwarding, poll, contact, sticker, view-once or group-status filter may run.
const MEDIA_RESTRICTIONS_ALWAYS_OFF = [
  'antiMedia', 'antiForward', 'antiStatus', 'antiPoll', 'antiContact', 'antiSticker', 'antiViewOnce'
];
const OPTIONAL_FEATURES_DISABLED_BY_DEFAULT = [
  'antiWords', 'antiMedia', 'antiMention', 'antiStatus', 'antiPoll', 'antiContact',
  'antiSticker', 'antiForward', 'antiViewOnce'
];

const FALLBACK_CONFIG = {
  schemaVersion: 1,
  product: 'GOUTY GUARD',
  ownerName: 'GOUTY GUARD',
  ownerNumber: '5591981448300',
  targetGroupId: '120363414837604154@g.us',
  botName: 'GOUTY GUARD',
  prefix: '!',
  defaultFeatures: BASE_FEATURES,
  defaultRules: 'Salve, família! Respeita a rapaziada e a ADM. Sem spam, link sem autorização ou falta de respeito. Na moral, mantém o grupo no papo certo.',
  defaultMaxMessages: 6,
  defaultFloodWindowSeconds: 8,
  defaultMaxMentions: 8,
  defaultMaxStrikes: 3,
  defaultStrikeAction: 'warn'
};

function loadBotConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BOT_CONFIG_FILE, 'utf8'));
    const features = { ...BASE_FEATURES, ...(parsed.defaultFeatures || {}) };
    // Security protection defaults cannot be silently disabled by an older bot.json.
    for (const key of SECURITY_FEATURES) features[key] = true;
    // Blitz groups must be able to exchange all media and forwards. These
    // filters are permanently unavailable in this distribution.
    for (const key of MEDIA_RESTRICTIONS_ALWAYS_OFF) features[key] = false;
    for (const [key, value] of Object.entries(features)) {
      if (typeof value !== 'boolean') throw new Error(`defaultFeatures.${key} precisa ser booleano.`);
    }
    const ownerNumber = String(parsed.ownerNumber ?? FALLBACK_CONFIG.ownerNumber).replace(/\D/g, '');
    // Destination is compiled into this release: config/database imports cannot redirect it.
    const targetGroupId = FALLBACK_CONFIG.targetGroupId;
    if (parsed.targetGroupId && String(parsed.targetGroupId).trim().toLowerCase() !== targetGroupId) {
      console.warn(`[GOUTY GUARD] targetGroupId divergente ignorado. Destino fixo: ${targetGroupId}`);
    }
    if (ownerNumber && (ownerNumber.length < 10 || ownerNumber.length > 15)) throw new Error('Número do proprietário inválido em config/bot.json.');
    const prefix = String(parsed.prefix || '!');
    if (prefix.length < 1 || prefix.length > 3 || /\s/.test(prefix)) throw new Error('Prefixo inválido em config/bot.json.');
    const strikeAction = 'warn'; // GOUTY GUARD never applies automatic kick/ban actions.
    return {
      ...FALLBACK_CONFIG,
      ...parsed,
      product: 'GOUTY GUARD',
      ownerName: String(parsed.ownerName || 'GOUTY GUARD').slice(0, 50),
      ownerNumber,
      targetGroupId,
      botName: String(parsed.botName || 'GOUTY GUARD').slice(0, 50),
      prefix,
      defaultFeatures: features,
      defaultRules: String(parsed.defaultRules || FALLBACK_CONFIG.defaultRules).slice(0, 3000),
      defaultMaxMessages: Math.min(100, Math.max(2, Number(parsed.defaultMaxMessages || 6))),
      defaultFloodWindowSeconds: Math.min(120, Math.max(3, Number(parsed.defaultFloodWindowSeconds || 8))),
      defaultMaxMentions: Math.min(30, Math.max(2, Number(parsed.defaultMaxMentions || 8))),
      defaultMaxStrikes: Math.min(20, Math.max(1, Number(parsed.defaultMaxStrikes || 3))),
      defaultStrikeAction: strikeAction
    };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`[GOUTY GUARD] Configuração inválida: ${error.message}. Usando padrões seguros.`);
    return { ...FALLBACK_CONFIG, defaultFeatures: { ...BASE_FEATURES } };
  }
}

export const BOT_CONFIG = loadBotConfig();
export const TARGET_GROUP_ID = BOT_CONFIG.targetGroupId;

export function isTargetGroup(groupId) {
  return String(groupId || '').trim().toLowerCase() === TARGET_GROUP_ID;
}

// The multi-group fixtures are permitted only inside the explicit self-test
// process. Production runtime always enforces the single configured group.
export function isAllowedGroup(groupId) {
  if (isTargetGroup(groupId)) return true;
  return process.env.NODE_ENV === 'test'
    && process.env.GOUTY_SELFTEST === '1'
    && /^\d+@g\.us$/i.test(String(groupId || '').trim());
}

const defaultGroup = () => ({
  active: true,
  botIsAdmin: false,
  features: { ...BOT_CONFIG.defaultFeatures },
  rules: BOT_CONFIG.defaultRules,
  welcomeText: 'Salve, @membro! Chega junto e fica à vontade, só respeita a rapaziada.',
  goodbyeText: 'Já foi, @membro. Se cuida!',
  blockedWords: [],
  allowedDomains: [],
  allowedLinks: [],
  maxMessages: BOT_CONFIG.defaultMaxMessages,
  floodWindowSeconds: BOT_CONFIG.defaultFloodWindowSeconds,
  maxMentions: BOT_CONFIG.defaultMaxMentions,
  maxStrikes: BOT_CONFIG.defaultMaxStrikes,
  strikeAction: BOT_CONFIG.defaultStrikeAction,
  updatedAt: Date.now()
});

const defaults = () => ({
  version: 4,
  settings: {
    ownerName: BOT_CONFIG.ownerName,
    ownerNumber: BOT_CONFIG.ownerNumber,
    botName: BOT_CONFIG.botName,
    prefix: BOT_CONFIG.prefix,
    ownerSelectedGroup: BOT_CONFIG.targetGroupId,
    moderationDefaultsVersion: 3
  },
  groups: {},
  strikes: {},
  bans: {},
  mutes: {},
  logs: []
});

let state;
let writeChain = Promise.resolve();

function ensureData() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(DATA_DIR, 0o700); } catch {}
}

export function initStore() {
  ensureData();
  const base = defaults();
  if (fs.existsSync(DB_FILE)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      state = { ...base, ...loaded };
      state.settings = { ...base.settings, ...(loaded.settings || {}) };
      // Runtime identity always comes from the local config, never from imported data.
      state.settings.ownerName = BOT_CONFIG.ownerName;
      state.settings.ownerNumber = BOT_CONFIG.ownerNumber;
      state.settings.botName = BOT_CONFIG.botName;
      state.settings.prefix = BOT_CONFIG.prefix;
      // A migrated database cannot redirect the bot to another group.
      state.settings.ownerSelectedGroup = TARGET_GROUP_ID;
      state.groups ||= {};
      state.strikes ||= {};
      state.bans ||= {};
      state.mutes ||= {};
      state.logs ||= [];
      const previousModerationDefaultsVersion = Number(loaded.settings?.moderationDefaultsVersion || 0);
      if (previousModerationDefaultsVersion < 3) {
        for (const group of Object.values(state.groups)) {
          if (!group || typeof group !== 'object') continue;
          if (previousModerationDefaultsVersion < 1 || typeof group.active !== 'boolean') group.active = true;
          group.strikeAction = 'warn';
          group.features = { ...(group.features || {}) };
          // Core text/link protections stay on. Every media/status/forwarding
          // filter is disabled so the group can share evidence without friction.
          for (const feature of SECURITY_FEATURES) group.features[feature] = true;
          for (const feature of OPTIONAL_FEATURES_DISABLED_BY_DEFAULT) group.features[feature] = false;
          for (const feature of MEDIA_RESTRICTIONS_ALWAYS_OFF) group.features[feature] = false;
          if (group.features.goutyAlerts === undefined) group.features.goutyAlerts = true;
          // Replace only untouched stock copy; preserve messages customized by the group ADM.
          if (group.welcomeText === 'Bem-vindo(a), @membro! Leia as regras do grupo.') group.welcomeText = 'Salve, @membro! Chega junto e fica à vontade, só respeita a rapaziada.';
          if (group.goodbyeText === 'Até mais, @membro!') group.goodbyeText = 'Já foi, @membro. Se cuida!';
          if (group.rules === 'Respeite os participantes e os administradores. Não envie spam, links não autorizados ou conteúdo ofensivo.') group.rules = BOT_CONFIG.defaultRules;
        }
      }
      state.settings.moderationDefaultsVersion = 3;
      state.version = 4;
      persistSync();
    } catch (error) {
      const backup = `${DB_FILE}.invalid-${Date.now()}`;
      fs.renameSync(DB_FILE, backup);
      state = base;
      persistSync();
      console.error(`[GOUTY GUARD] Banco inválido. Backup criado em ${backup}: ${error.message}`);
    }
  } else {
    state = base;
    persistSync();
  }
  return state;
}

function persistSync() {
  ensureData();
  const temp = `${DB_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
  try { fs.chmodSync(temp, 0o600); } catch {}
  fs.renameSync(temp, DB_FILE);
  try { fs.chmodSync(DB_FILE, 0o600); } catch {}
}

export function getStore() {
  if (!state) initStore();
  return state;
}

export function saveStore() {
  writeChain = writeChain.then(() => persistSync());
  return writeChain;
}


export function getOwnerSelectedGroup() {
  return TARGET_GROUP_ID;
}

export function setOwnerSelectedGroup(groupId) {
  const requested = String(groupId || '').trim().toLowerCase();
  if (requested && requested !== TARGET_GROUP_ID) {
    throw new Error(`O GOUTY GUARD está bloqueado exclusivamente no grupo ${TARGET_GROUP_ID}.`);
  }
  getStore().settings.ownerSelectedGroup = TARGET_GROUP_ID;
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao salvar grupo selecionado: ${error.message}`));
  return TARGET_GROUP_ID;
}

export function getGroupConfig(groupId) {
  const db = getStore();
  if (!db.groups[groupId]) db.groups[groupId] = defaultGroup();
  const base = defaultGroup();
  db.groups[groupId] = {
    ...base,
    ...db.groups[groupId],
    features: { ...base.features, ...(db.groups[groupId].features || {}) },
    blockedWords: Array.isArray(db.groups[groupId].blockedWords) ? db.groups[groupId].blockedWords : [],
    allowedDomains: Array.isArray(db.groups[groupId].allowedDomains) ? db.groups[groupId].allowedDomains : [],
    allowedLinks: Array.isArray(db.groups[groupId].allowedLinks) ? db.groups[groupId].allowedLinks : []
  };
  // This distribution is designed for blitz-information groups. All media,
  // attachment, forwarding and group-status restrictions are permanently off.
  for (const feature of MEDIA_RESTRICTIONS_ALWAYS_OFF) db.groups[groupId].features[feature] = false;
  return db.groups[groupId];
}

export function updateGroupConfig(groupId, patch) {
  const current = getGroupConfig(groupId);
  const next = {
    ...current,
    ...patch,
    features: { ...current.features, ...(patch.features || {}) },
    updatedAt: Date.now()
  };
  // Keep the blitz-group policy even if an old panel, database or client tries
  // to reactivate a media/status/forwarding restriction.
  for (const feature of MEDIA_RESTRICTIONS_ALWAYS_OFF) next.features[feature] = false;
  getStore().groups[groupId] = next;
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao salvar grupo: ${error.message}`));
  return next;
}

export function logEvent(category, message, level = 'info', meta = {}) {
  const db = getStore();
  db.logs.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), category, message: String(message).slice(0, 500), level, ...meta });
  if (db.logs.length > 1000) db.logs.length = 1000;
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao gravar log: ${error.message}`));
}

export function addStrike(groupId, participantId, reason, actor = 'GOUTY GUARD') {
  const db = getStore();
  db.strikes[groupId] ||= {};
  db.strikes[groupId][participantId] ||= [];
  const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), reason: String(reason).slice(0, 250), actor };
  db.strikes[groupId][participantId].push(item);
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao gravar advertência: ${error.message}`));
  return db.strikes[groupId][participantId].length;
}

export function getStrikes(groupId, participantId) {
  return getStore().strikes[groupId]?.[participantId] || [];
}

export function clearStrikes(groupId, participantId) {
  if (getStore().strikes[groupId]) delete getStore().strikes[groupId][participantId];
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao limpar advertências: ${error.message}`));
}

export function resetStrikes(groupId) {
  getStore().strikes[groupId] = {};
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao zerar advertências: ${error.message}`));
}

export function addBan(groupId, participantId, reason = 'Quebra das regras', actor = 'GOUTY GUARD') {
  const db = getStore();
  db.bans[groupId] ||= {};
  db.bans[groupId][participantId] = { at: Date.now(), reason: String(reason).slice(0, 250), actor };
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao salvar banimento: ${error.message}`));
  return db.bans[groupId][participantId];
}

export function removeBan(groupId, participantId) {
  const entries = getStore().bans[groupId];
  if (!entries) return false;
  const removed = Object.keys(entries).filter(key => key === participantId || key.split('@')[0] === String(participantId).split('@')[0]);
  for (const key of removed) delete entries[key];
  if (!Object.keys(entries).length) delete getStore().bans[groupId];
  if (removed.length) saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao salvar unban: ${error.message}`));
  return removed.length > 0;
}

export function getBans(groupId) {
  return getStore().bans[groupId] || {};
}

export function isBanned(groupId, participantId) {
  const entries = getBans(groupId);
  const bare = String(participantId || '').split('@')[0].split(':')[0];
  return Object.keys(entries).some(key => key === participantId || key.split('@')[0].split(':')[0] === bare);
}

export function setMute(groupId, participantId, durationMs, reason = 'Silenciado pela administração', actor = 'GOUTY GUARD') {
  const db = getStore();
  db.mutes[groupId] ||= {};
  const until = Date.now() + Math.max(1000, Number(durationMs) || 60_000);
  db.mutes[groupId][participantId] = { until, reason: String(reason).slice(0, 250), actor };
  saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao salvar silêncio: ${error.message}`));
  return db.mutes[groupId][participantId];
}

export function removeMute(groupId, participantId) {
  const entries = getStore().mutes[groupId];
  if (!entries) return false;
  const keys = Object.keys(entries).filter(key => key === participantId || key.split('@')[0].split(':')[0] === String(participantId).split('@')[0].split(':')[0]);
  for (const key of keys) delete entries[key];
  if (!Object.keys(entries).length) delete getStore().mutes[groupId];
  if (keys.length) saveStore().catch(error => console.error(`[GOUTY GUARD] Falha ao remover silêncio: ${error.message}`));
  return keys.length > 0;
}

export function getMute(groupId, participantId) {
  const entries = getStore().mutes[groupId] || {};
  const bare = String(participantId || '').split('@')[0].split(':')[0];
  const key = Object.keys(entries).find(item => item === participantId || item.split('@')[0].split(':')[0] === bare);
  if (!key) return null;
  const mute = entries[key];
  if (Number(mute?.until) <= Date.now()) {
    delete entries[key];
    if (!Object.keys(entries).length) delete getStore().mutes[groupId];
    saveStore().catch(() => {});
    return null;
  }
  return mute;
}

export function getMutes(groupId) {
  const entries = getStore().mutes[groupId] || {};
  const now = Date.now();
  for (const [jid, mute] of Object.entries(entries)) if (Number(mute?.until) <= now) delete entries[jid];
  if (!Object.keys(entries).length) delete getStore().mutes[groupId];
  return entries;
}
