#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

IS_TERMUX=0
if [ -n "${TERMUX_VERSION:-}" ] || [ -n "${PREFIX:-}" ] && [[ "${PREFIX:-}" == *com.termux* ]]; then
  IS_TERMUX=1
fi

if [ "$IS_TERMUX" -eq 1 ]; then
  if ! command -v node >/dev/null 2>&1; then
    echo "[Termux] Instalando Node.js LTS..."
    pkg install -y nodejs-lts
  fi
  # Desde nodejs-lts 24.13.0, o pacote do Termux deixou de incluir npm.
  if ! command -v npm >/dev/null 2>&1; then
    echo "[Termux] Instalando npm separadamente..."
    pkg install -y npm
  fi
  if ! command -v git >/dev/null 2>&1; then
    echo "[Termux] Instalando Git..."
    pkg install -y git
  fi
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js não encontrado. No Termux execute: pkg install -y nodejs-lts"
  exit 1
fi

NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js 20 ou superior é obrigatório. Atual: $(node -v)"
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm não encontrado. No Termux, rode: pkg install -y npm"
  exit 1
fi

mkdir -p data
chmod 700 data 2>/dev/null || true
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env 2>/dev/null || true
fi

echo "Node.js: $(node -v)"
echo "npm: $(npm -v)"
npm install --omit=dev
npm run check
npm run selftest

cat <<'TXT'

Instalação concluída.

Para exibir o QR Code diretamente neste terminal: npm start
Atalho equivalente no Termux: npm run connect
Alternativa para gerar código numérico: npm run pair
Para atualizar pelo GitHub: npm run update
Para fazer backup da sessão e dados: npm run backup
Para consultar o status local: npm run status

O bot inicia com as proteções desligadas. Em cada grupo, promova o bot a administrador e envie !ativarbot.
Depois, habilite as proteções necessárias individualmente.
TXT
