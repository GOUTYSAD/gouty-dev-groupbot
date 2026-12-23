import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const valueAfter = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : ''; };
const code = valueAfter('--code').trim().toLowerCase();
const apiBase = String(process.env.GOUTY_ALERTA_API_URL || 'https://app.gouty.com.br/alerta/api.php').trim().replace(/\/+$/, '');

function fail(message) {
  console.error(`\n[GOUTY GUARD] ${message}\n`);
  process.exit(1);
}
if (!/^[a-hjkmnp-z2-9]{8}$/.test(code)) {
  fail('Use: npm run vincular-alerta -- --code 6v9f2jwr\nGere o código em Configuração > GOUTY GUARD no painel do GOUTY ALERTA.');
}
let apiUrl;
try { apiUrl = new URL(apiBase); } catch { fail('Endereço da API do GOUTY ALERTA inválido.'); }
if (apiUrl.protocol !== 'https:' || !apiUrl.pathname.endsWith('/api.php')) fail('A integração exige o endereço HTTPS do api.php do GOUTY ALERTA.');

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 15000);
let response;
try {
  response = await fetch(`${apiBase}?p=bot.pair`, {
    method: 'POST',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-GA-App': '1', 'User-Agent': 'GOUTY-GUARD/1.0.19' },
    body: JSON.stringify({ code, label: `GOUTY GUARD · ${os.hostname()}` }),
    signal: controller.signal,
    cache: 'no-store'
  });
} catch (error) {
  fail(error.name === 'AbortError' ? 'O servidor demorou demais. Gere outro código se este já tiver expirado.' : `Não foi possível acessar o GOUTY ALERTA: ${error.message}`);
} finally { clearTimeout(timeout); }
const result = await response.json().catch(() => ({}));
if (!response.ok || !result.ok || !/^[a-f0-9]{64}$/i.test(String(result.token || '')) || !/^[a-f0-9]{16}$/.test(String(result.integrationId || ''))) {
  const messages = {
    bot_pair_invalid: 'Código inválido ou já utilizado. Gere outro no painel.',
    bot_pair_expired: 'Esse código expirou. Gere um novo no painel.',
    bot_pair_locked: 'O limite de tentativas foi atingido. Gere outro código.',
    bot_pair_bad_code: 'O código precisa ter oito caracteres.'
  };
  fail(messages[result.code] || result.error || `O GOUTY ALERTA respondeu HTTP ${response.status}.`);
}

// Preserva as demais variáveis e troca somente o token de integração.
const envPath = path.join(ROOT, '.env');
let envText = '';
try { envText = fs.readFileSync(envPath, 'utf8'); } catch {}
const lines = envText.split(/\r?\n/).filter(line => !/^\s*GOUTY_ALERTA_API_TOKEN\s*=/.test(line));
while (lines.length && lines[lines.length - 1] === '') lines.pop();
lines.push(`GOUTY_ALERTA_API_TOKEN=${result.token}`);
const nextText = `${lines.join('\n')}\n`;
const tempPath = `${envPath}.tmp-${process.pid}`;
fs.writeFileSync(tempPath, nextText, { mode: 0o600 });
try { fs.chmodSync(tempPath, 0o600); } catch {}
fs.renameSync(tempPath, envPath);
try { fs.chmodSync(envPath, 0o600); } catch {}

console.log('\n==============================================');
console.log('       GOUTY GUARD — GOUTY ALERTA');
console.log('==============================================');
console.log('Terminal vinculado com sucesso.');
console.log('A credencial individual foi salva automaticamente neste aparelho.');
console.log('O código curto já foi consumido e não pode ser reutilizado.');
console.log('\nAgora inicie o bot com: npm run iniciar\n');
