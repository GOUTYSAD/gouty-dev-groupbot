import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(os.homedir(), '.gouty-dev-backups', `manual-${stamp}`);

await fs.mkdir(destination, { recursive: true, mode: 0o700 });
for (const name of ['.env', 'data']) {
  const source = path.join(ROOT, name);
  try {
    await fs.access(source);
    await fs.cp(source, path.join(destination, name), { recursive: true, force: true });
  } catch {}
}
console.log(`Backup criado em: ${destination}`);
console.log('O backup contém a sessão WhatsApp e dados locais. Não envie essa pasta ao GitHub.');
