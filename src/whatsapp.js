import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { DATA_DIR, getStore, logEvent } from './store.js';
import { handleGroupMessage, handleGroupParticipantsUpdate } from './moderation.js';
import { classifyDisconnect, reconnectDelay, normalizePhone, isValidPhone } from './connection-policy.js';

const AUTH_DIR = path.join(DATA_DIR, 'auth_info_baileys');
const SESSION_BACKUP_DIR = path.join(DATA_DIR, 'session-backups');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function formatDisconnectError(error, statusCode, decision) {
  const message = String(error?.message || error || 'Conexão encerrada').slice(0, 240);
  return statusCode ? `${decision.message} (HTTP ${statusCode}: ${message})` : `${decision.message} (${message})`;
}

async function archiveAuthState(reason = 'manual') {
  if (!fs.existsSync(AUTH_DIR)) return '';
  fs.mkdirSync(SESSION_BACKUP_DIR, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = path.join(SESSION_BACKUP_DIR, `auth-${reason}-${stamp}`);
  fs.renameSync(AUTH_DIR, destination);
  try { fs.chmodSync(SESSION_BACKUP_DIR, 0o700); } catch {}
  return destination;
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
    fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(AUTH_DIR, 0o700); } catch {}
    this.status = {
      ...this.status, state: 'connecting', connected: false, qr: '', pairingCode: '',
      lastError: '', reconnecting: false, disconnectCode: null
    };

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    if (phone && state.creds?.registered) {
      console.log('[GOUTY DEV] Uma sessão já está salva. Vou tentar recuperar essa sessão em vez de criar outro vínculo.');
      console.log('[GOUTY DEV] Se ela estiver inválida, use: npm run pair:fresh');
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
      // Do not force shouldSyncHistoryMessage() to false. Baileys needs some
      // initial sync metadata (including LID mappings) for a stable session.
      retryRequestDelayMs: 500,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000
    });
    this.socket = socket;

    socket.ev.on('creds.update', async update => {
      try { await saveCreds(update); }
      catch (error) {
        this.status.lastError = `Falha ao salvar a sessão do WhatsApp: ${error.message}`;
        console.error(`[GOUTY DEV] ${this.status.lastError}`);
        logEvent('conexão', this.status.lastError, 'error');
      }
    });

    socket.ev.on('connection.update', update => {
      const { connection, lastDisconnect, qr } = update;

      if (connection === 'connecting') {
        if (!this.status.qr && !this.status.pairingCode) this.status.state = 'connecting';
        this.status.connected = false;
        resolveChallenge({ kind: 'connecting' });
        if (this.status.state === 'connecting') {
          console.log('[GOUTY DEV] Conectando aos servidores do WhatsApp...');
        }
      }

      if (qr) {
        this.status.qr = qr;
        this.status.state = 'qr';
        resolveChallenge({ kind: 'qr' });
        if (!phone) {
          this.lastQr = qr;
          process.stdout.write('\n================================================\n');
          process.stdout.write('             GOUTY DEV — QR WHATSAPP            \n');
          process.stdout.write('================================================\n');
          process.stdout.write('No WhatsApp: Aparelhos conectados > Conectar aparelho.\n\n');
          try {
            qrcodeTerminal.generate(qr, { small: true });
            process.stdout.write('\n[GOUTY DEV] Leia o QR acima. Mantenha este terminal aberto.\n');
            process.stdout.write('[GOUTY DEV] Se estiver usando o mesmo celular, use npm run pair.\n\n');
          } catch (error) {
            this.status.lastError = `Não foi possível desenhar o QR no terminal: ${error.message}`;
            console.error(`[GOUTY DEV] ${this.status.lastError}`);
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
        console.log(`[GOUTY DEV] WhatsApp conectado com sucesso${this.status.phone ? `: ${this.status.phone}` : ''}.`);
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
        console.error(`[GOUTY DEV] ${this.status.lastError || 'Conexão pausada.'}`);

        if (decision.kind === 'logged_out') {
          try {
            const backup = archiveAuthState('logged-out');
            if (backup) console.log(`[GOUTY DEV] Sessão encerrada arquivada em: ${backup}`);
          } catch (error) {
            console.error(`[GOUTY DEV] Não foi possível arquivar a sessão: ${error.message}`);
          }
        }

        if (decision.retry && !this.stoppedByUser) {
          const delay = decision.delayMs ?? reconnectDelay(this.status.retryAttempt, decision.kind);
          this.status.retryAttempt += 1;
          this.#scheduleReconnect(delay);
        } else if (!this.stoppedByUser) {
          console.error('[GOUTY DEV] A reconexão automática foi interrompida para evitar tentativas inúteis. Corrija a sessão ou confira se há outra instância ativa.');
        }
      }
    });

    socket.ev.on('messages.upsert', async ({ messages, type }) => {
      if (!['notify', 'append'].includes(type)) return;
      for (const message of messages || []) {
        const remoteJid = message.key?.remoteJid || '';
        if (!remoteJid.endsWith('@g.us') || message.key?.fromMe) continue;
        try { await handleGroupMessage(socket, message); }
        catch (error) { logEvent('bot', `Erro ao processar mensagem de grupo: ${error.message}`, 'error', { groupId: remoteJid }); }
      }
    });

    socket.ev.on('group-participants.update', async event => {
      try { await handleGroupParticipantsUpdate(socket, event); }
      catch (error) { logEvent('bot', `Erro em evento de participante: ${error.message}`, 'error', { groupId: event?.id || '' }); }
    });

    if (needsPairingCode) {
      const normalized = normalizePhone(phone);
      if (!isValidPhone(normalized)) throw new Error('Telefone inválido. Use DDI + DDD + número, somente dígitos. Exemplo: 5511999999999.');
      const timeout = setTimeout(() => rejectChallenge(new Error('O WhatsApp não enviou o desafio inicial em 45 segundos. Confira internet, data/hora do Android e tente novamente.')), 45_000);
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
    console.log(`[GOUTY DEV] Nova tentativa de conexão em ${Math.ceil(delay / 1000)}s...`);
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

  async disconnect() {
    this.stoppedByUser = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const current = this.socket;
    this.socket = null;
    this.status = { ...this.status, state: 'offline', connected: false, qr: '', pairingCode: '', reconnecting: false, lastError: '' };
    try { current?.end(new Error('Desconexão solicitada pelo painel')); } catch {}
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
    console.log('       GOUTY DEV — CÓDIGO DE VINCULAÇÃO');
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
