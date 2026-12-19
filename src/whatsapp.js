import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { DATA_DIR, getStore, logEvent } from './store.js';
import { handleGroupMessage, handleGroupParticipantsUpdate } from './moderation.js';

const AUTH_DIR = path.join(DATA_DIR, 'auth_info_baileys');

class WhatsAppManager {
  constructor() {
    this.socket = null;
    this.status = {
      state: 'offline', connected: false, qr: '', pairingCode: '', phone: '',
      name: '', lastError: '', lastConnectedAt: 0, reconnecting: false
    };
    this.starting = null;
    this.retryTimer = null;
    this.stoppedByUser = false;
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
    this.stoppedByUser = false;
    this.starting = this.#startSocket(phone).finally(() => { this.starting = null; });
    return this.starting;
  }

  async #startSocket(phone) {
    fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
    this.status = { ...this.status, state: 'connecting', connected: false, qr: '', pairingCode: '', lastError: '', reconnecting: false };
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const socket = makeWASocket({
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      retryRequestDelayMs: 250,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000
    });
    this.socket = socket;

    socket.ev.on('creds.update', saveCreds);
    socket.ev.on('connection.update', async update => {
      const { connection, lastDisconnect, qr } = update;
      if (connection === 'connecting') {
        if (!this.status.qr && !this.status.pairingCode) this.status.state = 'connecting';
        this.status.connected = false;
      }
      if (qr && !this.status.pairingCode) {
        // Retain the payload only in memory for the optional local pairing page.
        // For terminal output, use the renderer recommended by Baileys docs.
        this.status.qr = qr;
        this.status.state = 'qr';
        process.stdout.write('\n[GOUTY DEV] QR CODE DO WHATSAPP\n');
        process.stdout.write('[GOUTY DEV] WhatsApp > Aparelhos conectados > Conectar aparelho\n\n');
        try {
          qrcodeTerminal.generate(qr, { small: true });
          process.stdout.write('\n[GOUTY DEV] Leia o QR acima. Mantenha este terminal aberto.\n\n');
        } catch (error) {
          this.status.lastError = `Não foi possível desenhar o QR no terminal: ${error.message}`;
          console.error(`[GOUTY DEV] ${this.status.lastError}`);
        }
      }
      if (connection === 'open') {
        this.status = {
          ...this.status,
          state: 'connected', connected: true, qr: '', pairingCode: '',
          phone: String(socket.user?.id || '').split('@')[0].split(':')[0],
          name: socket.user?.name || socket.user?.verifiedName || 'WhatsApp',
          lastConnectedAt: Date.now(), lastError: '', reconnecting: false
        };
        logEvent('conexão', `WhatsApp conectado: ${this.status.phone}`, 'info');
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        this.status.connected = false;
        this.status.qr = '';
        this.status.state = loggedOut ? 'logged_out' : 'offline';
        this.status.lastError = this.stoppedByUser ? '' : (lastDisconnect?.error?.message || 'Conexão encerrada');
        logEvent('conexão', `WhatsApp desconectado: ${this.status.lastError || (this.stoppedByUser ? 'pausado pelo painel' : 'Conexão encerrada')}`, loggedOut ? 'warning' : this.stoppedByUser ? 'info' : 'error');
        if (loggedOut) {
          try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch {}
          if (this.socket === socket) this.socket = null;
        }
        if (!loggedOut && !this.stoppedByUser) this.#scheduleReconnect();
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

    if (phone && !state.creds.registered) {
      const normalized = String(phone).replace(/\D/g, '');
      if (normalized.length < 10 || normalized.length > 15) throw new Error('Informe o telefone com código do país, DDD e número. Exemplo: 5511999999999.');
      try {
        // Wait until Baileys has emitted its first QR/challenge before requesting
        // the pairing code. Requesting it immediately after makeWASocket can race
        // the initial handshake, especially on slower Termux connections.
        await this.#waitForQr(socket);
        await this.#requestPairingCode(socket, normalized);
      } catch (error) {
        this.status.lastError = `Não foi possível gerar o código de emparelhamento: ${error.message}`;
        throw error;
      }
    }

    return this.snapshot();
  }

  #scheduleReconnect() {
    if (this.retryTimer || this.stoppedByUser) return;
    this.status.reconnecting = true;
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      try { await this.start(); }
      catch (error) {
        this.status.lastError = error.message;
        this.#scheduleReconnect();
      }
    }, 5000);
    this.retryTimer.unref?.();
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
    try { await current?.logout(); } catch {
      try { current?.end(new Error('Sessão removida pelo painel')); } catch {}
    }
    try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch (error) {
      throw new Error(`Não foi possível remover a sessão local: ${error.message}`);
    }
    this.status = { state: 'offline', connected: false, qr: '', pairingCode: '', phone: '', name: '', lastError: '', lastConnectedAt: 0, reconnecting: false };
    logEvent('conexão', 'Sessão WhatsApp removida pelo painel. Será necessário vincular novamente.', 'warning');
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
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error('O WhatsApp não disponibilizou o QR dentro de 45 segundos. Verifique a internet e tente novamente.');
  }

  async #requestPairingCode(socket, normalized) {
    const code = await socket.requestPairingCode(normalized);
    this.status.qr = '';
    this.status.pairingCode = String(code || '').match(/.{1,4}/g)?.join('-') || String(code || '');
    this.status.state = 'pairing';
    this.status.lastError = '';
    console.log(`\n[GOUTY DEV] Código de pareamento: ${this.status.pairingCode}`);
    return this.snapshot();
  }

  async sendPairingCode(phone) {
    const normalized = String(phone || '').replace(/\D/g, '');
    if (normalized.length < 10 || normalized.length > 15) throw new Error('Informe o telefone com código do país, DDD e número. Exemplo: 5511999999999.');
    if (this.status.connected) throw new Error('O WhatsApp já está conectado.');
    if (!this.socket) return this.start({ phone: normalized });
    if (this.status.state !== 'pairing') await this.#waitForQr(this.socket);
    return this.#requestPairingCode(this.socket, normalized);
  }
}

export const whatsapp = new WhatsAppManager();
