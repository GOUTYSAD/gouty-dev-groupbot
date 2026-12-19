import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupRoot = path.join(os.homedir(), '.gouty-dev-backups', stamp);

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: ROOT, stdio: 'inherit', ...options });
}
function capture(command, args) {
  return execFileSync(command, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

async function main() {
  console.log('=== GOUTY BOT V1 — ATUALIZAÇÃO ===');
  const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
  if (!(nodeMajor >= 24 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13))) throw new Error(`Node.js ${process.versions.node} não é suportado. Instale Node.js 22.13 ou superior.`);
  if (capture('git', ['rev-parse', '--is-inside-work-tree']) !== 'true') throw new Error('Esta pasta não é um clone Git. Reinstale usando o repositório GitHub.');

  const branch = capture('git', ['branch', '--show-current']);
  if (!branch) throw new Error('HEAD está destacado. Entre na branch main (git switch main) e tente novamente.');
  const remote = capture('git', ['remote', 'get-url', 'origin']);
  if (!remote) throw new Error('Remote origin não configurado.');
  const changed = capture('git', ['status', '--porcelain', '--untracked-files=no']);
  if (changed) throw new Error('Há arquivos rastreados modificados localmente. Salve/commit essas alterações antes de atualizar. O atualizador não sobrescreve alterações locais.');

  await fs.mkdir(backupRoot, { recursive: true, mode: 0o700 });
  for (const name of ['.env', 'data']) {
    const source = path.join(ROOT, name);
    try {
      await fs.access(source);
      await fs.cp(source, path.join(backupRoot, name), { recursive: true, force: true });
    } catch {}
  }
  console.log(`Backup de sessão/configurações: ${backupRoot}`);

  const oldCommit = capture('git', ['rev-parse', 'HEAD']);
  console.log(`Endereço: ${remote}`);
  console.log(`Versão: ${branch}`);
  run('git', ['fetch', '--prune', 'origin']);
  try {
    run('git', ['pull', '--ff-only', 'origin', branch]);
    run('npm', ['install', '--omit=dev']);
  } catch (error) {
    console.error('A atualização falhou. Tentando restaurar o código anterior...');
    try { run('git', ['reset', '--hard', oldCommit]); } catch {}
    console.error(`Os dados locais permanecem preservados no backup: ${backupRoot}`);
    throw error;
  }

  const pm2 = spawnSync('pm2', ['describe', 'gouty-dev'], { cwd: ROOT, stdio: 'ignore' });
  if (pm2.status === 0) {
    run('pm2', ['restart', 'gouty-dev', '--update-env']);
    console.log('Serviço reiniciado.');
  } else {
    console.log('Código atualizado. Reinicie o bot manualmente: Ctrl+C e depois npm run iniciar.');
  }
  console.log('Atualização concluída. Sessão WhatsApp, advertências e configurações locais foram preservadas.');
}

main().catch(error => {
  console.error(`ERRO: ${error.message}`);
  process.exitCode = 1;
});
