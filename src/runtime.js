import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { initStore, saveStore, logEvent, DATA_DIR, BOT_CONFIG } from './store.js';
import { whatsapp } from './whatsapp.js';
import { startPanelAgent } from './panel-agent.js';

initStore();
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
try { fs.chmodSync(DATA_DIR, 0o700); } catch {}
const pidFile = path.join(DATA_DIR, 'bot.pid');
let pidFd = null;

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function acquirePidLock() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      pidFd = fs.openSync(pidFile, 'wx', 0o600);
      fs.writeFileSync(pidFd, `${process.pid}\n`);
      try { fs.fchmodSync(pidFd, 0o600); } catch {}
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let currentPid = 0;
      try { currentPid = Number(fs.readFileSync(pidFile, 'utf8').trim()); } catch {}
      if (processIsAlive(currentPid)) {
        throw new Error(`O GOUTY GUARD já está aberto (PID ${currentPid}). Não inicie outro processo usando a mesma sessão.`);
      }
      try { fs.unlinkSync(pidFile); } catch {}
    }
  }
  throw new Error('Não foi possível obter o bloqueio do processo. Confira data/bot.pid.');
}

function releasePidLock() {
  try { if (pidFd !== null) fs.closeSync(pidFd); } catch {}
  pidFd = null;
  try {
    if (fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid)) fs.unlinkSync(pidFile);
  } catch {}
}

acquirePidLock();

const wantsPairing = process.argv.includes('--pair');
const wantsWebPairing = process.argv.includes('--web');
let pairingServer = null;
let stopPanelAgent = () => {};
let phone = '';
let shuttingDown = false;
const keepAliveTimer = setInterval(() => {}, 60_000);

if (wantsPairing) {
  const rl = readline.createInterface({ input, output });
  try {
    phone = (await rl.question('Digite o WhatsApp que será vinculado (DDI + DDD + número, somente dígitos): ')).replace(/\D/g, '');
  } finally {
    rl.close();
  }
  if (phone.length < 10 || phone.length > 15) {
    console.error('Número inválido. Exemplo: 5511999999999');
    clearInterval(keepAliveTimer);
    releasePidLock();
    process.exit(1);
  }
}

console.log('\n================================================');
console.log('             GOUTY GUARD — ADMINISTRAÇÃO DE GRUPOS');
console.log('================================================');
console.log(`Proprietário: ${BOT_CONFIG.ownerName}${BOT_CONFIG.ownerNumber ? ` (${BOT_CONFIG.ownerNumber})` : ' (telefone não configurado)'}`);
console.log(`Comandos começam com: ${BOT_CONFIG.prefix}`);
console.log(`Grupo exclusivo: ${BOT_CONFIG.targetGroupId}`);
console.log('Uso: administração exclusiva do grupo configurado');
console.log('Dados salvos neste aparelho: sessão, grupos e advertências (pasta ./data)');
console.log('================================================\n');

const shutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[GOUTY GUARD] Recebido ${signal}. Encerrando com segurança...`);
  clearInterval(keepAliveTimer);
  try { stopPanelAgent(); } catch {}
  try { await Promise.race([whatsapp.disconnect(), new Promise(resolve => setTimeout(resolve, 5000))]); } catch {}
  try { await saveStore(); } catch (error) { console.error(`[GOUTY GUARD] Falha ao salvar dados: ${error.message}`); }
  try { pairingServer?.close(); } catch {}
  releasePidLock();
  process.exitCode = exitCode;
};

process.once('SIGINT', () => { void shutdown('SIGINT', 0); });
process.once('SIGTERM', () => { void shutdown('SIGTERM', 0); });
process.once('uncaughtException', error => {
  console.error('[GOUTY GUARD] Erro fatal não tratado:', error?.stack || error);
  logEvent('sistema', `Erro fatal: ${error?.message || error}`, 'error');
  void shutdown('ERRO FATAL', 1);
});
process.on('unhandledRejection', error => {
  console.error('[GOUTY GUARD] Promise rejeitada:', error?.stack || error);
  logEvent('sistema', `Promise rejeitada: ${error?.message || error}`, 'error');
});

try {
  stopPanelAgent = startPanelAgent({ whatsapp });
  if (wantsWebPairing) {
    const { startPairingServer } = await import('./pairing-server.js');
    pairingServer = await startPairingServer();
    console.log('[GOUTY GUARD] Abra no navegador deste celular: http://127.0.0.1:3333');
  }
  await whatsapp.start({ phone });
  logEvent('sistema', 'Processo GOUTY GUARD iniciado. Aguardando conexão WhatsApp.', 'info');
  console.log('[GOUTY GUARD] Processo ativo. Para encerrar, use CTRL+C.');
} catch (error) {
  console.error(`[GOUTY GUARD] Não foi possível iniciar: ${error.message}`);
  logEvent('conexão', `Falha ao iniciar: ${error.message}`, 'error');
  await shutdown('FALHA NA INICIALIZAÇÃO', 1);
}
