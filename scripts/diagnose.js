import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const AUTH = path.join(DATA, 'auth_info_baileys');
const AUTH_DB = path.join(DATA, 'gouty-whatsapp-auth.sqlite');
const checks = [];
const add = (name, ok, detail, severity = 'error') => checks.push({ name, ok, detail, severity });
const commandVersion = name => {
  const result = spawnSync(name, ['--version'], { encoding: 'utf8', timeout: 8000 });
  return result.status === 0 ? (result.stdout || result.stderr || '').trim().split(/\r?\n/)[0] : '';
};

const nodeVersion = process.versions.node;
const [nodeMajor, nodeMinor] = nodeVersion.split('.').map(Number);
const nodeOk = nodeMajor >= 24 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);
add('Node.js', nodeOk, nodeOk ? `v${nodeVersion} (SQLite nativo disponível)` : `Encontrado v${nodeVersion}; instale Node.js 22.13 ou superior.`);
const npmVersion = commandVersion('npm');
add('NPM', Boolean(npmVersion), npmVersion || 'NPM não encontrado. No Termux: pkg install -y npm.');
const gitVersion = commandVersion('git');
add('Git', Boolean(gitVersion), gitVersion || 'Git não encontrado. No Termux: pkg install -y git.', 'warn');
add('Diretório do projeto', fs.existsSync(path.join(ROOT, 'package.json')), ROOT);

// Lê apenas a presença da chave local do GOUTY ALERTA; nunca mostra o segredo.
let alertaToken = String(process.env.GOUTY_ALERTA_API_TOKEN || '').trim();
if (!alertaToken) {
  try {
    const envText = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
    const match = envText.match(/^\s*GOUTY_ALERTA_API_TOKEN\s*=\s*[\"']?([^\r\n\"']+)/m);
    alertaToken = String(match?.[1] || '').trim();
  } catch {}
}
const alertaTokenOk = /^[a-f0-9]{64}$/i.test(alertaToken);
add('Integração GOUTY ALERTA', alertaTokenOk, alertaTokenOk
  ? 'credencial individual encontrada (o segredo não será exibido)'
  : 'terminal ainda não vinculado. Gere um código em Configuração > GOUTY GUARD no painel do ALERTA e execute npm run vincular-alerta -- --code CODIGO.', 'warn');

for (const dependency of ['@whiskeysockets/baileys', 'qrcode-terminal', 'pino', 'dotenv']) {
  try {
    import.meta.resolve(dependency);
    add(`Dependência ${dependency}`, true, 'instalada');
  } catch {
    add(`Dependência ${dependency}`, false, 'ausente. Execute: npm install --omit=dev');
  }
}

try {
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const probe = path.join(DATA, `.gouty-write-test-${process.pid}`);
  fs.writeFileSync(probe, 'ok', { mode: 0o600 });
  fs.unlinkSync(probe);
  add('Permissão de gravação', true, 'pasta data/ pode ser gravada');
} catch (error) {
  add('Permissão de gravação', false, error.message);
}

let sessionFiles = 0;
let registered = false;
try {
  if (fs.existsSync(AUTH)) {
    sessionFiles = fs.readdirSync(AUTH).length;
    const credsPath = path.join(AUTH, 'creds.json');
    if (fs.existsSync(credsPath)) registered = Boolean(JSON.parse(fs.readFileSync(credsPath, 'utf8')).registered);
  }
  const sqliteExists = fs.existsSync(AUTH_DB);
  const hasSession = sessionFiles > 0 || sqliteExists;
  add('Sessão WhatsApp', hasSession, hasSession ? `${sqliteExists ? 'Banco SQLite encontrado' : `${sessionFiles} arquivo(s) de sessão legado`}${registered ? '; credencial registrada' : ''}` : 'Nenhuma sessão encontrada. O primeiro início deve gerar QR ou código numérico.', 'warn');
} catch (error) {
  add('Sessão WhatsApp', false, `Arquivos de sessão não puderam ser lidos: ${error.message}`);
}

try {
  const agent = path.join(ROOT, 'config', 'agent.json');
  if (fs.existsSync(agent)) {
    const data = JSON.parse(fs.readFileSync(agent, 'utf8'));
    add('Ligação com painel', Boolean(data.apiUrl && data.agentId && data.token), 'credencial local encontrada (o segredo não será exibido)', 'warn');
  } else add('Ligação com painel', true, 'terminal ainda não vinculado; o bot pode funcionar sem painel', 'warn');
} catch (error) {
  add('Ligação com painel', false, `configuração inválida: ${error.message}`);
}

console.log('\n===============================================');
console.log('       GOUTY GUARD — DIAGNÓSTICO LOCAL');
console.log('===============================================');
console.log(`Sistema: ${os.platform()} ${os.arch()}`);
console.log(`Node: ${nodeVersion} | Projeto: GOUTY GUARD`);
for (const check of checks) {
  const mark = check.ok ? 'OK' : (check.severity === 'warn' ? 'AVISO' : 'FALHA');
  console.log(`[${mark}] ${check.name}: ${check.detail}`);
}
const failed = checks.filter(item => !item.ok && item.severity === 'error');
const warnings = checks.filter(item => !item.ok && item.severity === 'warn');
console.log(`\nResultado: ${failed.length} falha(s), ${warnings.length} aviso(s).`);
if (failed.length) process.exitCode = 1;
