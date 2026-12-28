#!/usr/bin/env bash
# =============================================================================
# 2D AI Sandbox — установщик на чистую Linux-машину (или WSL2)
# =============================================================================
# Что делает (по этапам):
#   1. Префлайт: ОС, права, git, Node >= 22, Docker + compose, curl, python3,
#      порты, место на диске.
#   2. Код: git clone https://github.com/lobzik-88/2D-AI-Sandbox.git (или pull).
#   3. Docker-инфраструктура: backend + dashboard + llm-proxy, admin-ключ,
#      .env.local (URL Convex + VITE_CONVEX_URL: localhost или LAN-IP).
#   4. Зависимости и деплой: npm ci, npx convex dev --once.
#   5. Мир: npx convex run init (если мира ещё нет; существующий не трогаем).
#   6. LLM-провайдер: меню (локальный сервер / DeepSeek / custom), convex env,
#      проверка chat + embeddings.
#   7. Фронтенд: vite dev-сервер в фоне, проверка UI, ссылки localhost/LAN.
#   8. Smoke-check и итоговая сводка.
#
# Запуск:  bash setup.sh [--dir <куда ставить>] [--llm local|deepseek|deepseek-cloud-emb|custom]
#                        [--dry-run] [--yes] [--repo <url>] [--branch <ветка>] [--lang ru|en]
# Язык интерфейса: по умолчанию русский; --lang en включает английский. / UI language: --lang en.
# Повторный запуск безопасен (идемпотентно): уже сделанное пропускается.
# =============================================================================
set -euo pipefail
IFS=$'\n\t'

# Interface language: ru by default, --lang en switches the installer to English.
UI_LANG="ru"
L() { # L '<ru>' '<en>' — pick the message for the interface language
  if [ "$UI_LANG" = "en" ]; then printf '%s' "$2"; else printf '%s' "$1"; fi
}

REPO_URL="${REPO_URL:-https://github.com/lobzik-88/2D-AI-Sandbox.git}"
BRANCH="main"
INSTALL_DIR=""
DRY_RUN=0
ASSUME_YES=0
LLM_CHOICE=""
LOG_FILE="${LOG_FILE:-}"
FRONTEND_URL_PATH="/ai-town/"

# ── Вывод и лог ──────────────────────────────────────────────────────────────
C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RED=$'\033[31m'; C_CYAN=$'\033[36m'
if [ ! -t 1 ]; then C_RESET=""; C_BOLD=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_CYAN=""; fi

log() { printf '%s\n' "$*"; if [ -n "$LOG_FILE" ]; then printf '%s %s\n' "$(date '+%F %T')" "$*" >>"$LOG_FILE" 2>/dev/null || true; fi; }
info() { log "${C_CYAN}[INFO]${C_RESET} $*"; }
ok() { log "${C_GREEN}[ OK ]${C_RESET} $*"; }
warn() { log "${C_YELLOW}[WARN]${C_RESET} $*"; }
step() { log ""; log "${C_BOLD}=== $* ===${C_RESET}"; }
die() { log "${C_RED}[FAIL]${C_RESET} $*"; exit 1; }

usage() {
  if [ "$UI_LANG" = "en" ]; then
    cat <<'EOF'
2D AI Sandbox — installer (setup.sh)

Usage:
  bash setup.sh [options]

Options:
  --dir <path>       Install directory (default ~/2D-AI-Sandbox)
  --repo <url>       Repository URL (default https://github.com/lobzik-88/2D-AI-Sandbox.git)
  --branch <name>    Branch (default main)
  --llm <variant>    Do not ask the LLM menu: local | deepseek | deepseek-cloud-emb | custom
  --lang <ru|en>     Installer language: ru (default) or en (English)
  --dry-run          Show the plan and commands, change nothing
  --yes, -y          Ask no questions, take the defaults
  --help, -h         This help

Examples:
  bash setup.sh                                   # interactive, into ~/2D-AI-Sandbox
  bash setup.sh --dir /opt/2d-ai-sandbox --llm local
  bash setup.sh --dry-run -y                      # see what would be done
  bash setup.sh --lang en                         # English interface
EOF
    return 0
  fi
  cat <<'EOF'
2D AI Sandbox — установщик (setup.sh)

Использование:
  bash setup.sh [опции]

Опции:
  --dir <путь>       Каталог установки (по умолчанию ~/2D-AI-Sandbox)
  --repo <url>       URL репозитория (по умолчанию https://github.com/lobzik-88/2D-AI-Sandbox.git)
  --branch <ветка>   Ветка (по умолчанию main)
  --llm <вариант>    Не спрашивать меню LLM: local | deepseek | deepseek-cloud-emb | custom
  --lang <ru|en>     Язык установщика: ru (по умолчанию) или en (английский)
  --dry-run          Показать план и команды, ничего не менять
  --yes, -y          Не задавать вопросов, брать значения по умолчанию
  --help, -h         Эта справка

Примеры:
  bash setup.sh                                   # интерактивно, в ~/2D-AI-Sandbox
  bash setup.sh --dir /opt/2d-ai-sandbox --llm local
  bash setup.sh --dry-run -y                      # посмотреть, что будет сделано
  bash setup.sh --lang en                         # английский интерфейс
EOF
}
# ── Разбор аргументов ────────────────────────────────────────────────────────
while [ $# -gt 0 ]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --lang) shift || die "$(L 'нужен язык после --lang (ru|en)' 'a language is required after --lang (ru|en)')"; UI_LANG="$1" ;;
    --lang=*) UI_LANG="${1#*=}" ;;
    --dir) shift || die "$(L 'нужен путь после --dir' 'a path is required after --dir')"; INSTALL_DIR="$1" ;;
    --repo) shift || die "$(L 'нужен URL после --repo' 'a URL is required after --repo')"; REPO_URL="$1" ;;
    --branch) shift || die "$(L 'нужна ветка после --branch' 'a branch is required after --branch')"; BRANCH="$1" ;;
    --llm) shift || die "$(L 'нужен вариант после --llm' 'an option is required after --llm')"; LLM_CHOICE="$1" ;;
    *) die "$(L "Неизвестный аргумент: $1 (см. --help)" "Unknown argument: $1 (see --help)")" ;;
  esac
  shift
done
case "$UI_LANG" in
  ru|en) ;;
  *) die "Unknown language / неизвестный язык: $UI_LANG (ru|en)" ;;
esac

if [ -z "$INSTALL_DIR" ]; then
  INSTALL_DIR="${HOME}/2D-AI-Sandbox"
