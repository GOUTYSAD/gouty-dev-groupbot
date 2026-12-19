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
const pidFile = path.join(DATA_DIR, 'bot.pid');
fs.writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
try { fs.chmodSync(pidFile, 0o600); } catch {}

const wantsPairing = process.argv.includes('--pair');
const wantsWebPairing = process.argv.includes('--web');
let pairingServer = null;
let stopPanelAgent = () => {};
let phone = '';
if (wantsPairing) {
  const rl = readline.createInterface({ input, output });
  try {
    phone = (await rl.question('Digite o telefone do WhatsApp com código do país (ex.: 5511999999999): ')).replace(/\D/g, '');
  } finally {
    rl.close();
  }
  if (phone.length < 10 || phone.length > 15) {
    console.error('Número inválido. Use o código do país, DDD e número.');
    try { fs.unlinkSync(pidFile); } catch {}
    process.exit(1);
  }
}

console.log('');
console.log('================================================');
console.log('             GOUTY DEV — GROUP BOT              ');
console.log('================================================');
console.log(`Proprietário: ${BOT_CONFIG.ownerName}${BOT_CONFIG.ownerNumber ? ` (${BOT_CONFIG.ownerNumber})` : ' (telefone não configurado)'}`);
console.log(`Prefixo: ${BOT_CONFIG.prefix}`);
console.log('Escopo: somente grupos WhatsApp');
console.log('Dados locais: sessão, configurações por grupo e advertências em ./data');
console.log('================================================\n');

const shutdown = async signal => {
  console.log(`\\n[GOUTY DEV] Recebido ${signal}. Encerrando com segurança...`);
  try { stopPanelAgent(); } catch {}
  try { await whatsapp.disconnect(); } catch {}
  try { await saveStore(); } catch {}
  try { pairingServer?.close(); } catch {}
  try { fs.unlinkSync(pidFile); } catch {}
  process.exit(0);
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', error => {
  console.error('[GOUTY DEV] Promise rejeitada:', error?.stack || error);
  logEvent('sistema', `Promise rejeitada: ${error?.message || error}`, 'error');
});
process.on('uncaughtException', error => {
  console.error('[GOUTY DEV] Erro não tratado:', error?.stack || error);
  logEvent('sistema', `Erro não tratado: ${error?.message || error}`, 'error');
});

try {
  stopPanelAgent = startPanelAgent({ whatsapp });
  if (wantsWebPairing) {
    const { startPairingServer } = await import('./pairing-server.js');
    pairingServer = await startPairingServer();
    console.log('[GOUTY DEV] Abra no navegador deste celular: http://127.0.0.1:3333');
  }
  await whatsapp.start({ phone });
  logEvent('sistema', 'Processo GOUTY DEV iniciado. Aguardando conexão WhatsApp.', 'info');
} catch (error) {
  console.error(`[GOUTY DEV] Não foi possível iniciar a conexão: ${error.message}`);
  logEvent('conexão', `Falha ao iniciar: ${error.message}`, 'error');
  try { stopPanelAgent(); } catch {}
  try { await whatsapp.disconnect(); } catch {}
  try { pairingServer?.close(); } catch {}
  try { fs.unlinkSync(pidFile); } catch {}
  process.exitCode = 1;
}
