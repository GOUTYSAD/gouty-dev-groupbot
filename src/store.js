import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.resolve(process.env.GOUTY_DATA_DIR || path.join(ROOT, 'data'));
export const DB_FILE = path.join(DATA_DIR, 'gouty.json');
export const BOT_CONFIG_FILE = path.join(ROOT, 'config', 'bot.json');

const FALLBACK_CONFIG = {
  schemaVersion: 1,
  product: 'GOUTY DEV',
  ownerName: 'GOUTY DEV',
  ownerNumber: '',
  botName: 'GOUTY DEV',
  prefix: '!',
  defaultFeatures: {
    antiLink: false, antiInvite: false, antiFlood: false, antiRepeat: false,
    antiWords: false, antiMedia: false, welcome: false, goodbye: false
  },
  defaultRules: 'Respeite os participantes e os administradores. Não envie spam, links não autorizados ou conteúdo ofensivo.',
  defaultMaxMessages: 6,
  defaultFloodWindowSeconds: 8,
  defaultMaxStrikes: 3,
  defaultStrikeAction: 'warn'
};

function loadBotConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BOT_CONFIG_FILE, 'utf8'));
    const features = { ...FALLBACK_CONFIG.defaultFeatures, ...(parsed.defaultFeatures || {}) };
    for (const [key, value] of Object.entries(features)) {
      if (typeof value !== 'boolean') throw new Error(`defaultFeatures.${key} precisa ser booleano.`);
    }
    const ownerNumber = String(parsed.ownerNumber ?? FALLBACK_CONFIG.ownerNumber).replace(/\D/g, '');
    if (ownerNumber !== '' && (ownerNumber.length < 10 || ownerNumber.length > 15)) throw new Error('Número do proprietário inválido em config/bot.json.');
    const prefix = String(parsed.prefix || '!');
    if (prefix.length < 1 || prefix.length > 3 || /\s/.test(prefix)) throw new Error('Prefixo inválido em config/bot.json.');
    return {
      ...FALLBACK_CONFIG,
      ...parsed,
      ownerName: String(parsed.ownerName || 'GOUTY DEV').slice(0, 50),
      ownerNumber,
      botName: String(parsed.botName || 'GOUTY DEV').slice(0, 50),
      prefix,
      defaultFeatures: features,
      defaultRules: String(parsed.defaultRules || FALLBACK_CONFIG.defaultRules).slice(0, 3000),
      defaultMaxMessages: Math.min(100, Math.max(2, Number(parsed.defaultMaxMessages || 6))),
      defaultFloodWindowSeconds: Math.min(120, Math.max(3, Number(parsed.defaultFloodWindowSeconds || 8))),
      defaultMaxStrikes: Math.min(20, Math.max(1, Number(parsed.defaultMaxStrikes || 3))),
      defaultStrikeAction: parsed.defaultStrikeAction === 'kick' ? 'kick' : 'warn'
    };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`Aviso: não foi possível ler config/bot.json: ${error.message}. Usando valores padrão.`);
    return { ...FALLBACK_CONFIG, defaultFeatures: { ...FALLBACK_CONFIG.defaultFeatures } };
  }
}

export const BOT_CONFIG = loadBotConfig();

const defaultGroup = () => ({
  active: false,
  botIsAdmin: false,
  features: { ...BOT_CONFIG.defaultFeatures },
  rules: BOT_CONFIG.defaultRules,
  welcomeText: 'Seja bem-vindo(a), @membro! Leia as regras do grupo.',
  goodbyeText: 'Até mais, @membro!',
  blockedWords: [],
  allowedDomains: [],
  allowedLinks: [],
  maxMessages: BOT_CONFIG.defaultMaxMessages,
  floodWindowSeconds: BOT_CONFIG.defaultFloodWindowSeconds,
  maxStrikes: BOT_CONFIG.defaultMaxStrikes,
  strikeAction: BOT_CONFIG.defaultStrikeAction,
  updatedAt: Date.now()
});

const defaults = () => ({
  version: 2,
  settings: {
    ownerName: BOT_CONFIG.ownerName,
    ownerNumber: BOT_CONFIG.ownerNumber,
    botName: BOT_CONFIG.botName,
    prefix: BOT_CONFIG.prefix
  },
  groups: {},
  strikes: {},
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
      // The panel-published configuration is the source of truth for global identity.
      state.settings.ownerName = BOT_CONFIG.ownerName;
      state.settings.ownerNumber = BOT_CONFIG.ownerNumber;
      state.settings.botName = BOT_CONFIG.botName;
      state.settings.prefix = BOT_CONFIG.prefix;
      state.groups ||= {};
      state.strikes ||= {};
      state.logs ||= [];
      state.version = 2;
      persistSync();
    } catch (error) {
      const backup = `${DB_FILE}.invalid-${Date.now()}`;
      fs.renameSync(DB_FILE, backup);
      state = base;
      persistSync();
      console.error(`Banco JSON inválido. Backup criado em ${backup}: ${error.message}`);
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

export function getGroupConfig(groupId) {
  const db = getStore();
  if (!db.groups[groupId]) db.groups[groupId] = defaultGroup();
  const base = defaultGroup();
  db.groups[groupId] = {
    ...base,
    ...db.groups[groupId],
    features: { ...base.features, ...(db.groups[groupId].features || {}) }
  };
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
  getStore().groups[groupId] = next;
  saveStore().catch(error => console.error(`Falha ao salvar configuração do grupo: ${error.message}`));
  return next;
}

export function logEvent(category, message, level = 'info', meta = {}) {
  const db = getStore();
  db.logs.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), category, message: String(message).slice(0, 500), level, ...meta });
  if (db.logs.length > 1000) db.logs.length = 1000;
  saveStore().catch(error => console.error(`Falha ao gravar log: ${error.message}`));
}

export function addStrike(groupId, participantId, reason, actor = 'GOUTY DEV') {
  const db = getStore();
  db.strikes[groupId] ||= {};
  db.strikes[groupId][participantId] ||= [];
  const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), reason: String(reason).slice(0, 250), actor };
  db.strikes[groupId][participantId].push(item);
  saveStore().catch(error => console.error(`Falha ao gravar advertência: ${error.message}`));
  return db.strikes[groupId][participantId].length;
}

export function getStrikes(groupId, participantId) {
  return getStore().strikes[groupId]?.[participantId] || [];
}

export function clearStrikes(groupId, participantId) {
  if (getStore().strikes[groupId]) delete getStore().strikes[groupId][participantId];
  saveStore().catch(error => console.error(`Falha ao limpar advertências: ${error.message}`));
}

export function resetStrikes(groupId) {
  getStore().strikes[groupId] = {};
  saveStore().catch(error => console.error(`Falha ao zerar advertências: ${error.message}`));
}
