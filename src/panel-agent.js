import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_FILE = path.join(ROOT, 'config', 'agent.json');
const BOT_VERSION = '1.0.4';

function readAgentConfig() {
  try {
    const value = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    const apiUrl = new URL(String(value.apiUrl || ''));
    if (apiUrl.protocol !== 'https:') throw new Error('A URL do painel precisa usar HTTPS.');
    if (!/^[a-f0-9]{20}$/.test(String(value.agentId || ''))) throw new Error('Identificador do terminal inválido.');
    if (!/^[a-f0-9]{64}$/.test(String(value.token || ''))) throw new Error('Token do terminal inválido.');
    return { apiUrl: apiUrl.toString(), agentId: value.agentId, token: value.token, label: String(value.label || 'Termux') };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Configuração da ligação com o painel inválida: ${error.message}`);
  }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function startPanelAgent({ whatsapp }) {
  let config;
  try { config = readAgentConfig(); }
  catch (error) {
    console.error(`[GOUTY BOT V1] ${error.message}`);
    return () => {};
  }
  if (!config) {
    console.log('[GOUTY BOT V1] Terminal ainda não vinculado ao painel admin. O bot funcionará normalmente.');
    return () => {};
  }

  console.log('[GOUTY BOT V1] Ligação com o painel admin habilitada.');
  let stopped = false;
  let timer = null;
  let retryMs = 5000;
  let lastNetworkWarning = 0;
  let commandResult = null;

  const sendHeartbeat = async () => {
    const snapshot = whatsapp.snapshot();
    const safeWhatsApp = {
      state: snapshot.state,
      connected: Boolean(snapshot.connected),
      lastError: String(snapshot.lastError || '').slice(0, 300),
      reconnecting: Boolean(snapshot.reconnecting),
      lastConnectedAt: Number(snapshot.lastConnectedAt || 0)
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(config.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.token}`,
          'X-Gouty-Agent': config.agentId
        },
        body: JSON.stringify({
          action: 'heartbeat',
          platform: `${process.platform} ${process.arch}`,
          version: BOT_VERSION,
          processId: process.pid,
          label: config.label,
          whatsapp: safeWhatsApp,
          commandResult
        }),
        signal: controller.signal
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(result.error || `Painel respondeu HTTP ${response.status}.`);
        if (response.status === 401 || response.status === 403) error.permanent = true;
        throw error;
      }
      commandResult = null;
      retryMs = 5000;
      if (result.command) await runCommand(result.command);
    } finally {
      clearTimeout(timeout);
    }
  };

  const runCommand = async command => {
    const type = String(command.type || '');
    try {
      if (type === 'start') {
        await whatsapp.start();
        commandResult = { type, ok: true, message: 'Solicitação de início recebida. O terminal está tentando conectar ao WhatsApp.' };
      } else if (type === 'pause') {
        await whatsapp.disconnect();
        commandResult = { type, ok: true, message: 'Conexão WhatsApp pausada pelo painel.' };
      } else if (type === 'reconnect') {
        await whatsapp.disconnect();
        await wait(1200);
        await whatsapp.start();
        commandResult = { type, ok: true, message: 'Reconexão solicitada. O terminal iniciou uma nova tentativa.' };
      } else {
        commandResult = { type: type.slice(0, 20), ok: false, message: 'Comando não reconhecido pelo terminal.' };
      }
      console.log(`[GOUTY BOT V1] Comando do painel executado: ${type || 'desconhecido'}.`);
    } catch (error) {
      commandResult = { type, ok: false, message: String(error.message || error).slice(0, 200) };
      console.error(`[GOUTY BOT V1] Falha no comando remoto ${type}: ${error.message}`);
    }
  };

  const loop = async () => {
    if (stopped) return;
    try {
      await sendHeartbeat();
    } catch (error) {
      if (error.permanent) {
        stopped = true;
        console.error(`[GOUTY BOT V1] A credencial deste terminal foi revogada ou recusada. Vincule novamente pelo painel. ${error.message}`);
        return;
      }
      if (Date.now() - lastNetworkWarning > 60000) {
        console.error(`[GOUTY BOT V1] Sem comunicação com o painel admin: ${error.message}`);
        lastNetworkWarning = Date.now();
      }
      retryMs = Math.min(30000, Math.max(5000, Math.round(retryMs * 1.5)));
    }
    if (!stopped) {
      // Keep the polling timer referenced so the process remains available
      // to receive admin commands while WhatsApp is temporarily disconnected.
      timer = setTimeout(loop, retryMs);
    }
  };

  loop();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
