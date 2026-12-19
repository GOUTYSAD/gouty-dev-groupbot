#!/usr/bin/env bash
set -Eeuo pipefail

# GOUTY BOT V1 — instalador público de um comando.
# Os três valores abaixo são preenchidos automaticamente pelo publicador do painel.
GOUTY_REPO_OWNER='GOUTYSAD'
GOUTY_REPO_NAME='gouty-dev-groupbot'
GOUTY_REPO_BRANCH='main'

APP_DIR="${GOUTY_INSTALL_DIR:-$HOME/gouty-dev}"
REPO_URL="https://github.com/${GOUTY_REPO_OWNER}/${GOUTY_REPO_NAME}.git"

fail() { printf '\n[ GOUTY BOT V1 ] ERRO: %s\n' "$*" >&2; exit 1; }
trap 'code=$?; printf "\\n[ GOUTY BOT V1 ] A instalação foi interrompida na linha %s (código %s).\\n" "$LINENO" "$code" >&2' ERR

if [[ "$GOUTY_REPO_OWNER" == __GOUTY_* || "$GOUTY_REPO_NAME" == __GOUTY_* || "$GOUTY_REPO_BRANCH" == __GOUTY_* ]]; then
  fail "Este instalador ainda não foi publicado pelo painel GOUTY BOT V1. Publique o bot no GitHub e copie o comando atualizado da aba Instalação."
fi

printf '\n=============================================\n'
printf '          GOUTY BOT V1 — INSTALADOR             \n'
printf '=============================================\n'
printf 'Repositório: %s/%s (%s)\n\n' "$GOUTY_REPO_OWNER" "$GOUTY_REPO_NAME" "$GOUTY_REPO_BRANCH"

IS_TERMUX=0
if [[ -n "${TERMUX_VERSION:-}" || "${PREFIX:-}" == *com.termux* ]]; then IS_TERMUX=1; fi

if [[ "$IS_TERMUX" -eq 1 ]]; then
  command -v pkg >/dev/null 2>&1 || fail "O gerenciador pkg não foi encontrado. Abra o Termux oficial e tente novamente."
  echo '[1/5] Preparando o Termux...'
  pkg update -y
  pkg install -y ca-certificates git curl

  if ! command -v node >/dev/null 2>&1; then
    echo '[2/5] Instalando Node.js LTS...'
    pkg install -y nodejs-lts
  fi
  if ! command -v npm >/dev/null 2>&1; then
    echo 'Instalando o npm separado (necessário em versões recentes do Termux)...'
    pkg install -y npm
  fi
  NODE_OK="$(node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit((a>=24 || (a===23 && b>=4) || (a===22 && b>=13)) ? 0 : 1)" && echo yes || echo no 2>/dev/null)"
  if [[ "$NODE_OK" != yes ]]; then
    echo '[GOUTY BOT V1] Atualizando os pacotes do Termux para obter Node.js compatível com SQLite...'
    pkg upgrade -y
    pkg install -y nodejs-lts npm
    hash -r
  fi
else
  echo '[1/5] Verificando ferramentas do sistema...'
  command -v git >/dev/null 2>&1 || fail 'Git não está instalado. Instale Git e execute novamente.'
  command -v curl >/dev/null 2>&1 || fail 'curl não está instalado. Instale curl e execute novamente.'
  command -v node >/dev/null 2>&1 || fail 'Node.js 22.13 ou superior não está instalado.'
  command -v npm >/dev/null 2>&1 || fail 'npm não está instalado.'
fi

command -v node >/dev/null 2>&1 || fail 'Não foi possível instalar Node.js. Confira os repositórios do Termux.'
command -v npm >/dev/null 2>&1 || fail 'Não foi possível instalar npm. No Termux, execute: pkg install npm'
command -v git >/dev/null 2>&1 || fail 'Git não está instalado.'
NODE_OK="$(node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit((a>=24 || (a===23 && b>=4) || (a===22 && b>=13)) ? 0 : 1)" && echo yes || echo no)"
[[ "$NODE_OK" == yes ]] || fail "O GOUTY BOT V1 precisa de Node.js 22.13+ para usar SQLite nativo. Versão encontrada: $(node -v). Atualize com: pkg update -y && pkg upgrade -y && pkg install -y nodejs-lts npm"
printf 'Node.js: %s | npm: %s\n' "$(node -v)" "$(npm -v)"

mkdir -p "$(dirname "$APP_DIR")"
if [[ -d "$APP_DIR/.git" ]]; then
  echo '[3/5] Instalação existente encontrada. Atualizando com backup...'
  git -C "$APP_DIR" remote set-url origin "$REPO_URL"
  cd "$APP_DIR"
  npm run update
elif [[ -e "$APP_DIR" ]]; then
  BACKUP_DIR="${APP_DIR}.backup-$(date +%Y%m%d-%H%M%S)"
  echo "[3/5] Pasta antiga encontrada. Preservando em: $BACKUP_DIR"
  mv "$APP_DIR" "$BACKUP_DIR"
  echo '[4/5] Baixando o GOUTY BOT V1 por HTTPS (sem chave SSH)...'
  if ! git clone --depth 1 --branch "$GOUTY_REPO_BRANCH" "$REPO_URL" "$APP_DIR"; then
    fail "Não foi possível baixar o repositório. Para instalação sem login, ele precisa estar PUBLIC no GitHub: https://github.com/${GOUTY_REPO_OWNER}/${GOUTY_REPO_NAME}/settings"
  fi
  cd "$APP_DIR"
else
  echo '[3/5] Baixando o GOUTY BOT V1 por HTTPS (sem chave SSH)...'
  if ! git clone --depth 1 --branch "$GOUTY_REPO_BRANCH" "$REPO_URL" "$APP_DIR"; then
    fail "Não foi possível baixar o repositório. Para instalação sem login, ele precisa estar PUBLIC no GitHub: https://github.com/${GOUTY_REPO_OWNER}/${GOUTY_REPO_NAME}/settings"
  fi
  cd "$APP_DIR"
fi

# Preserve local WhatsApp session and local environment from a previous non-Git install.
if [[ -n "${BACKUP_DIR:-}" ]]; then
  [[ ! -f "$BACKUP_DIR/.env" ]] || cp -p "$BACKUP_DIR/.env" "$APP_DIR/.env"
  [[ ! -d "$BACKUP_DIR/data" ]] || cp -a "$BACKUP_DIR/data" "$APP_DIR/data"
fi

[[ -f package.json && -f install.sh ]] || fail 'O repositório baixado não contém os arquivos do GOUTY BOT V1 esperados.'

echo '[4/5] Instalando dependências e executando verificações...'
bash install.sh

echo '[5/5] Preparando a conexão do WhatsApp...'
printf '\nComo deseja conectar?\n'
printf '  1) QR Code — precisa de outro aparelho para escanear.\n'
printf '  2) Código numérico — recomendado se o WhatsApp está neste mesmo celular.\n\n'
read -r -p 'Escolha [2]: ' CONNECTION_MODE
case "${CONNECTION_MODE:-2}" in
  1)
    printf '\nAbra WhatsApp > Aparelhos conectados > Conectar aparelho e escaneie o QR.\n'
    npm start
    ;;
  2)
    printf '\nInforme seu número quando solicitado (DDI + DDD + número, somente dígitos).\n'
    printf 'Depois digite o código em WhatsApp > Aparelhos conectados > Conectar com número de telefone.\n\n'
    npm run pair
    ;;
  *)
    fail 'Opção inválida. Execute novamente e escolha 1 (QR) ou 2 (código numérico).'
    ;;
esac
