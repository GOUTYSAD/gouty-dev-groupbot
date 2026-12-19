import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const AUTH = path.join(DATA, 'auth_info_baileys');
const AUTH_DB = path.join(DATA, 'gouty-whatsapp-auth.sqlite');
const PID = path.join(DATA, 'bot.pid');

try {
  const pid = Number(fs.readFileSync(PID, 'utf8').trim());
  if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
    try {
      process.kill(pid, 0);
      throw new Error(`O GOUTY já está em execução (PID ${pid}). Pressione CTRL+C no outro terminal antes de criar uma nova sessão.`);
    } catch (error) {
      if (error.message.startsWith('O GOUTY')) throw error;
      if (error.code !== 'ESRCH' && error.code !== 'ENOENT') throw error;
    }
  }
} catch (error) {
  if (!['ENOENT'].includes(error.code)) throw error;
}

const authFiles = [AUTH, AUTH_DB, `${AUTH_DB}-wal`, `${AUTH_DB}-shm`].filter(item => fs.existsSync(item));
if (authFiles.length) {
  const backups = path.join(DATA, 'session-backups');
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backups, `auth-before-pair-${stamp}`);
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  for (const item of authFiles) fs.renameSync(item, path.join(target, path.basename(item)));
  console.log(`[GOUTY BOT V1] Sessão anterior preservada em: ${target}`);
} else {
  console.log('[GOUTY BOT V1] Nenhuma sessão anterior encontrada. Iniciando primeiro pareamento.');
}

console.log('[GOUTY BOT V1] Iniciando o pareamento numérico...\n');
const result = spawnSync(process.execPath, ['src/runtime.js', '--pair'], { cwd: ROOT, stdio: 'inherit' });
if (result.error) {
  console.error(`[GOUTY BOT V1] Não foi possível abrir o pareamento: ${result.error.message}`);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