fi
# Абсолютный путь (без требования, чтобы каталог существовал)
case "$INSTALL_DIR" in
  /*) ;;
  *) INSTALL_DIR="$(pwd)/$INSTALL_DIR" ;;
esac

if [ -z "$LOG_FILE" ]; then
  LOG_FILE="${HOME}/2d-ai-sandbox-setup-$(date +%Y%m%d-%H%M%S).log"
fi
: >"$LOG_FILE" 2>/dev/null || die "$(L "Не могу писать лог: $LOG_FILE" "Cannot write the log: $LOG_FILE")"

# ── Хелперы выполнения ───────────────────────────────────────────────────────
PREFIX=""
if [ "$DRY_RUN" = 1 ]; then PREFIX="[dry-run] "; fi

# run <cmd> [args...] — выполнить (или показать в dry-run) команду
run() {
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ $*"
    return 0
  fi
  log "+ $*"
  "$@"
}

# run_sh <shell-строка> — то же для пайпов/редиректов
run_sh() {
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ $*"
    return 0
  fi
  log "+ $*"
  bash -lc "$*"
}

# sh_out <shell-строка> — выполнить и вернуть stdout (в dry-run — пусто)
sh_out() {
  if [ "$DRY_RUN" = 1 ]; then echo ""; return 0; fi
  bash -lc "$1"
}

# ask <вопрос> <значение-по-умолчанию> → REPLY
ask() {
  local prompt="$1" def="${2:-}"
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    REPLY="$def"
    log "${prompt} → ${REPLY}${PREFIX:+$(L ' (авто)' ' (auto)')}"
    return 0
  fi
  local ans=""
  if [ -n "$def" ]; then
    read -r -p "${prompt} [${def}]: " ans || true
    ans="${ans:-$def}"
  else
    read -r -p "${prompt}: " ans || true
  fi
  REPLY="$ans"
}

# ask_secret <вопрос> <переменная> — секретный ввод (не эхо), пусто = оставить пустым
ask_secret() {
  local prompt="$1" __var="$2" ans=""
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    ans=""
    log "${prompt} → $(L '<авто: пусто>' '<auto: empty>')"
  else
    read -r -s -p "${prompt}: " ans || true
    printf '\n'
  fi
  printf -v "$__var" '%s' "$ans"
}

# confirm <вопрос> — 0 если да (в --yes всегда да)
confirm() { # confirm <вопрос> [y|n] — 0 если да; --yes/не-TTY берут указанный дефолт (по умолчанию y)
  local prompt="$1" def="${2:-y}"
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    [ "$def" = "y" ] && return 0 || return 1
  fi
  local ans=""
  if [ "$def" = "n" ]; then
    read -r -p "${prompt} [y/N]: " ans || true
  else
    read -r -p "${prompt} [Y/n]: " ans || true
  fi
  ans="${ans:-$def}"
  case "$ans" in y|Y|yes|YES|да|Да) return 0 ;; *) return 1 ;; esac
}

# =============================================================================
# ЭТАП 1. Каркас и префлайт
# =============================================================================
PORT_CONVEX="${PORT:-3210}"
PORT_SITE_PROXY="${SITE_PROXY_PORT:-3211}"
PORT_DASHBOARD="${DASHBOARD_PORT:-6791}"
PORT_FRONTEND="${FRONTEND_PORT:-5173}"
PORT_LLM_PROXY=8099
MIN_NODE_MAJOR=22
MIN_DISK_KB=$((5 * 1024 * 1024)) # 5 ГБ

MISSING=()
require_cmd() { command -v "$1" >/dev/null 2>&1 || MISSING+=("$1"); }

port_listening() { # port_listening <порт> → 0 если кто-то слушает 127.0.0.1:порт
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$1" <<'PY' >/dev/null 2>&1
import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.settimeout(0.5)
try:
    s.connect(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
  else
    return 1
  fi
}

docker_publishes_port() { # 0 если порт (или диапазон портов) опубликован docker-контейнером
  if ! command -v python3 >/dev/null 2>&1; then return 1; fi
  # Внимание: скрипт передаём через -c (stdin занят выводом docker ps).
  docker ps --format '{{.Ports}}' 2>/dev/null | python3 -c '
import re, sys
want = int(sys.argv[1])
text = sys.stdin.read()
# примеры: 0.0.0.0:6791->6791/tcp, 0.0.0.0:3210-3211->3210-3211/tcp
for m in re.finditer(r"(\d+)(?:-(\d+))?->", text):
    lo = int(m.group(1)); hi = int(m.group(2) or lo)
    if lo <= want <= hi:
        sys.exit(0)
sys.exit(1)
' "$1" >/dev/null 2>&1
}

step "$(L 'Этап 1/9. Проверка окружения (префлайт)' 'Stage 1/9. Environment check (preflight)')"
log "$(L 'Лог установки' 'Install log'): ${LOG_FILE}"

OS_NAME="$(uname -s 2>/dev/null || echo unknown)"
[ "$OS_NAME" = "Linux" ] || die "$(L "Нужна Linux-машина (или WSL2); обнаружено: ${OS_NAME}" "A Linux machine (or WSL2) is required; detected: ${OS_NAME}")"
if grep -qi microsoft /proc/version 2>/dev/null; then
  info "$(L 'Обнаружен WSL2 — ок (Docker Desktop должен быть запущен, дисковые пути в /mnt/... поддерживаются, но медленнее).' 'WSL2 detected — fine (Docker Desktop must be running, disk paths under /mnt/... are supported but slower).')"
fi

if [ "$(id -u)" = "0" ]; then
  die "$(L 'Не запускайте установщик от root — Docker-группы и ~/.env.local будут root-овыми. Запустите обычным пользователем (sudo не нужен).' 'Do not run the installer as root — Docker groups and ~/.env.local would be owned by root. Run as a regular user (no sudo needed).')"
fi

for c in git node npm npx docker curl python3; do require_cmd "$c"; done
if [ "${#MISSING[@]}" -gt 0 ]; then
  die "$(L "Не хватает команд: ${MISSING[*]}. Установите их и повторите (Node >= ${MIN_NODE_MAJOR}, Docker Engine + compose, git, curl, python3)." "Missing commands: ${MISSING[*]}. Install them and retry (Node >= ${MIN_NODE_MAJOR}, Docker Engine + compose, git, curl, python3).")"
fi

if ! docker info >/dev/null 2>&1; then
  die "$(L 'Docker daemon недоступен. Запустите Docker (systemctl start docker / откройте Docker Desktop в WSL) и повторите.' 'The Docker daemon is unavailable. Start Docker (systemctl start docker / open Docker Desktop in WSL) and retry.')"
fi
if ! docker compose version >/dev/null 2>&1; then
  die "$(L "Не найден плагин 'docker compose' (v2). Установите docker-compose-plugin." "The 'docker compose' plugin (v2) was not found. Install docker-compose-plugin.")"
fi

NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
[ "$NODE_MAJOR" -ge "$MIN_NODE_MAJOR" ] 2>/dev/null || die "$(L "Нужен Node >= ${MIN_NODE_MAJOR} (сейчас: $(node -v)). Convex 1.51 требует >= 22." "Node >= ${MIN_NODE_MAJOR} is required (now: $(node -v)). Convex 1.51 needs >= 22.")"
ok "$(L 'Наличествуют' 'Present'): git, node $(node -v), npm $(npm -v), docker $(docker --version | awk '{print $3}' | tr -d ','), python3 $(python3 --version | awk '{print $2}')"

if ! git ls-remote --exit-code -h "$REPO_URL" >/dev/null 2>&1; then
  warn "$(L "Репозиторий ${REPO_URL} недоступен по сети (git ls-remote). Если это прокси/оффлайн — клонирование может не сработать." "Repository ${REPO_URL} is unreachable over the network (git ls-remote). If this is a proxy/offline setup, cloning may fail.")"
else
  ok "$(L 'Репозиторий доступен' 'Repository is reachable'): ${REPO_URL}"
fi

# Место на диске
AVAIL_KB="$(df -Pk "$HOME" | awk 'NR==2 {print $4}')"
if [ "${AVAIL_KB:-0}" -lt "$MIN_DISK_KB" ]; then
  die "$(L "Мало места на диске: $(df -Ph "$HOME" | awk 'NR==2 {print $4}') (нужно >= 5 ГБ)." "Not enough disk space: $(df -Ph "$HOME" | awk 'NR==2 {print $4}') (at least 5 GB needed).")"
fi
ok "$(L 'Место на диске' 'Disk space'): $(df -Ph "$HOME" | awk 'NR==2 {print $4}') $(L 'свободно' 'free')"

# Порты: занятые не-докером порты — ошибка; занятые нашими контейнерами — предупреждение (повторный запуск)
check_port() {
  local port="$1" what="$2"
  if port_listening "$port"; then
    if docker_publishes_port "$port"; then
      warn "$(L "Порт ${port} (${what}) уже занят docker-контейнером — считаю, что это наш прошлый запуск." "Port ${port} (${what}) is already taken by a Docker container — assuming it is our previous run.")"
    elif [ "$port" = "$PORT_LLM_PROXY" ] && docker ps --format '{{.Names}}' 2>/dev/null | grep -qi 'llm-proxy'; then
      warn "$(L "Порт ${port} (${what}) занят нашим nginx llm-proxy (host network) — ок." "Port ${port} (${what}) is taken by our nginx llm-proxy (host network) — fine.")"
    elif [ "$port" = "$PORT_FRONTEND" ] && curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:${port}${FRONTEND_URL_PATH}" 2>/dev/null; then
      warn "$(L "Порт ${port} (${what}) уже обслуживает фронтенд 2D AI Sandbox — ок, переиспользую." "Port ${port} (${what}) already serves the 2D AI Sandbox frontend — fine, reusing it.")"
    elif [ "$DRY_RUN" = 1 ]; then
      warn "$(L "Порт ${port} (${what}) занят (dry-run — не прерываю)." "Port ${port} (${what}) is busy (dry-run — not aborting).")"
    else
      die "$(L "Порт ${port} (${what}) занят другой программой. Освободите его или задайте PORT/SITE_PROXY_PORT/DASHBOARD_PORT/FRONTEND_PORT." "Port ${port} (${what}) is taken by another program. Free it or set PORT/SITE_PROXY_PORT/DASHBOARD_PORT/FRONTEND_PORT.")"
    fi
  fi
}
check_port "$PORT_CONVEX" "Convex backend"
check_port "$PORT_SITE_PROXY" "Convex site proxy"
check_port "$PORT_DASHBOARD" "Convex dashboard"
check_port "$PORT_FRONTEND" "Vite frontend"
check_port "$PORT_LLM_PROXY" "nginx llm-proxy"

if [ "$DRY_RUN" = 1 ]; then
  warn "$(L 'Режим --dry-run: команды только показываются, ничего не исполняется.' '--dry-run mode: commands are only shown, nothing is executed.')"
fi
ok "$(L 'Префлайт пройден. Каталог установки' 'Preflight passed. Install directory'): ${INSTALL_DIR}"

# =============================================================================
# ЭТАП 2. Получение кода
# =============================================================================
step "$(L 'Этап 2/9. Код' 'Stage 2/9. Code'): ${REPO_URL} ($(L 'ветка' 'branch') ${BRANCH}) → ${INSTALL_DIR}"

if [ -d "${INSTALL_DIR}/.git" ]; then
  DIRTY="$(git -C "$INSTALL_DIR" status --porcelain 2>/dev/null | grep -vE '^\?\? (frontend\.log|frontend\.pid)$' || true)"
  if [ -n "$DIRTY" ]; then
    die "$(L "В ${INSTALL_DIR} есть незакоммиченные изменения — не трогаю. Закоммитьте/уберите их или укажите другой --dir." "There are uncommitted changes in ${INSTALL_DIR} — leaving them alone. Commit or remove them, or pass another --dir.")"
  fi
  CUR_BRANCH="$(git -C "$INSTALL_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')"
  info "$(L "Репозиторий уже есть (ветка ${CUR_BRANCH}). Обновляю…" "The repository already exists (branch ${CUR_BRANCH}). Updating…")"
  run git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  run git -C "$INSTALL_DIR" checkout "$BRANCH"
  run git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
  ok "$(L 'Код обновлён до' 'Code updated to'): $(sh_out "git -C '$INSTALL_DIR' rev-parse --short HEAD || echo '?'")"
elif [ -e "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null || true)" ]; then
  die "$(L "Каталог ${INSTALL_DIR} существует и не пуст, но это не git-репозиторий. Укажите другой --dir или очистите каталог." "Directory ${INSTALL_DIR} exists and is not empty, but it is not a git repository. Pass another --dir or clean the directory.")"
else
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ git clone --branch ${BRANCH} ${REPO_URL} ${INSTALL_DIR}"
  else
    mkdir -p "$(dirname "$INSTALL_DIR")"
    run git clone --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
  fi
  ok "$(L 'Код склонирован.' 'Code cloned.')"
fi

# Дальше все команды — из каталога установки
cd_dir() { cd "$INSTALL_DIR"; log "(cwd: $INSTALL_DIR)"; }
if [ "$DRY_RUN" != 1 ]; then cd_dir; fi

# =============================================================================
# ЭТАП 3. Docker-инфраструктура и admin-ключ
# =============================================================================
step "$(L 'Этап 3/9. Docker: backend + dashboard + llm-proxy, admin-ключ, .env.local' 'Stage 3/9. Docker: backend + dashboard + llm-proxy, admin key, .env.local')"

if [ "$DRY_RUN" = 1 ]; then
  log "${PREFIX}+ (cd ${INSTALL_DIR} && docker compose up -d backend dashboard llm-proxy)"
else
  cd_dir
  run docker compose up -d backend dashboard llm-proxy
fi

# Ждём health backend
wait_http() { # wait_http <url> <секунды> <описание>
  local url="$1" secs="$2" what="$3" i=0
  if [ "$DRY_RUN" = 1 ]; then log "${PREFIX}~ $(L 'ждём' 'waiting for') ${url} (${what})"; return 0; fi
  while [ "$i" -lt "$secs" ]; do
    if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then return 0; fi
    sleep 1; i=$((i + 1))
  done
  return 1
}

wait_http "http://127.0.0.1:${PORT_CONVEX}/version" 60 "Convex backend" || die "$(L 'Convex backend не поднялся за 60 с: docker compose logs backend' 'Convex backend did not come up within 60 s: docker compose logs backend')"
ok "$(L 'Convex backend отвечает' 'Convex backend responds'): http://127.0.0.1:${PORT_CONVEX}/version"

ENV_FILE="${INSTALL_DIR}/.env.local"
EXISTING_ADMIN_KEY=""
if [ -f "$ENV_FILE" ]; then
  EXISTING_ADMIN_KEY="$(grep -E '^CONVEX_SELF_HOSTED_ADMIN_KEY=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"' || true)"
fi

if [ -n "$EXISTING_ADMIN_KEY" ]; then
  ADMIN_KEY="$EXISTING_ADMIN_KEY"
  info "$(L '.env.local уже есть — admin-ключ переиспользую.' '.env.local already exists — reusing the admin key.')"
else
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ ADMIN_KEY=\$(docker compose exec -T backend ./generate_admin_key.sh | tail -1)"
    ADMIN_KEY="<dry-run-admin-key>"
  else
    cd_dir
    ADMIN_KEY="$(docker compose exec -T backend ./generate_admin_key.sh | tr -d '\r' | awk 'NF{last=$0} END{print last}')"
    [ -n "$ADMIN_KEY" ] || die "$(L 'Не удалось получить admin-ключ от backend (docker compose exec backend ./generate_admin_key.sh).' 'Failed to get the admin key from the backend (docker compose exec backend ./generate_admin_key.sh).')"
  fi
  ok "$(L "Admin-ключ получен (длина ${#ADMIN_KEY} символов)." "Admin key obtained (length ${#ADMIN_KEY} chars).")"
fi

# VITE_CONVEX_URL: localhost или LAN-IP
LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
VITE_URL_MODE=""
if [ -n "$LAN_IP" ] && [[ ! "$LAN_IP" =~ ^127\. ]]; then
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    VITE_URL_MODE="lan"
  else
    ask "$(L "Откуда будем играть? [1] только этот компьютер (localhost:${PORT_CONVEX}) / [2] и другие устройства в сети (${LAN_IP}:${PORT_CONVEX})" "Where will you play from? [1] this computer only (localhost:${PORT_CONVEX}) / [2] other devices on the network too (${LAN_IP}:${PORT_CONVEX})")" "2"
    case "$REPLY" in 1|localhost|local) VITE_URL_MODE="local" ;; *) VITE_URL_MODE="lan" ;; esac
  fi
else
  VITE_URL_MODE="local"
fi
if [ "$VITE_URL_MODE" = "lan" ]; then VITE_CONVEX_URL="http://${LAN_IP}:${PORT_CONVEX}"; else VITE_CONVEX_URL="http://localhost:${PORT_CONVEX}"; fi

if [ -f "$ENV_FILE" ] && [ -n "$EXISTING_ADMIN_KEY" ] && grep -q '^VITE_CONVEX_URL=' "$ENV_FILE"; then
  info "$(L '.env.local уже настроен — не перезаписываю (при необходимости поправьте VITE_CONVEX_URL вручную).' '.env.local is already configured — not overwriting (edit VITE_CONVEX_URL manually if needed).')"
else
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}~ $(L 'запись' 'writing'): ${ENV_FILE}: CONVEX_SELF_HOSTED_URL, CONVEX_SELF_HOSTED_ADMIN_KEY=$(L '<скрыт>' '<hidden>'), VITE_CONVEX_URL=${VITE_CONVEX_URL}"
  else
    umask 077
    cat >"$ENV_FILE" <<EOF
CONVEX_SELF_HOSTED_URL=http://127.0.0.1:${PORT_CONVEX}
CONVEX_SELF_HOSTED_ADMIN_KEY="${ADMIN_KEY}"
VITE_CONVEX_URL=${VITE_CONVEX_URL}
EOF
    umask 022
    chmod 600 "$ENV_FILE"
  fi
  ok "$(L '.env.local записан (права 600).' '.env.local written (mode 600).')"
fi

# =============================================================================
# ЭТАП 4. Зависимости и деплой функций
# =============================================================================
step "$(L 'Этап 4/9. Зависимости (npm ci) и деплой функций (npx convex dev --once)' 'Stage 4/9. Dependencies (npm ci) and function deploy (npx convex dev --once)')"

if [ "$DRY_RUN" = 1 ]; then
  log "${PREFIX}+ (cd ${INSTALL_DIR} && npm ci)"
  log "${PREFIX}+ (cd ${INSTALL_DIR} && npx convex dev --once)"
else
  cd_dir
  info "$(L 'npm ci (может занять пару минут)…' 'npm ci (may take a couple of minutes)…')"
  run npm ci --no-audit --no-fund
  info "$(L 'Деплой Convex-функций…' 'Deploying Convex functions…')"
  run_sh "npx convex dev --once"
fi
ok "$(L 'Функции задеплоены.' 'Functions deployed.')"

# =============================================================================
# ЭТАП 5. Инициализация мира
# =============================================================================
step "$(L 'Этап 5/9. Мир: создать, если его ещё нет' 'Stage 5/9. World: create it if it does not exist yet')"

WORLD_COUNT=0
if [ "$DRY_RUN" = 1 ]; then
  log "${PREFIX}~ $(L 'проверка: есть ли мир' 'checking whether a world exists') (npx convex data worlds --format json)"
else
  cd_dir
  WORLDS_JSON="$(npx convex data worlds --format json 2>/dev/null || echo '[]')"
  WORLD_COUNT="$(python3 -c 'import json,sys; print(len(json.loads(sys.stdin.read() or "[]")))' <<<"$WORLDS_JSON" 2>/dev/null || echo 0)"
fi

count_worlds() {
  local json
  json="$(npx convex data worlds --format json 2>/dev/null || echo '[]')"
  python3 -c 'import json,sys; print(len(json.loads(sys.stdin.read() or "[]")))' <<<"$json" 2>/dev/null || echo 0
}

if [ "$WORLD_COUNT" = "0" ] || [ "$DRY_RUN" = 1 ]; then
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ (cd ${INSTALL_DIR} && npx convex run init)"
    ok "$(L 'Мир создан.' 'World created.')"
  else
    cd_dir
    info "$(L 'Мира нет — создаю (npx convex run init)…' 'No world — creating one (npx convex run init)…')"
    run_sh "npx convex run init"
    # Пересчитываем мир после init: раньше WORLD_COUNT оставался 0,
    # и этап 8 (smoke) ложно писал «Мир не найден» (поймано на чистой ВМ 25.12.2026).
    WORLD_COUNT="$(count_worlds)"
    if [ "${WORLD_COUNT:-0}" = "0" ]; then
      warn "$(L 'Мир не появился после init — проверьте вывод выше.' 'The world did not appear after init — check the output above.')"
    else
      ok "$(L "Мир создан (worlds: ${WORLD_COUNT})." "World created (worlds: ${WORLD_COUNT}).")"
    fi
  fi
else
  info "$(L "Мир уже существует (${WORLD_COUNT} шт.) — не трогаю." "A world already exists (${WORLD_COUNT}) — leaving it alone.")"
  if confirm "$(L 'Начать чистый мир? Это сотрёт текущий (admin:resetWorld + init)' 'Start a clean world? This will wipe the current one (admin:resetWorld + init)')" n; then
    if [ "$DRY_RUN" = 1 ]; then
      log "${PREFIX}+ (cd ${INSTALL_DIR} && npx convex run admin:resetWorld && sleep 3 && npx convex run init)"
    else
      cd_dir
      run_sh "npx convex run admin:resetWorld"
      sleep 3
      run_sh "npx convex run init"
      WORLD_COUNT="$(count_worlds)"
    fi
    ok "$(L 'Чистый мир создан.' 'Clean world created.')"
  else
    ok "$(L 'Оставляю существующий мир.' 'Keeping the existing world.')"
  fi
fi

# =============================================================================
# ЭТАП 6. LLM-провайдер
# =============================================================================
step "$(L 'Этап 6/9. LLM-провайдер (чат + embeddings) → convex env' 'Stage 6/9. LLM provider (chat + embeddings) → convex env')"

LLM_OK=0  # 1 — настроено и проверено; 0 — не проверялось/пропущено

# --- Проверки доступности ---------------------------------------------------
norm_base() { # убрать хвостовые / и /v1; host.docker.internal → 127.0.0.1 (проверка идёт с хоста, а не из контейнера)
  local u="$1"
  u="${u/http:\/\/host.docker.internal:/http://127.0.0.1:}"
  u="${u/https:\/\/host.docker.internal:/https://127.0.0.1:}"
  u="${u%/}"; u="${u%/v1}"; u="${u%/}"
  printf '%s' "$u"
}

http_status() { # http_status <url> [curl args...] → код ответа (или 000)
  local url="$1" code; shift
  code="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$@" "$url" 2>/dev/null)" || code="000"
  printf '%s' "${code:-000}"
}

check_chat_llm() { # check_chat_llm <base> <key> <model> → 0/1
  local base key model url body tmp code
  base="$(norm_base "$1")"; key="$2"; model="$3"
  url="${base}/v1/chat/completions"
  body="$(python3 -c 'import json,sys; print(json.dumps({"model": sys.argv[1], "messages":[{"role":"user","content":"ping"}], "max_tokens":5, "temperature":0}))' "$model")"
  tmp="$(mktemp)"
  local auth=()
  [ -n "$key" ] && auth=(-H "Authorization: Bearer ${key}")
  code="$(curl -sS --max-time 60 -o "$tmp" -w '%{http_code}' -H 'Content-Type: application/json' "${auth[@]}" -d "$body" "$url" 2>/dev/null || true)"
  code="${code:-000}"
  if [ "$code" = "200" ] && python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d.get("choices") else 1)' "$tmp" 2>/dev/null; then
    rm -f "$tmp"; return 0
  fi
  warn "$(L "Проверка chat не прошла: HTTP ${code} от ${url}" "Chat check failed: HTTP ${code} from ${url}")"
  if [ -s "$tmp" ]; then
    REPLY_LABEL="$(L 'ответ сервера' 'server reply')" python3 - "$tmp" <<'PY' 2>/dev/null || true
import json, os, sys
try:
    d = json.load(open(sys.argv[1]))
    e = d.get("error") or d.get("message") or d
    print("  " + os.environ.get("REPLY_LABEL", "ответ сервера") + ":", str(e)[:300])
except Exception:
    print("  " + os.environ.get("REPLY_LABEL", "ответ сервера") + ":", open(sys.argv[1]).read()[:300])
PY
  fi
  rm -f "$tmp"
  return 1
}

check_embeddings_llm() { # check_embeddings_llm <base> <key> <model> → 0/1
  local base key model url body tmp code
  base="$(norm_base "$1")"; key="$2"; model="$3"
  url="${base}/v1/embeddings"
  body="$(python3 -c 'import json,sys; print(json.dumps({"model": sys.argv[1], "input": "ping"}))' "$model")"
  tmp="$(mktemp)"
  local auth=()
  [ -n "$key" ] && auth=(-H "Authorization: Bearer ${key}")
  code="$(curl -sS --max-time 30 -o "$tmp" -w '%{http_code}' -H 'Content-Type: application/json' "${auth[@]}" -d "$body" "$url" 2>/dev/null || true)"
  code="${code:-000}"
  if [ "$code" = "200" ] && UI_LANG="$UI_LANG" python3 -c '
import json, os, sys
d = json.load(open(sys.argv[1]))
emb = (d.get("data") or [{}])[0].get("embedding")
if not isinstance(emb, list) or not emb:
    sys.exit(1)
dim = len(emb)
if dim != 1024:
    if os.environ.get("UI_LANG") == "en":
        print(f"  WARNING: embedding dimension {dim}, but the game expects 1024 (EMBEDDING_DIMENSION)")
    else:
        print(f"  ВНИМАНИЕ: размерность эмбеддинга {dim}, а игра ждёт 1024 (EMBEDDING_DIMENSION)")
sys.exit(0)
' "$tmp" 2>/dev/null; then
    rm -f "$tmp"; return 0
  fi
  warn "$(L "Проверка embeddings не прошла: HTTP ${code} от ${url}" "Embeddings check failed: HTTP ${code} from ${url}")"
  [ -s "$tmp" ] && REPLY_LABEL="$(L 'ответ сервера' 'server reply')" UI_LANG="$UI_LANG" python3 -c 'import json,os,sys;
try:
  d=json.load(open(sys.argv[1])); print("  " + os.environ.get("REPLY_LABEL", "ответ сервера") + ":", str(d.get("error") or d)[:300])
except Exception: print("  " + os.environ.get("REPLY_LABEL", "ответ сервера") + ":", open(sys.argv[1]).read()[:300])' "$tmp" 2>/dev/null || true
  rm -f "$tmp"
  return 1
}

# set_env_var <NAME> <VALUE> [секрет]
set_env_var() {
  local name="$1" val="$2" secret="${3:-0}"
  if [ -z "$val" ]; then
    warn "$(L "${name} пуст — пропускаю." "${name} is empty — skipping.")"
    return 0
  fi
  local shown="$val"
  if [ "$secret" = 1 ]; then shown="$(L "<скрыто, ${#val} симв.>" "<hidden, ${#val} chars>")"; fi
  if [ "$DRY_RUN" = 1 ]; then
    log "${PREFIX}+ (cd ${INSTALL_DIR} && npx convex env set ${name} ${shown})"
    return 0
  fi
  ( cd "$INSTALL_DIR" && npx convex env set "$name" "$val" >/dev/null )
  ok "LLM env: ${name}=${shown}"
}

# --- Меню ------------------------------------------------------------------
LLM_LABEL=""
if [ -z "$LLM_CHOICE" ]; then
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    LLM_CHOICE="skip"
    warn "$(L '--yes без --llm: настройку LLM пропускаю (задайте --llm local|deepseek|deepseek-cloud-emb|custom или запустите интерактивно).' '--yes without --llm: skipping LLM setup (pass --llm local|deepseek|deepseek-cloud-emb|custom or run interactively).')"
  else
    if [ "$UI_LANG" = "en" ]; then
      cat <<'EOF'
Which LLM provider should be used? (chat and embeddings are configured separately, see docs/LLM-PROVIDERS.md)
  1) Local server (llama.cpp / Ollama) through the nginx proxy :8099 — LLM_API_URL=http://host.docker.internal:8099
  2) DeepSeek (chat) + local embeddings through :8099 (bge-m3)
  3) DeepSeek (chat) + a separate OpenAI-compatible embeddings server (own URL/key)
  4) custom — set URL/models/keys for chat and embeddings manually
  5) Skip (I will configure it later: npx convex env set ...)
EOF
    else
      cat <<'EOF'
Какой LLM-провайдер использовать? (chat и embeddings настраиваются отдельно, см. docs/LLM-PROVIDERS.md)
  1) Локальный сервер (llama.cpp / Ollama) через nginx-прокси :8099 — LLM_API_URL=http://host.docker.internal:8099
  2) DeepSeek (chat) + локальные embeddings через :8099 (bge-m3)
  3) DeepSeek (chat) + отдельный OpenAI-совместимый сервер embeddings (свой URL/ключ)
  4) custom — вручную задать URL/модели/ключи для chat и embeddings
  5) Пропустить (настрою сам позже: npx convex env set ...)
EOF
    fi
    ask "$(L 'Выберите вариант' 'Choose an option')" "1"
    case "$REPLY" in
      1) LLM_CHOICE="local" ;;
      2) LLM_CHOICE="deepseek" ;;
      3) LLM_CHOICE="deepseek-cloud-emb" ;;
      4) LLM_CHOICE="custom" ;;
      5|skip|п) LLM_CHOICE="skip" ;;
      *) die "$(L "Неизвестный выбор: $REPLY" "Unknown choice: $REPLY")" ;;
    esac
  fi
fi

LLM_ATTEMPT=1
while true; do
  case "$LLM_CHOICE" in
    skip)
      warn "$(L 'Настройка LLM пропущена. Позже: npx convex env set LLM_API_URL ... (см. docs/LLM-PROVIDERS.md).' 'LLM setup skipped. Later: npx convex env set LLM_API_URL ... (see docs/LLM-PROVIDERS.md).')"
      break
      ;;
    local)
      LLM_LABEL="$(L 'локальный сервер через llm-proxy :8099' 'local server through llm-proxy :8099')"
      ask "$(L 'URL локального OpenAI-совместимого сервера (nginx-прокси)' 'URL of the local OpenAI-compatible server (nginx proxy)')" "http://host.docker.internal:8099"
      local_url="$REPLY"
      ask "$(L 'Модель чата (LLM_MODEL)' 'Chat model (LLM_MODEL)')" "gemma-4-26b-a4b"
      local_model="$REPLY"
      ask "$(L 'Модель embeddings (LLM_EMBEDDING_MODEL)' 'Embeddings model (LLM_EMBEDDING_MODEL)')" "bge-m3"
      local_emb_model="$REPLY"
      ask "$(L 'Отключить reasoning/thinking у локальной модели? 1=да (Gemma и др.), 0=нет' 'Disable reasoning/thinking on the local model? 1=yes (Gemma etc.), 0=no')" "1"
      local_no_think="$REPLY"
      PASS=1
      if [ "$DRY_RUN" != 1 ]; then
        check_chat_llm "$local_url" "" "$local_model" || PASS=0
        if [ "$PASS" = 1 ]; then check_embeddings_llm "$local_url" "" "$local_emb_model" || PASS=0; fi
      fi
      if [ "$PASS" = 1 ]; then
        set_env_var LLM_API_URL "$local_url"
        set_env_var LLM_MODEL "$local_model"
        set_env_var LLM_EMBEDDING_MODEL "$local_emb_model"
        if [ "$local_no_think" = "1" ]; then set_env_var LLM_DISABLE_THINKING "1"; fi
        LLM_OK=1
        break
      fi
      ;;
    deepseek|deepseek-cloud-emb)
      if [ "$LLM_CHOICE" = "deepseek" ]; then LLM_LABEL="$(L 'DeepSeek chat + локальные embeddings (:8099)' 'DeepSeek chat + local embeddings (:8099)')"; else LLM_LABEL="$(L 'DeepSeek chat + свои embeddings' 'DeepSeek chat + your own embeddings')"; fi
      ask "$(L 'Модель DeepSeek для чата' 'DeepSeek model for chat')" "deepseek-chat"
      ds_model="$REPLY"
      ask_secret "$(L 'API-ключ DeepSeek (ввод скрыт; можно пусто — тогда возьмётся DEEPSEEK_API_KEY из окружения/уже заданный)' 'DeepSeek API key (input hidden; may be empty — then DEEPSEEK_API_KEY from the environment/an already set key is used)')" DS_KEY
      # embeddings
      if [ "$LLM_CHOICE" = "deepseek" ]; then
        emb_url="http://host.docker.internal:8099"
        ask "$(L 'Модель embeddings' 'Embeddings model')" "bge-m3"
        emb_model="$REPLY"
        emb_key=""
        emb_local_url="$emb_url"
      else
        ask "$(L 'URL OpenAI-совместимого сервера embeddings (база без /v1)' 'URL of the OpenAI-compatible embeddings server (base without /v1)')" "http://host.docker.internal:8099"
        emb_url="$REPLY"
        ask "$(L 'Модель embeddings' 'Embeddings model')" "bge-m3"
        emb_model="$REPLY"
        ask_secret "$(L 'API-ключ сервера embeddings (скрыт; пусто = без ключа)' 'API key of the embeddings server (hidden; empty = no key)')" emb_key
        emb_local_url="$emb_url"
      fi
      PASS=1
      if [ "$DRY_RUN" != 1 ]; then
        check_chat_llm "https://api.deepseek.com" "$DS_KEY" "$ds_model" || PASS=0
        if [ "$PASS" = 1 ]; then check_embeddings_llm "$emb_local_url" "$emb_key" "$emb_model" || PASS=0; fi
      fi
      if [ "$PASS" = 1 ]; then
        if [ "$LLM_CHOICE" = "deepseek" ]; then
          set_env_var LLM_API_URL "$emb_url"
        fi
        set_env_var LLM_EMBEDDING_MODEL "$emb_model"
        set_env_var LLM_CHAT_PROVIDER "deepseek"
        set_env_var LLM_CHAT_MODEL "$ds_model"
        [ -n "$DS_KEY" ] && set_env_var LLM_CHAT_API_KEY "$DS_KEY" 1
        if [ "$LLM_CHOICE" = "deepseek-cloud-emb" ]; then
          set_env_var LLM_EMBEDDING_PROVIDER "openai-compatible"
          set_env_var LLM_EMBEDDING_URL "$emb_url"
          [ -n "$emb_key" ] && set_env_var LLM_EMBEDDING_API_KEY "$emb_key" 1
        fi
        LLM_OK=1
        break
      fi
      ;;
    custom)
      LLM_LABEL="$(L 'custom (chat + embeddings вручную)' 'custom (chat + embeddings manually)')"
      ask "$(L 'Chat URL (база без /v1, напр. http://127.0.0.1:8080 или https://api.example.com)' 'Chat URL (base without /v1, e.g. http://127.0.0.1:8080 or https://api.example.com)')" ""
      c_url="$REPLY"
      ask "$(L 'Chat модель' 'Chat model')" ""
      c_model="$REPLY"
      ask_secret "$(L 'Chat API-ключ (скрыт; пусто = без ключа)' 'Chat API key (hidden; empty = no key)')" c_key
      ask "$(L 'Embeddings URL (база без /v1; пусто = тот же Chat URL)' 'Embeddings URL (base without /v1; empty = the same Chat URL)')" "$c_url"
      e_url="$REPLY"
      ask "$(L 'Embeddings модель' 'Embeddings model')" "bge-m3"
      e_model="$REPLY"
      ask_secret "$(L 'Embeddings API-ключ (скрыт; пусто = без ключа / тот же)' 'Embeddings API key (hidden; empty = no key / the same)')" e_key
      ask "$(L 'Отправлять enable_thinking=false (локальные reasoning-модели)? 1=да, 0=нет' 'Send enable_thinking=false (local reasoning models)? 1=yes, 0=no')" "1"
      c_no_think="$REPLY"
      if [ -z "$c_url" ] || [ -z "$c_model" ] || [ -z "$e_url" ] || [ -z "$e_model" ]; then
        warn "$(L 'URL и модель обязательны для chat и embeddings.' 'URL and model are required for both chat and embeddings.')"
        PASS=0
      else
        PASS=1
        if [ "$DRY_RUN" != 1 ]; then
          check_chat_llm "$c_url" "$c_key" "$c_model" || PASS=0
          if [ "$PASS" = 1 ]; then check_embeddings_llm "$e_url" "${e_key:-$c_key}" "$e_model" || PASS=0; fi
        fi
      fi
      if [ "$PASS" = 1 ]; then
        set_env_var LLM_CHAT_PROVIDER "custom"
        set_env_var LLM_CHAT_URL "$c_url"
        set_env_var LLM_CHAT_MODEL "$c_model"
        [ -n "$c_key" ] && set_env_var LLM_CHAT_API_KEY "$c_key" 1
        set_env_var LLM_EMBEDDING_PROVIDER "custom"
        set_env_var LLM_EMBEDDING_URL "$e_url"
        set_env_var LLM_EMBEDDING_MODEL "$e_model"
        [ -n "$e_key" ] && set_env_var LLM_EMBEDDING_API_KEY "$e_key" 1
        if [ "$c_no_think" = "1" ]; then set_env_var LLM_DISABLE_THINKING "1"; fi
        LLM_OK=1
        break
      fi
      ;;
    *)
      die "$(L "Неизвестный --llm: ${LLM_CHOICE} (local|deepseek|deepseek-cloud-emb|custom|skip)" "Unknown --llm: ${LLM_CHOICE} (local|deepseek|deepseek-cloud-emb|custom|skip)")"
      ;;
  esac

  # Валидация не прошла
  if [ "$ASSUME_YES" = 1 ] || [ ! -t 0 ]; then
    warn "$(L 'LLM не ответил на проверку — продолжаю без валидации (можно настроить позже).' 'The LLM did not pass the check — continuing without validation (can be configured later).')"
    break
  fi
  ask "$(L 'Проверка не прошла. [r] повторить ввод / [s] оставить как есть и продолжить / [q] выйти' 'The check failed. [r] retry input / [s] keep as is and continue / [q] quit')" "r"
  case "$REPLY" in
    r|R|"") LLM_ATTEMPT=$((LLM_ATTEMPT + 1)) ;;
    s|S) warn "$(L 'Продолжаю без проверки LLM.' 'Continuing without LLM validation.')"; break ;;
    q|Q) die "$(L 'Установка прервана пользователем на этапе LLM.' 'Installation aborted by the user at the LLM stage.')" ;;
    *) LLM_ATTEMPT=$((LLM_ATTEMPT + 1)) ;;
  esac
done
if [ "$LLM_OK" = 1 ]; then ok "$(L 'LLM настроен и проверен' 'LLM configured and verified'): ${LLM_LABEL}"; fi

# =============================================================================
# ЭТАП 7. Запуск фронтенда
# =============================================================================
step "$(L 'Этап 7/9. Запуск фронтенда (Vite) и проверка UI' 'Stage 7/9. Starting the frontend (Vite) and checking the UI')"

FRONTEND_PID_FILE="${INSTALL_DIR}/frontend.pid"
UI_URL_LOCAL="http://localhost:${PORT_FRONTEND}${FRONTEND_URL_PATH}"
UI_URL_LAN=""
if [ -n "$LAN_IP" ] && [[ ! "$LAN_IP" =~ ^127\. ]]; then UI_URL_LAN="http://${LAN_IP}:${PORT_FRONTEND}${FRONTEND_URL_PATH}"; fi

if [ "$DRY_RUN" = 1 ]; then
  log "${PREFIX}+ (cd ${INSTALL_DIR} && nohup npm run dev:frontend -- --host 0.0.0.0 > frontend.log 2>&1 & echo \$! > frontend.pid)"
elif curl -fsS --max-time 2 -o /dev/null "$UI_URL_LOCAL" 2>/dev/null; then
  ok "$(L 'Фронтенд уже отвечает' 'The frontend already responds'): ${UI_URL_LOCAL}"
else
  cd_dir
  info "$(L "Запускаю Vite dev-сервер в фоне (лог: ${INSTALL_DIR}/frontend.log, pid: ${FRONTEND_PID_FILE})…" "Starting the Vite dev server in the background (log: ${INSTALL_DIR}/frontend.log, pid: ${FRONTEND_PID_FILE})…")"
  nohup npm run dev:frontend -- --host 0.0.0.0 >"${INSTALL_DIR}/frontend.log" 2>&1 &
  echo $! >"$FRONTEND_PID_FILE"
  if ! wait_http "$UI_URL_LOCAL" 45 "Vite frontend"; then
    die "$(L "Фронтенд не поднялся за 45 с. Смотрите ${INSTALL_DIR}/frontend.log" "The frontend did not come up within 45 s. See ${INSTALL_DIR}/frontend.log")"
  fi
  ok "$(L 'Фронтенд отвечает' 'The frontend responds'): ${UI_URL_LOCAL}"
fi

# =============================================================================
# ЭТАП 8. Smoke-check и итог
# =============================================================================
step "$(L 'Этап 8/9. Smoke-check' 'Stage 8/9. Smoke check')"

SMOKE_FAIL=0
smoke_http() { # smoke_http <название> <url>
  local name="$1" url="$2" code
  if [ "$DRY_RUN" = 1 ]; then log "${PREFIX}~ $(L 'проверка' 'checking') ${name}: ${url}"; return 0; fi
  code="$(http_status "$url")"
  if [ "$code" = "200" ] || [ "$code" = "204" ] || [ "$code" = "302" ]; then
    ok "${name}: HTTP ${code} (${url})"
  else
    warn "${name}: HTTP ${code} (${url})"
    SMOKE_FAIL=1
  fi
}
smoke_http "Convex backend" "http://127.0.0.1:${PORT_CONVEX}/version"
smoke_http "Convex dashboard" "http://127.0.0.1:${PORT_DASHBOARD}/"
smoke_http "$(L 'Фронтенд (игра)' 'Frontend (game)')" "$UI_URL_LOCAL"

if [ "$DRY_RUN" = 1 ]; then
  log "${PREFIX}~ $(L 'проверка: мир создан' 'checking: world created') (worlds >= 1)"
elif [ "${WORLD_COUNT:-0}" != "0" ]; then
  ok "$(L 'Мир в базе' 'World in the database'): ${WORLD_COUNT}"
else
  warn "$(L 'Мир не найден (npx convex run init не выполнен?)' 'World not found (npx convex run init not run?)')"
  SMOKE_FAIL=1
fi
if [ "$LLM_OK" = 1 ]; then
  ok "$(L "LLM: настроен и проверен (${LLM_LABEL})" "LLM: configured and verified (${LLM_LABEL})")"
else
  warn "$(L 'LLM: не проверен — установка пройдёт, но NPC не будут думать, пока LLM не настроен (docs/LLM-PROVIDERS.md).' 'LLM: not verified — the install will succeed, but NPCs will not think until the LLM is configured (docs/LLM-PROVIDERS.md).')"
fi

step "$(L 'Этап 9/9. Готово — итоговая сводка' 'Stage 9/9. Done — final summary')"
log ""
log "$(L "${C_BOLD}2D AI Sandbox установлен!${C_RESET} (${INSTALL_DIR})" "${C_BOLD}2D AI Sandbox is installed!${C_RESET} (${INSTALL_DIR})")"
log ""
log "  $(L 'Игра:' 'Game:')               ${UI_URL_LOCAL}"
if [ -n "$UI_URL_LAN" ]; then log "  $(L 'В локальной сети:' 'On the local network:')   ${UI_URL_LAN}"; fi
log "  Convex backend:     http://127.0.0.1:${PORT_CONVEX}  (dashboard: http://127.0.0.1:${PORT_DASHBOARD})"
log "  $(L 'Лог установки:' 'Install log:')      ${LOG_FILE}"
log ""
log "  $(L 'Вход в игру: откройте ссылку → «Войти» → «Создать персонаж» (имя, логин, PIN).' 'Joining the game: open the link → "Join" → "Create character" (name, login, PIN).')"
log "  $(L 'Остановить:' 'Stop:')   kill \$(cat ${INSTALL_DIR}/frontend.pid); cd ${INSTALL_DIR} && docker compose down"
log "  $(L 'Запустить снова:' 'Start again:') cd ${INSTALL_DIR} && docker compose up -d backend dashboard llm-proxy && npm run dev:frontend -- --host 0.0.0.0"
log "  $(L 'Обновить:' 'Update:')     cd ${INSTALL_DIR} && git pull && npm ci && npx convex dev --once"
log ""
if [ "$SMOKE_FAIL" = 1 ]; then
  warn "$(L "Часть smoke-check не прошла — смотрите предупреждения выше (в т.ч. ${INSTALL_DIR}/frontend.log и docker compose logs)." "Part of the smoke check failed — see the warnings above (including ${INSTALL_DIR}/frontend.log and docker compose logs).")"
  exit 2
fi
ok "$(L 'Все проверки пройдены.' 'All checks passed.')"
