import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const valueAfter = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : '';
};
const apiValue = valueAfter('--panel');
const code = valueAfter('--code').replace(/\D/g, '');

function fail(message) {
  console.error(`\n[GOUTY BOT V1] ${message}\n`);
  process.exit(1);
}

if (!apiValue || !/^\d{8}$/.test(code)) {
  fail('Use: npm run link -- --panel https://seu-dominio.com/agent-api.php --code 12345678');
}

let apiUrl;
try { apiUrl = new URL(apiValue); }
catch { fail('Endereço do painel inválido.'); }
if (apiUrl.protocol !== 'https:') fail('A ligação ao painel exige HTTPS.');
if (!apiUrl.pathname.endsWith('/index.php') || apiUrl.searchParams.get('api') !== 'agent') fail('Use o endereço de API copiado da aba Conectar terminal do painel GOUTY DEV.');

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 15000);
let response;
try {
  response = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'enroll',
      code,
      label: process.env.GOUTY_DEVICE_NAME || 'Termux',
      platform: `${process.platform} ${process.arch}`,
      version: '1.0.0'
    }),
    signal: controller.signal
  });
} catch (error) {
  fail(`Não foi possível alcançar o painel: ${error.message}. Confira internet e endereço HTTPS.`);
} finally {
  clearTimeout(timeout);
}

const result = await response.json().catch(() => ({}));
if (!response.ok || !result.ok || !result.agentId || !result.token) {
  fail(result.error || `O painel respondeu HTTP ${response.status}.`);
}

const configDir = path.join(ROOT, 'config');
fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
try { fs.chmodSync(configDir, 0o700); } catch {}
const target = path.join(configDir, 'agent.json');
const temporary = `${target}.tmp`;
const config = {
  apiUrl: apiUrl.toString(),
  agentId: result.agentId,
  token: result.token,
  label: process.env.GOUTY_DEVICE_NAME || 'Termux',
  linkedAt: new Date().toISOString()
};
fs.writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
try { fs.chmodSync(temporary, 0o600); } catch {}
fs.renameSync(temporary, target);
try { fs.chmodSync(target, 0o600); } catch {}

console.log('\n==============================================');
console.log('       GOUTY BOT V1 — TERMINAL VINCULADO');
console.log('==============================================');
console.log('Este aparelho foi vinculado ao painel admin.');
console.log('O token foi salvo localmente, protegido por permissões do Android.');
console.log('\nIniciando o bot no terminal...\n');
