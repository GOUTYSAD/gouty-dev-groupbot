import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState, useSqliteAuthState, migrateAuthState } from '@whiskeysockets/baileys';
import { DATA_DIR, getStore, logEvent, isTargetGroup, TARGET_GROUP_ID } from './store.js';
import { handleGroupMessage, handleGroupParticipantsUpdate, handleGroupJoinRequest, handleOwnerPrivateMessage, getCachedGroupMetadata } from './moderation.js';
import { classifyDisconnect, reconnectDelay, normalizePhone, isValidPhone } from './connection-policy.js';

const AUTH_DIR = path.join(DATA_DIR, 'auth_info_baileys');
const AUTH_DB = path.join(DATA_DIR, 'gouty-whatsapp-auth.sqlite');
const SESSION_BACKUP_DIR = path.join(DATA_DIR, 'session-backups');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function formatDisconnectError(error, statusCode, decision) {
  const message = String(error?.message || error || 'Conexão encerrada').slice(0, 240);
  return statusCode ? `${decision.message} (HTTP ${statusCode}: ${message})` : `${decision.message} (${message})`;
}

function archiveAuthState(reason = 'manual') {
  const sources = [AUTH_DIR, AUTH_DB, `${AUTH_DB}-wal`, `${AUTH_DB}-shm`].filter(item => fs.existsSync(item));
  if (!sources.length) return '';
  fs.mkdirSync(SESSION_BACKUP_DIR, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = path.join(SESSION_BACKUP_DIR, `auth-${reason}-${stamp}`);
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  for (const source of sources) {
    const target = path.join(destination, path.basename(source));
    fs.renameSync(source, target);
  }
  try { fs.chmodSync(SESSION_BACKUP_DIR, 0o700); } catch {}
  return destination;
}

async function openAuthState() {
  // Baileys 7.2.4 provides transactional SQLite auth storage that works on
  // Termux with Node's built-in node:sqlite. Migrate legacy file sessions
  // before opening the new store; never delete the source until verification.
  if (fs.existsSync(AUTH_DIR)) {
    let legacyFiles = [];
    try { legacyFiles = fs.readdirSync(AUTH_DIR); } catch {}
    const sqliteAlreadyExists = fs.existsSync(AUTH_DB);
    if (legacyFiles.length && sqliteAlreadyExists) {
      console.log('[GOUTY GUARD] Banco SQLite existente encontrado. A sessão antiga em arquivos será preservada sem mesclar dados de dispositivos diferentes.');
    }
    if (legacyFiles.length && !sqliteAlreadyExists) {
      console.log('[GOUTY GUARD] Sessão antiga encontrada. Migrando para SQLite sem apagar os arquivos originais...');
      const legacy = await useMultiFileAuthState(AUTH_DIR);
      const destination = await useSqliteAuthState({ dbPath: AUTH_DB, driver: 'node:sqlite' });
      try {
        const migration = await migrateAuthState({ from: legacy.state, to: destination.state, verify: true, skipExisting: true });
        await destination.saveCreds();
        if (!migration.verified) throw new Error(`A verificação da migração não foi concluída. ${migration.warnings.slice(0, 3).join('; ')}`);
        destination.close();
        const backup = path.join(SESSION_BACKUP_DIR, `legacy-auth-migrated-${new Date().toISOString().replace(/[:.]/g, '-')}`);
        fs.mkdirSync(SESSION_BACKUP_DIR, { recursive: true, mode: 0o700 });
        fs.renameSync(AUTH_DIR, backup);
        console.log(`[GOUTY GUARD] Sessão migrada e verificada. Arquivos antigos preservados em: ${backup}`);
      } catch (error) {
        try { destination.close(); } catch {}
        throw new Error(`Não foi possível migrar a sessão antiga para SQLite. Os arquivos originais foram preservados. Detalhe: ${error.message}`);
      }
    }
  }
  return useSqliteAuthState({ dbPath: AUTH_DB, driver: 'node:sqlite' });
}

class WhatsAppManager {
  constructor() {
    this.socket = null;
    this.status = {
      state: 'offline', connected: false, qr: '', pairingCode: '', phone: '',
      name: '', lastError: '', lastConnectedAt: 0, reconnecting: false,
      disconnectCode: null, retryAttempt: 0
    };
    this.starting = null;
    this.retryTimer = null;
    this.stoppedByUser = false;
    this.lastQr = '';
    this.closeAuthStore = null;
  }

  snapshot() {
    return { ...this.status, qr: this.status.qr || '' };
  }

  getSocket() { return this.socket; }

  async start({ phone = '' } = {}) {
    if (this.status.connected) return this.snapshot();
    if (this.starting) return this.starting;
    if (this.socket && ['connecting', 'qr', 'pairing'].includes(this.status.state)) {
      if (phone && this.status.state !== 'pairing') return this.sendPairingCode(phone);
      return this.snapshot();
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.stoppedByUser = false;
    this.starting = this.#startSocket(phone).finally(() => { this.starting = null; });
    return this.starting;
  }

  async #startSocket(phone) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(DATA_DIR, 0o700); } catch {}
    await this.#closeAuthStore();
    this.status = {
      ...this.status, state: 'connecting', connected: false, qr: '', pairingCode: '',
      lastError: '', reconnecting: false, disconnectCode: null
    };

    const authStore = await openAuthState();
    const { state, saveCreds, close } = authStore;
    let saveCredsPending = Promise.resolve();
    let authStoreClosed = false;
    const closeThisAuthStore = async () => {
      if (authStoreClosed) return;
      authStoreClosed = true;
      try { await saveCredsPending; } catch {}
      try { close(); } catch (error) { console.error(`[GOUTY GUARD] Falha ao fechar o banco da sessão: ${error.message}`); }
      if (this.closeAuthStore === closeThisAuthStore) this.closeAuthStore = null;
    };
    this.closeAuthStore = closeThisAuthStore;
    if (phone && state.creds?.registered) {
      console.log('[GOUTY GUARD] Uma sessão já está salva. Vou tentar recuperar essa sessão em vez de criar outro vínculo.');
      console.log('[GOUTY GUARD] Se ela estiver inválida, use: npm run parear-novo');
    }

    const needsPairingCode = Boolean(phone && !state.creds?.registered);
    let resolveChallenge = () => {};
    let rejectChallenge = () => {};
    let challengeSettled = false;
    const challengeReady = needsPairingCode ? new Promise((resolve, reject) => {
      resolveChallenge = value => { if (!challengeSettled) { challengeSettled = true; resolve(value); } };
      rejectChallenge = error => { if (!challengeSettled) { challengeSettled = true; reject(error); } };
    }) : Promise.resolve(null);

    const socket = makeWASocket({
      auth: state,
      logger: pino({ level: process.env.GOUTY_LOG_LEVEL || 'warn' }),
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      cachedGroupMetadata: async jid => getCachedGroupMetadata(jid),
      // Do not force shouldSyncHistoryMessage() to false. Baileys needs some
      // initial sync metadata (including LID mappings) for a stable session.
      retryRequestDelayMs: 500,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000
    });
    this.socket = socket;

    socket.ev.on('creds.update', () => {
      saveCredsPending = saveCredsPending.then(() => saveCreds()).catch(error => {
        this.status.lastError = `Falha ao salvar a sessão do WhatsApp: ${error.message}`;
        console.error(`[GOUTY GUARD] ${this.status.lastError}`);
        logEvent('conexão', this.status.lastError, 'error');
      });
    });

    socket.ev.on('connection.update', update => {
      const { connection, lastDisconnect, qr } = update;

      if (connection === 'connecting') {
        if (!this.status.qr && !this.status.pairingCode) this.status.state = 'connecting';
        this.status.connected = false;
        if (this.status.state === 'connecting') {
          console.log('[GOUTY GUARD] Conectando aos servidores do WhatsApp...');
        }
      }

      if (qr) {
        this.status.qr = qr;
        this.status.state = 'qr';
        resolveChallenge({ kind: 'qr' });
        if (!phone) {
          this.lastQr = qr;
          process.stdout.write('\n================================================\n');
          process.stdout.write('             GOUTY GUARD — QR WHATSAPP            \n');
          process.stdout.write('================================================\n');
          process.stdout.write('No WhatsApp: Aparelhos conectados > Conectar aparelho.\n\n');
          try {
            qrcodeTerminal.generate(qr, { small: true });
            process.stdout.write('\n[GOUTY GUARD] Leia o QR acima. Mantenha este terminal aberto.\n');
            process.stdout.write('[GOUTY GUARD] Se estiver usando o mesmo celular, use npm run pair.\n\n');
          } catch (error) {
            this.status.lastError = `Não foi possível desenhar o QR no terminal: ${error.message}`;
            console.error(`[GOUTY GUARD] ${this.status.lastError}`);
          }
        }
      }

      if (connection === 'open') {
        this.status = {
          ...this.status,
          state: 'connected', connected: true, qr: '', pairingCode: '',
          phone: String(socket.user?.id || '').split('@')[0].split(':')[0],
          name: socket.user?.name || socket.user?.verifiedName || 'WhatsApp',
          lastConnectedAt: Date.now(), lastError: '', reconnecting: false,
          disconnectCode: null, retryAttempt: 0
        };
        this.lastQr = '';
        logEvent('conexão', `WhatsApp conectado: ${this.status.phone}`, 'info');
        console.log(`[GOUTY GUARD] WhatsApp conectado com sucesso${this.status.phone ? `: ${this.status.phone}` : ''}. Grupo exclusivo: ${TARGET_GROUP_ID}.`);
        resolveChallenge({ kind: 'open' });
      }

      if (connection === 'close') {
        // Ignore late close events emitted by a socket that has already been replaced.
        if (this.socket !== socket) return;
        const statusCode = Number(lastDisconnect?.error?.output?.statusCode || 0) || null;
        const decision = classifyDisconnect(statusCode, DisconnectReason);
        const errorText = formatDisconnectError(lastDisconnect?.error, statusCode, decision);
        this.status.connected = false;
        this.status.qr = '';
        this.status.pairingCode = '';
        this.status.disconnectCode = statusCode;
        this.status.state = decision.kind;
        this.status.lastError = this.stoppedByUser ? '' : errorText;
        this.socket = null;
        rejectChallenge(new Error(this.status.lastError || 'A conexão foi encerrada antes do pareamento.'));
        logEvent('conexão', `WhatsApp desconectado: ${this.status.lastError || 'pausado pelo painel'}`, decision.retry ? 'warning' : 'error');
        console.error(`[GOUTY GUARD] ${this.status.lastError || 'Conexão pausada.'}`);

        void (async () => {
          // Close the SQLite handle before moving the database/WAL to backup.
          await closeThisAuthStore();
          if (decision.kind === 'logged_out') {
            try {
              const backup = await archiveAuthState('logged-out');
              if (backup) console.log(`[GOUTY GUARD] Sessão encerrada arquivada em: ${backup}`);
            } catch (error) {
              console.error(`[GOUTY GUARD] Não foi possível arquivar a sessão: ${error.message}`);
            }
          }
          if (decision.retry && !this.stoppedByUser) {
            const delay = decision.delayMs ?? reconnectDelay(this.status.retryAttempt, decision.kind);
            this.status.retryAttempt += 1;
            this.#scheduleReconnect(delay);
          } else if (!this.stoppedByUser) {
            console.error('[GOUTY GUARD] A reconexão automática foi interrompida para evitar tentativas inúteis. Corrija a sessão ou confira se há outra instância ativa.');
          }
        })();
      }
    });

    socket.ev.on('messages.upsert', async ({ messages, type }) => {
      // Only 'notify' represents new messages. 'append' may contain history and
      // must never replay old admin commands or moderation actions.
      if (type !== 'notify') return;
      for (const message of messages || []) {
        const remoteJid = message.key?.remoteJid || '';
        if (!remoteJid || message.key?.fromMe || remoteJid === 'status@broadcast') continue;
        // One-group deployment: no message from another group enters moderation.
        if (remoteJid.endsWith('@g.us') && !isTargetGroup(remoteJid)) continue;
        try {
          if (remoteJid.endsWith('@g.us')) {
            await handleGroupMessage(socket, message);
          } else if (remoteJid.endsWith('@s.whatsapp.net') || remoteJid.endsWith('@lid')) {
            await handleOwnerPrivateMessage(socket, message);
          }
        } catch (error) {
          const groupId = remoteJid.endsWith('@g.us') ? remoteJid : undefined;
          logEvent('bot', `Erro ao processar mensagem ${groupId ? 'de grupo' : 'privada'}: ${error.message}`, 'error', groupId ? { groupId } : {});
        }
      }
    });

    socket.ev.on('group-participants.update', async event => {
      if (!isTargetGroup(event?.id)) return;
      try { await handleGroupParticipantsUpdate(socket, event); }
      catch (error) { logEvent('bot', `Erro em evento de participante: ${error.message}`, 'error', { groupId: event?.id || '' }); }
    });

    socket.ev.on('group.join-request', async event => {
      if (!isTargetGroup(event?.id)) return;
      try { await handleGroupJoinRequest(socket, event); }
      catch (error) { logEvent('bot', `Erro em solicitação de entrada: ${error.message}`, 'error', { groupId: event?.id || '' }); }
    });

    if (needsPairingCode) {
      const normalized = normalizePhone(phone);
      if (!isValidPhone(normalized)) throw new Error('Telefone inválido. Use DDI + DDD + número, somente dígitos. Exemplo: 5511999999999.');
      const timeout = setTimeout(() => rejectChallenge(new Error('O WhatsApp não disponibilizou o desafio de vinculação em 60 segundos. Verifique internet, data/hora do Android e tente novamente.')), 60_000);
      try {
        await challengeReady;
        if (this.socket !== socket) throw new Error('A conexão foi substituída antes de solicitar o código.');
        if (this.status.connected) return this.snapshot();
        await this.#requestPairingCode(socket, normalized);
      } catch (error) {
        this.status.lastError = `Não foi possível gerar o código de vinculação: ${error.message}`;
        throw new Error(this.status.lastError);
      } finally {
        clearTimeout(timeout);
      }
    }

    return this.snapshot();
  }

  #scheduleReconnect(delayMs = 5000) {
    if (this.retryTimer || this.stoppedByUser) return;
    this.status.reconnecting = true;
    const delay = Math.max(500, Math.min(60_000, Number(delayMs) || 5000));
    console.log(`[GOUTY GUARD] Nova tentativa de conexão em ${Math.ceil(delay / 1000)}s...`);
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      try { await this.start(); }
      catch (error) {
        this.status.lastError = error.message;
        this.status.reconnecting = false;
        this.#scheduleReconnect(reconnectDelay(this.status.retryAttempt++));
      }
    }, delay);
    // Deliberately keep this timer referenced: without it Node may exit after
    // the WebSocket closes, before the next reconnect attempt runs.
  }

  async #closeAuthStore() {
    const close = this.closeAuthStore;
    if (!close) return;
    this.closeAuthStore = null;
    try { await close(); } catch (error) { console.error(`[GOUTY GUARD] Falha ao fechar o banco da sessão: ${error.message}`); }
  }

  async disconnect() {
    this.stoppedByUser = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const current = this.socket;
    this.socket = null;
    this.status = { ...this.status, state: 'offline', connected: false, qr: '', pairingCode: '', reconnecting: false, lastError: '' };
    try { current?.end(new Error('Desconexão solicitada pelo painel')); } catch {}
    await wait(250);
    await this.#closeAuthStore();
    logEvent('conexão', 'Conexão pausada pelo painel. A sessão foi preservada para reconectar no próximo início do serviço.', 'warning');
    return this.snapshot();
  }

  async resetSession() {
    this.stoppedByUser = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const current = this.socket;
    this.socket = null;
    try { current?.end(new Error('Sessão arquivada para novo pareamento')); } catch {}
    await wait(250);
    await this.#closeAuthStore();
    let backup = '';
    try { backup = archiveAuthState('manual'); }
    catch (error) { throw new Error(`Não foi possível preservar a sessão anterior: ${error.message}`); }
    this.status = { state: 'offline', connected: false, qr: '', pairingCode: '', phone: '', name: '', lastError: '', lastConnectedAt: 0, reconnecting: false, disconnectCode: null, retryAttempt: 0 };
    logEvent('conexão', `Sessão WhatsApp arquivada para novo pareamento${backup ? `: ${path.basename(backup)}` : ''}.`, 'warning');
    return this.snapshot();
  }

  async listGroups() {
    if (!this.socket || !this.status.connected) throw new Error('Conecte o WhatsApp antes de listar os grupos.');
    const result = await this.socket.groupFetchAllParticipating();
    return Object.values(result || {}).map(group => {
      const me = (group.participants || []).find(p => String(p.id || '') === String(this.socket.user?.id || '')
        || (p.phoneNumber && String(p.phoneNumber).replace(/\D/g, '') === String(this.socket.user?.id || '').split('@')[0].split(':')[0]));
      return {
        id: group.id,
        name: group.subject || group.id,
        participantsCount: group.participants?.length || 0,
        botIsAdmin: me?.admin === 'admin' || me?.admin === 'superadmin',
        announce: Boolean(group.announce),
        active: Boolean(getStore().groups[group.id]?.active),
        description: group.desc || ''
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  async groupDetails(groupId) {
    if (!this.socket || !this.status.connected) throw new Error('WhatsApp não está conectado.');
    const group = await this.socket.groupMetadata(groupId);
    const members = (group.participants || []).map(p => ({
      id: p.id,
      phone: p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? String(p.id).split('@')[0] : ''),
      admin: p.admin === 'admin' || p.admin === 'superadmin',
      role: p.admin === 'superadmin' ? 'Proprietário' : p.admin === 'admin' ? 'Administrador' : 'Participante'
    }));
    return {
      id: group.id,
      name: group.subject,
      description: group.desc || '',
      participantsCount: members.length,
      announce: Boolean(group.announce),
      botIsAdmin: (group.participants || []).some(p => (String(p.id || '') === String(this.socket.user?.id || '') || (p.phoneNumber && String(p.phoneNumber).replace(/\D/g, '') === String(this.socket.user?.id || '').split('@')[0].split(':')[0])) && (p.admin === 'admin' || p.admin === 'superadmin')),
      members
    };
  }

  async #waitForQr(socket, timeoutMs = 45000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (this.socket !== socket) throw new Error('A conexão foi reiniciada antes de gerar o QR.');
      if (this.status.qr) return;
      if (this.status.connected) throw new Error('O WhatsApp já está conectado.');
      if (this.status.lastError) throw new Error(this.status.lastError);
      await wait(250);
    }
    throw new Error('O WhatsApp não disponibilizou QR/desafio dentro de 45 segundos. Verifique a internet e tente novamente.');
  }

  async #requestPairingCode(socket, normalized) {
    if (this.socket !== socket) throw new Error('A conexão mudou. Reinicie o comando de pareamento.');
    const code = await socket.requestPairingCode(normalized);
    const displayCode = String(code || '').trim();
    if (!displayCode) throw new Error('O WhatsApp não retornou um código. Tente novamente ou use npm start para QR.');
    this.status.qr = '';
    this.status.pairingCode = displayCode;
    this.status.state = 'pairing';
    this.status.lastError = '';
    console.log('\n================================================');
    console.log('       GOUTY GUARD — CÓDIGO DE VINCULAÇÃO');
    console.log('================================================');
    console.log(`\n  ${displayCode}\n`);
    console.log('No WhatsApp: Aparelhos conectados > Conectar aparelho > Conectar com número de telefone.');
    console.log('Digite o código exatamente como aparece acima.\n');
    return this.snapshot();
  }

  async sendPairingCode(phone) {
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) throw new Error('Informe o telefone com DDI, DDD e número, somente dígitos. Exemplo: 5511999999999.');
    if (this.status.connected) throw new Error('O WhatsApp já está conectado.');
    if (!this.socket) return this.start({ phone: normalized });
    if (this.status.state !== 'pairing') await this.#waitForQr(this.socket);
    return this.#requestPairingCode(this.socket, normalized);
  }
}

export const whatsapp = new WhatsAppManager();
