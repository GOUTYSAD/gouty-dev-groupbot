import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.GOUTY_DATA_DIR || path.join(ROOT, 'data'));
const pidFile = path.join(dataDir, 'bot.pid');
const dbFile = path.join(dataDir, 'gouty.json');
const authDir = path.join(dataDir, 'auth_info_baileys');
const authDb = path.join(dataDir, 'gouty-whatsapp-auth.sqlite');

let running = false;
let pid = null;
try {
  pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  if (Number.isInteger(pid) && pid > 0) {
    try { process.kill(pid, 0); running = true; } catch {}
  }
} catch {}

let groups = {};
try { groups = JSON.parse(fs.readFileSync(dbFile, 'utf8')).groups || {}; } catch {}
const active = Object.values(groups).filter(group => group.active).length;
const total = Object.keys(groups).length;
const sessionExists = fs.existsSync(authDb) || (fs.existsSync(authDir) && fs.readdirSync(authDir).length > 0);
console.log('GOUTY BOT V1 — STATUS LOCAL');
console.log(`Processo: ${running ? `ATIVO (PID ${pid})` : 'não identificado como ativo'}`);
console.log(`Sessão WhatsApp local: ${sessionExists ? 'encontrada' : 'não encontrada'}`);
console.log(`Grupos registrados: ${total}`);
console.log(`Grupos com gerenciamento ativo: ${active}`);
console.log('Para status confiável do serviço em servidor, consulte também: pm2 status');
