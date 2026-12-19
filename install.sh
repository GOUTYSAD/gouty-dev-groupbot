#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")"

IS_TERMUX=0
if [[ -n "${TERMUX_VERSION:-}" || "${PREFIX:-}" == *com.termux* ]]; then IS_TERMUX=1; fi

if [[ "$IS_TERMUX" -eq 1 ]]; then
  command -v pkg >/dev/null 2>&1 || { echo '[GOUTY] Abra o Termux oficial; pkg não foi encontrado.' >&2; exit 1; }
  echo '[GOUTY 1/6] Atualizando a lista de pacotes...'
  pkg update -y
  echo '[GOUTY 2/6] Instalando ferramentas básicas...'
  pkg install -y ca-certificates curl git
  if ! command -v node >/dev/null 2>&1; then
    pkg install -y nodejs-lts
  fi
  if ! command -v npm >/dev/null 2>&1; then
    echo '[GOUTY] Esta versão do Termux distribui NPM separadamente.'
    pkg install -y npm
  fi
else
  command -v node >/dev/null 2>&1 || { echo 'Node.js 22.13+ não encontrado.' >&2; exit 1; }
  command -v npm >/dev/null 2>&1 || { echo 'NPM não encontrado.' >&2; exit 1; }
  command -v git >/dev/null 2>&1 || { echo 'Git não encontrado.' >&2; exit 1; }
fi

hash -r
command -v node >/dev/null 2>&1 || { echo '[GOUTY] Instalação do Node.js falhou.' >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo '[GOUTY] Instalação do NPM falhou. No Termux: pkg install -y npm' >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo '[GOUTY] Git não encontrado.' >&2; exit 1; }
NODE_OK="$(node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>=24 || (a===23 && b>=4) || (a===22 && b>=13) ? 0 : 1)" && echo yes || echo no)"
[[ "$NODE_OK" == yes ]] || { echo "[GOUTY] Node.js 22.13+ obrigatório para o SQLite nativo; encontrado $(node -v). Atualize o pacote nodejs-lts." >&2; exit 1; }

mkdir -p data
chmod 700 data 2>/dev/null || true
mkdir -p config
if [[ ! -f config/bot.json ]]; then
  echo '[GOUTY] config/bot.json não encontrado. O instalador não vai sobrescrever suas configurações.' >&2
  exit 1
fi
if [[ ! -f .env ]]; then cp .env.example .env; chmod 600 .env 2>/dev/null || true; fi

echo '[GOUTY 3/6] Ambiente detectado:'
printf '  Node.js: %s\n  NPM: %s\n  Git: %s\n' "$(node -v)" "$(npm -v)" "$(git --version)"
echo '[GOUTY 4/6] Instalando dependências...'
npm install --omit=dev --no-audit --no-fund

echo '[GOUTY 5/6] Verificando o projeto...'
npm run check
npm run selftest
npm run diagnose

echo '[GOUTY 6/6] Instalação concluída.'
cat <<'TXT'

COMO USAR:
  QR Code (use outro aparelho para escanear): npm run iniciar
  Código numérico (mais fácil no mesmo celular): npm run parear
  Novo pareamento com backup da sessão antiga: npm run parear-novo
  Diagnóstico a qualquer momento: npm run diagnostico
  Verificar código e testes: npm run verificar && npm run testar

No WhatsApp: Configurações > Aparelhos conectados > Conectar aparelho.
Mantenha o Termux aberto. No Android, remova a restrição de bateria do Termux.
TXT
