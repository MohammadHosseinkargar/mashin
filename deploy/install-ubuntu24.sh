#!/usr/bin/env bash
# ============================================================================
#  Full install of "Garage - UAE car import" on Ubuntu 24.04
#
#  Put this script next to the project (deploy folder or project root) and run:
#
#      sudo bash deploy/install-ubuntu24.sh
#
#  What it does (every step can be re-run):
#    1. Installs Node.js 22, nginx, PostgreSQL, certbot
#    2. Creates the system user and the PostgreSQL role/database
#    2.1 Tunes PostgreSQL from RAM and instance count (deploy/postgres-tuning.sh)
#    3. Writes .env.local (admin password and AUTH_SECRET are generated randomly)
#    4. Runs npm ci and builds the project
#    5. Creates the systemd services (multiple instances behind nginx;
#       default: min(cores, 4)). Each instance is a separate Node process;
#       background jobs run on only one of them via the Postgres leader lock
#       (src/lib/leader.ts)
#    6. Configures nginx as a reverse proxy
#    7. Obtains the Let's Encrypt certificate and redirects to HTTPS
#
#  Options (you are asked interactively when omitted):
#      --domain example.com        site domain (empty = no SSL, HTTP only)
#      --email me@example.com      Let's Encrypt email
#      --port 3000                 internal port of the first instance
#      --instances 4               number of instances (0 = auto from CPU and RAM)
#      --no-pg-tune               skip PostgreSQL parameter tuning
#      --admin-user admin          admin panel username
#      --admin-pass '...'          admin panel password
#      --db-pass '...'             PostgreSQL role password
#      --no-ssl                    skip certbot
#      -y, --yes                   never prompt (defaults/random values)
# ============================================================================
set -Eeuo pipefail

# ---------------------------- Base variables --------------------------------
APP_USER="garage"
APP_PORT="${APP_PORT:-3000}"
DOMAIN=""
LE_EMAIL=""
ADMIN_USER="${ADMIN_USERNAME:-}"
ADMIN_PASS="${ADMIN_PASSWORD:-}"
DB_PASS="${DB_PASSWORD:-}"
DB_NAME="garage"
DB_USER="garage"
SKIP_SSL=0
ASSUME_YES=0
APP_INSTANCES="${APP_INSTANCES:-0}"   # 0 = automatic
PG_TUNE=1
UV_THREADPOOL_SIZE=16

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ]; then
  APP_DIR="$SCRIPT_DIR"
elif [ -f "$SCRIPT_DIR/../package.json" ]; then
  APP_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
else
  echo "Error: package.json not found. Put the script in the project root or in the deploy folder." >&2
  exit 1
fi

ENV_FILE="$APP_DIR/.env.local"
SERVICE_FILE="/etc/systemd/system/garage.service"
NGINX_SITE="/etc/nginx/sites-available/garage.conf"

C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
log()  { printf '%s==>%s %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s[warning]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[error]%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2; exit 1; }
step() { printf '\n%s──── %s %s────%s\n' "$C_DIM" "$*" "" "$C_OFF"; }

trap 'die "Error at line $LINENO - install left unfinished."' ERR

# ---------------------------- Arguments -------------------------------------
while [ $# -gt 0 ]; do
  case "$1" in
    --domain)     DOMAIN="${2:-}"; shift 2 ;;
    --email)      LE_EMAIL="${2:-}"; shift 2 ;;
    --port)       APP_PORT="${2:-}"; shift 2 ;;
    --instances)  APP_INSTANCES="${2:-0}"; shift 2 ;;
    --no-pg-tune) PG_TUNE=0; shift ;;
    --admin-user) ADMIN_USER="${2:-}"; shift 2 ;;
    --admin-pass) ADMIN_PASS="${2:-}"; shift 2 ;;
    --db-pass)    DB_PASS="${2:-}"; shift 2 ;;
    --no-ssl)     SKIP_SSL=1; shift ;;
    -y|--yes)     ASSUME_YES=1; shift ;;
    -h|--help)    sed -n '2,33p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *)            die "Unknown option: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Run this script with sudo:  sudo bash deploy/install-ubuntu24.sh"
[ -f "$APP_DIR/package.json" ] || die "package.json not found."
command -v apt-get >/dev/null || die "This script targets Ubuntu/Debian."

ask() { # ask <variable> <question> <default>
  local __var="$1" __q="$2" __def="${3:-}" __ans=""
  if [ "$ASSUME_YES" -eq 1 ] || [ ! -t 0 ]; then
    printf -v "$__var" '%s' "$__def"
    return
  fi
  if [ -n "$__def" ]; then
    read -r -p "$__q [$__def]: " __ans || true
    printf -v "$__var" '%s' "${__ans:-$__def}"
  else
    read -r -p "$__q: " __ans || true
    printf -v "$__var" '%s' "$__ans"
  fi
}

env_get() { # env_get KEY  -> current value from .env.local
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true
}

rand_hex() { openssl rand -hex "${1:-16}"; }

# ---------------------------- 1) System packages ----------------------------
step "Installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git nginx postgresql postgresql-contrib \
  certbot python3-certbot-nginx openssl rsync ufw

# Node.js 22 (Next 16 needs Node >= 20.9; the Ubuntu 24 apt package is too old)
NEED_NODE=1
if command -v node >/dev/null; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  NODE_MINOR="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
  if [ "$NODE_MAJOR" -gt 20 ] || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -ge 9 ]; }; then
    NEED_NODE=0
  fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
  log "Installing Node.js 22 from NodeSource"
  curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
  bash /tmp/nodesource_setup.sh >/dev/null
  apt-get install -y nodejs
fi
NODE_BIN="$(command -v node)"
NPM_BIN="$(command -v npm)"
log "Node: $("$NODE_BIN" -v)  |  npm: $("$NPM_BIN" -v)"

# If memory is low, add a swap file (a Next build is memory hungry)
MEM_MB="$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo)"
if [ "$MEM_MB" -lt 3000 ] && ! swapon --show | grep -q .; then
  log "Low memory (${MEM_MB}MB) - creating a 2 GB swap file"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---------------------------- Instance count --------------------------------
# Each instance is a separate Node process (Node is single threaded). Default:
# one per CPU core, at most 4, and never more than RAM allows.
CORES="$(nproc 2>/dev/null || echo 2)"
if [ "$APP_INSTANCES" -le 0 ]; then
  APP_INSTANCES="$CORES"
  [ "$APP_INSTANCES" -gt 4 ] && APP_INSTANCES=4
  MEM_CAP=$(( MEM_MB / 700 ))   # rough share per instance: 300-400MB + ISR cache
  [ "$MEM_CAP" -lt 1 ] && MEM_CAP=1
  [ "$APP_INSTANCES" -gt "$MEM_CAP" ] && APP_INSTANCES="$MEM_CAP"
fi
[ "$APP_INSTANCES" -ge 1 ] || APP_INSTANCES=1
[ "$APP_INSTANCES" -le 8 ] || APP_INSTANCES=8
# Connection cap per instance; the total (instances x this number) also sets max_connections
PG_POOL_CALC="$(awk -v n="$APP_INSTANCES" 'BEGIN { p = int(80 / n); if (p < 8) p = 8; if (p > 20) p = 20; printf "%d", p }')"
log "Instances: $APP_INSTANCES  |  cores: $CORES  |  RAM: ${MEM_MB}MB  |  pool per instance: $PG_POOL_CALC"

# Run a command as another user (sudo when available, otherwise runuser as root)
as_user() {
  local u="$1"; shift
  if command -v sudo >/dev/null 2>&1; then
    sudo -u "$u" -H "$@"
  else
    runuser -u "$u" -- "$@"
  fi
}

# ---------------------------- 2) System user --------------------------------
step "System user $APP_USER"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

# ---------------------------- 3) PostgreSQL ---------------------------------
step "Setting up PostgreSQL"
systemctl enable --now postgresql

EXISTING_DB_URL="$(env_get DATABASE_URL)"
USE_LOCAL_DB=1
if [ -n "$EXISTING_DB_URL" ] && ! printf '%s' "$EXISTING_DB_URL" | grep -Eq '@(127\.0\.0\.1|localhost)'; then
  USE_LOCAL_DB=0
  DATABASE_URL="$EXISTING_DB_URL"
  warn "The current DATABASE_URL points to an external server; keeping it and skipping the local PostgreSQL."
fi

if [ "$USE_LOCAL_DB" -eq 1 ]; then
  [ -n "$DB_PASS" ] || DB_PASS="$(rand_hex 16)"
  as_pg() { as_user postgres "$@"; }
  if [ "$(as_pg psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'")" = "1" ]; then
    as_pg psql -v ON_ERROR_STOP=1 -c "ALTER ROLE \"$DB_USER\" WITH LOGIN PASSWORD '$DB_PASS'" >/dev/null
  else
    as_pg psql -v ON_ERROR_STOP=1 -c "CREATE ROLE \"$DB_USER\" WITH LOGIN PASSWORD '$DB_PASS'" >/dev/null
  fi
  if [ "$(as_pg psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" != "1" ]; then
    as_pg createdb -O "$DB_USER" "$DB_NAME"
  fi
  as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL ON SCHEMA public TO \"$DB_USER\"" >/dev/null
  # A restored dump creates every table as the superuser. The app runs
  # ALTER TABLE / CREATE INDEX at startup, so the app role must own them.
  as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" >/dev/null <<SQL
DO \$\$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname AS name, c.relkind AS kind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p','S','v')
  LOOP
    IF r.kind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE public.%I OWNER TO %I', r.name, '$DB_USER');
    ELSIF r.kind = 'v' THEN
      EXECUTE format('ALTER VIEW public.%I OWNER TO %I', r.name, '$DB_USER');
    ELSE
      EXECUTE format('ALTER TABLE public.%I OWNER TO %I', r.name, '$DB_USER');
    END IF;
  END LOOP;
END
\$\$;
SQL
  as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO \"$DB_USER\"" >/dev/null
  as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO \"$DB_USER\"" >/dev/null
  DATABASE_URL="postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"
  log "Local database is ready: $DB_NAME (user $DB_USER)"
fi

# ---------------------------- 3.1) PostgreSQL tuning ------------------------
if [ "$USE_LOCAL_DB" -eq 1 ] && [ "$PG_TUNE" -eq 1 ]; then
  step "Tuning PostgreSQL parameters"
  if [ -f "$SCRIPT_DIR/postgres-tuning.sh" ]; then
    bash "$SCRIPT_DIR/postgres-tuning.sh" --ram-mb "$MEM_MB" --instances "$APP_INSTANCES" --pool-max "$PG_POOL_CALC" || warn "PostgreSQL tuning failed; continuing."
  else
    warn "deploy/postgres-tuning.sh not found; skipping PostgreSQL tuning."
  fi
elif [ "$USE_LOCAL_DB" -eq 0 ]; then
  warn "PostgreSQL is not local; parameters were not tuned here (consider the database server RAM and connection count)."
fi

# ---------------------------- 4) Domain and .env.local ----------------------
step "Site settings"
CUR_SITE_URL="$(env_get NEXT_PUBLIC_SITE_URL)"
CUR_DOMAIN="$(printf '%s' "$CUR_SITE_URL" | sed -E 's#^https?://##; s#/.*$##' | grep -v '^$' || true)"
case "$CUR_DOMAIN" in
  localhost*|127.*|0.0.0.0*) CUR_DOMAIN="" ;;
esac

if [ -z "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ]; then
  ask DOMAIN "Site domain (for example garage.ir - leave empty to stay on HTTP only)" "$CUR_DOMAIN"
fi
DOMAIN="$(printf '%s' "$DOMAIN" | sed -E 's#^https?://##; s#/.*$##' | tr -d '[:space:]')"

if [ -n "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ] && [ -z "$LE_EMAIL" ]; then
  ask LE_EMAIL "Email for Let's Encrypt (expiry warnings)" "admin@$DOMAIN"
fi

[ -n "$ADMIN_USER" ] || ADMIN_USER="$(env_get ADMIN_USERNAME)"
[ -n "$ADMIN_USER" ] || ADMIN_USER="admin"
[ -n "$ADMIN_PASS" ] || ADMIN_PASS="$(env_get ADMIN_PASSWORD)"
if [ -z "$ADMIN_PASS" ] || [ "$ADMIN_PASS" = "change-me-please" ]; then
  ADMIN_PASS="$(rand_hex 9)"
  ADMIN_PASS_SET_NOW=1
fi

AUTH_SECRET="$(env_get AUTH_SECRET)"
if [ -z "$AUTH_SECRET" ] || [ "${#AUTH_SECRET}" -lt 32 ]; then
  AUTH_SECRET="$(rand_hex 32)"
fi

SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
if [ -n "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ]; then
  SITE_URL="https://$DOMAIN"
  NGINX_SERVER_NAME="$DOMAIN"
elif [ -n "$DOMAIN" ]; then
  SITE_URL="http://$DOMAIN"
  NGINX_SERVER_NAME="$DOMAIN"
else
  SITE_URL="http://${SERVER_IP:-localhost}"
  NGINX_SERVER_NAME="_"
  warn "No domain configured; the site will be served on http://${SERVER_IP:-SERVER-IP} (without SSL)."
fi

log "Writing $ENV_FILE"
if [ -f "$ENV_FILE" ]; then
  cp -a "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d-%H%M%S)"
fi
TMP_ENV="$(mktemp)"
if [ -f "$ENV_FILE" ]; then
  grep -vE '^(DATABASE_URL|ADMIN_USERNAME|ADMIN_PASSWORD|AUTH_SECRET|NEXT_PUBLIC_SITE_URL|UPLOAD_DIR)=' "$ENV_FILE" > "$TMP_ENV" || true
fi
cat >> "$TMP_ENV" <<EOF
# --- Production settings (generated by deploy/install-ubuntu24.sh) ---
DATABASE_URL=$DATABASE_URL
ADMIN_USERNAME=$ADMIN_USER
ADMIN_PASSWORD=$ADMIN_PASS
AUTH_SECRET=$AUTH_SECRET
NEXT_PUBLIC_SITE_URL=$SITE_URL
UPLOAD_DIR=$APP_DIR/.data/uploads
EOF
chmod 600 "$TMP_ENV"
mv "$TMP_ENV" "$ENV_FILE"
chown "$APP_USER:$APP_USER" "$ENV_FILE"

# ---------------------------- 5) Build the project --------------------------
step "Installing packages and building"
mkdir -p "$APP_DIR/.data/uploads" "$APP_DIR/.next/cache"
chown -R "$APP_USER:$APP_USER" "$APP_DIR/.data" "$APP_DIR/.next" 2>/dev/null || true

cd "$APP_DIR"
export NEXT_TELEMETRY_DISABLED=1
if [ "$MEM_MB" -lt 3000 ]; then
  export NODE_OPTIONS="--max-old-space-size=2048"
fi

# Service user ownership; the build runs as that user
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
if ! as_user "$APP_USER" test -r "$APP_DIR/package.json"; then
  die "User $APP_USER cannot read $APP_DIR (probably the project lives under /root). Move it to /var/www/garage and run again."
fi

run_as_app() {
  as_user "$APP_USER" env PATH="$(dirname "$NODE_BIN"):/usr/local/bin:/usr/bin:/bin" \
    NEXT_TELEMETRY_DISABLED=1 ${NODE_OPTIONS:+NODE_OPTIONS="$NODE_OPTIONS"} bash -c "$*"
}

log "npm ci"
run_as_app "cd '$APP_DIR' && '$NPM_BIN' ci --no-audit --no-fund"

log "npm run build"
run_as_app "cd '$APP_DIR' && '$NPM_BIN' run build"
# A manual build as root leaves root-owned files. The app must write the ISR
# cache inside .next, so give the build output back to the app user.
chown -R "$APP_USER:$APP_USER" "$APP_DIR/.next" "$APP_DIR/.data" 2>/dev/null || true

# ---------------------------- 6) systemd services ---------------------------
step "systemd services ($APP_INSTANCES instances)"
# Memory share per instance (the ISR cache and data live inside the process)
INSTANCE_HEAP_MB="$(awk -v ram="$MEM_MB" -v n="$APP_INSTANCES" 'BEGIN { h = ram * 0.45 / n; if (h < 384) h = 384; if (h > 1536) h = 1536; printf "%d", h }')"
# If PG_POOL_MAX is set in .env.local, that value wins
if [ -n "$(env_get PG_POOL_MAX)" ]; then
  UNIT_POOL_LINE="# PG_POOL_MAX is read from .env.local"
  PG_POOL_CALC="$(env_get PG_POOL_MAX)"
else
  UNIT_POOL_LINE="Environment=PG_POOL_MAX=$PG_POOL_CALC"
fi

# Drop instance services from earlier runs that this run does not need
for old_unit in /etc/systemd/system/garage-[0-9]*.service; do
  [ -e "$old_unit" ] || continue
  old_idx="${old_unit##*/garage-}"; old_idx="${old_idx%.service}"
  if [ "${old_idx:-0}" -gt "$APP_INSTANCES" ] 2>/dev/null; then
    systemctl disable --now "$(basename "$old_unit")" >/dev/null 2>&1 || true
    rm -f "$old_unit"
  fi
done

APP_UNITS=()
for i in $(seq 1 "$APP_INSTANCES"); do
  PORT_I=$(( APP_PORT + i - 1 ))
  if [ "$i" -eq 1 ]; then UNIT="garage.service"; else UNIT="garage-$i.service"; fi
  APP_UNITS+=("$UNIT")
  cat > "/etc/systemd/system/$UNIT" <<EOF
[Unit]
Description=Garage — UAE car import (Next.js) instance $i/$APP_INSTANCES on 127.0.0.1:$PORT_I
After=network-online.target postgresql.service
Wants=network-online.target
Requires=postgresql.service

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
Environment=PORT=$PORT_I
Environment=UV_THREADPOOL_SIZE=$UV_THREADPOOL_SIZE
Environment=NODE_OPTIONS=--max-old-space-size=$INSTANCE_HEAP_MB
$UNIT_POOL_LINE
ExecStart=$NODE_BIN $APP_DIR/node_modules/next/dist/bin/next start -p $PORT_I
Restart=always
RestartSec=3
TimeoutStopSec=30
KillSignal=SIGTERM
LimitNOFILE=65535
SyslogIdentifier=garage
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
done

systemctl daemon-reload
systemctl enable "${APP_UNITS[@]}" >/dev/null
systemctl restart "${APP_UNITS[@]}"

log "Waiting for $APP_INSTANCES instances to come up (ports $APP_PORT to $(( APP_PORT + APP_INSTANCES - 1 )))"
APP_OK=1
for i in $(seq 1 "$APP_INSTANCES"); do
  PORT_I=$(( APP_PORT + i - 1 ))
  INST_OK=0
  for _ in $(seq 1 45); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$PORT_I/"; then INST_OK=1; break; fi
    sleep 2
  done
  if [ "$INST_OK" -eq 1 ]; then
    log "instance $i answers on 127.0.0.1:$PORT_I."
  else
    warn "instance $i did not answer on port $PORT_I. Last 30 log lines:"
    journalctl -u "${APP_UNITS[$((i - 1))]}" -n 30 --no-pager || true
    APP_OK=0
  fi
done
[ "$APP_OK" -eq 1 ] || die "Check the logs above before continuing."

# ---------------------------- 7) nginx --------------------------------------
step "Configuring nginx"
NGINX_TUNING="/etc/nginx/conf.d/garage-tuning.conf"

#
# http-level settings: edge cache, rate limits and an upstream with keepalive.
# Why: without caching every visit reaches Node; without rate limits one IP can
# exhaust the capacity; and without upstream keepalive every request opens a new
# TCP connection.
write_nginx_tuning() {
  install -d -o www-data -g www-data -m 700 /var/cache/nginx/garage
  cat > "$NGINX_TUNING" <<EOF
# Generated by deploy/install-ubuntu24.sh
proxy_cache_path /var/cache/nginx/garage levels=1:2 keys_zone=garage_cache:32m max_size=512m inactive=15m use_temp_path=off;

limit_req_zone \$binary_remote_addr zone=garage_pub:20m rate=40r/s;
limit_req_zone \$binary_remote_addr zone=garage_api:10m rate=15r/s;
limit_req_zone \$binary_remote_addr zone=garage_img:10m rate=80r/s;
limit_conn_zone \$binary_remote_addr zone=garage_conn:10m;

# Admin requests must never be served from cache
map \$http_cookie \$garage_skip_cache {
    default 0;
    ~*admin_session 1;
}

upstream garage_backend {
$UPSTREAM_SERVERS    keepalive 64;
}
EOF
}

# Shared body for both modes (HTTP and HTTPS)
write_nginx_proxy() {
  cat <<EOF
    client_max_body_size 32m;
    client_body_timeout 30s;

    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/xml application/javascript application/json application/xml image/svg+xml;

    # Next build assets: immutable, exempt from rate limiting
    location /_next/static/ {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        access_log off;
    }

    # health check for load balancers and monitoring
    location = /api/health {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_cache off;
        access_log off;
    }

    # The exchange rate is identical for everyone: 10 second edge cache
    location = /api/exchange-rate {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_cache garage_cache;
        proxy_cache_key "rate";
        proxy_cache_valid 200 10s;
        proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
        proxy_cache_lock on;
        limit_req zone=garage_api burst=40 nodelay;
        add_header X-Cache-Status \$upstream_cache_status always;
        add_header X-Content-Type-Options nosniff always;
    }

    # Car images: long edge cache (first request from Node, then from disk)
    location /api/img {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_cache garage_cache;
        proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
        proxy_cache_valid 200 7d;
        proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
        proxy_cache_lock on;
        limit_req zone=garage_img burst=120 nodelay;
        add_header X-Cache-Status \$upstream_cache_status always;
        add_header X-Content-Type-Options nosniff always;
    }

    # Uploaded files straight from disk (no RAM/CPU spent in Node)
    location /uploads/ {
        alias $APP_DIR/.data/uploads/;
        try_files \$uri =404;
        expires 30d;
        add_header Cache-Control "public, max-age=2592000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        access_log off;
    }

    # Admin panel: never cached (including bare /admin without trailing slash)
    location = /admin {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache off;
    }

    location /admin/ {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache off;
    }

    # All other APIs: no cache, rate limited
    location /api/ {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache off;
        limit_req zone=garage_api burst=40 nodelay;
    }

    location / {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_read_timeout 90s;
        proxy_send_timeout 90s;
        proxy_connect_timeout 10s;

        # 5 second micro-cache for public pages: absorbs traffic spikes
        proxy_cache garage_cache;
        proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
        proxy_cache_valid 200 5s;
        proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
        proxy_cache_lock on;
        proxy_cache_revalidate on;
        proxy_cache_bypass \$garage_skip_cache;
        proxy_no_cache \$garage_skip_cache;

        limit_req zone=garage_pub burst=80 nodelay;
        limit_conn garage_conn 40;
        add_header X-Cache-Status \$upstream_cache_status always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Frame-Options SAMEORIGIN always;
        add_header Referrer-Policy strict-origin-when-cross-origin always;
    }
EOF
}

write_nginx_http_only() {
  {
    echo "# Generated by deploy/install-ubuntu24.sh"
    echo "server {"
    echo "    listen 80;"
    echo "    listen [::]:80;"
    echo "    server_name $NGINX_SERVER_NAME;"
    write_nginx_proxy
    echo "}"
  } > "$NGINX_SITE"
}

write_nginx_ssl() {
  {
    echo "# Generated by deploy/install-ubuntu24.sh"
    echo "server {"
    echo "    listen 80;"
    echo "    listen [::]:80;"
    echo "    server_name $DOMAIN;"
    echo '    return 301 https://$host$request_uri;'
    echo "}"
    echo
    echo "server {"
    echo "    listen 443 ssl http2;"
    echo "    listen [::]:443 ssl http2;"
    echo "    server_name $DOMAIN;"
    echo
    echo "    ssl_certificate     /etc/letsencrypt/live/$DOMAIN/fullchain.pem;"
    echo "    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;"
    if [ -f /etc/letsencrypt/options-ssl-nginx.conf ]; then
      echo "    include /etc/letsencrypt/options-ssl-nginx.conf;"
    fi
    if [ -f /etc/letsencrypt/ssl-dhparams.pem ]; then
      echo "    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;"
    fi
    echo '    add_header Strict-Transport-Security "max-age=31536000" always;'
    write_nginx_proxy
    echo "}"
  } > "$NGINX_SITE"
}

# One upstream server per instance; if one dies nginx routes to the others
# (max_fails/fail_timeout: three errors within 10 seconds = temporarily removed)
UPSTREAM_SERVERS=""
for i in $(seq 1 "$APP_INSTANCES"); do
  PORT_I=$(( APP_PORT + i - 1 ))
  UPSTREAM_SERVERS+="    server 127.0.0.1:$PORT_I max_fails=3 fail_timeout=10s;"$'\n'
done

write_nginx_tuning
write_nginx_http_only
rm -f /etc/nginx/sites-enabled/default
ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/garage.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx
log "nginx is ready."

# ---------------------------- 8) Firewall -----------------------------------
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 'Nginx Full' >/dev/null 2>&1 || true
  log "Opened ports 80/443 in ufw."
fi

# ---------------------------- 9) SSL certificate ----------------------------
if [ -n "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ]; then
  step "Let's Encrypt certificate for $DOMAIN"
  CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

  # Reload nginx after every renewal (independent of this script)
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy
  printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
  chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

  if [ ! -f "$CERT_DIR/fullchain.pem" ]; then
    if certbot certonly --nginx -d "$DOMAIN" --non-interactive --agree-tos \
         -m "$LE_EMAIL" --deploy-hook "systemctl reload nginx"; then
      log "Certificate obtained successfully."
    else
      warn "Certificate request failed (usually because DNS does not point to this server yet)."
      warn "The site runs on http://$DOMAIN for now; run this after fixing DNS:"
      warn "  sudo certbot certonly --nginx -d $DOMAIN -m $LE_EMAIL --agree-tos"
      warn "  then re-run this script to enable HTTPS."
    fi
  else
    log "Certificate already exists; automatic renewal is handled by the certbot timer."
  fi

  if [ -f "$CERT_DIR/fullchain.pem" ]; then
    write_nginx_ssl
    if nginx -t; then
      systemctl reload nginx
      log "HTTPS enabled: https://$DOMAIN"
    else
      warn "The SSL config had errors; switching back to HTTP."
      write_nginx_http_only
      nginx -t && systemctl reload nginx || true
    fi
  fi
fi

# ---------------------------- 10) Daily backups -----------------------------
step "Daily database backup"
BACKUP_SCRIPT="/usr/local/bin/garage-backup.sh"
install -d -m 700 /var/backups/garage
cat > "$BACKUP_SCRIPT" <<EOF
#!/bin/sh
# Generated by deploy/install-ubuntu24.sh - daily compressed backup, 7 days retention
set -eu
set -a
. "$ENV_FILE"
set +a
STAMP=\$(date +%Y%m%d-%H%M%S)
OUT="/var/backups/garage/garage-\$STAMP.sql.gz"
pg_dump "\$DATABASE_URL" | gzip -9 > "\$OUT"
find /var/backups/garage -name 'garage-*.sql.gz' -mtime +7 -delete
echo "backup ok: \$OUT (\$(du -h "\$OUT" | cut -f1))"
EOF
chmod 700 "$BACKUP_SCRIPT"
printf '15 3 * * * root %s >> /var/log/garage-backup.log 2>&1\n' "$BACKUP_SCRIPT" > /etc/cron.d/garage-backup
chmod 644 /etc/cron.d/garage-backup
log "Daily backup configured (03:15, 7 days retention, path /var/backups/garage)."

# ---------------------------- Done -----------------------------------------
printf '\n   Backups      : /usr/local/bin/garage-backup.sh (daily cron at 03:15)\n'
printf '   Instances    : %s  (ports %s to %s - behind nginx)\n' "$APP_INSTANCES" "$APP_PORT" "$(( APP_PORT + APP_INSTANCES - 1 ))"
printf '   Job leader   : a single instance (pg_advisory_lock) - /api/health reports jobsLeader\n'
printf '\n%sInstallation complete%s\n' "$C_OK" "$C_OFF"
printf '   Site URL     : %s\n' "$SITE_URL"
printf '   Admin panel  : %s/admin\n' "$SITE_URL"
printf '   Admin user   : %s\n' "$ADMIN_USER"
if [ "${ADMIN_PASS_SET_NOW:-0}" -eq 1 ]; then
  printf '   Admin pass   : %s   %s(shown once only; also stored in .env.local)%s\n' "$ADMIN_PASS" "$C_WARN" "$C_OFF"
else
  printf '   Admin pass   : unchanged, as stored in %s\n' "$ENV_FILE"
fi
printf '   Env file     : %s\n' "$ENV_FILE"
printf '   Database     : %s\n' "$(printf '%s' "$DATABASE_URL" | sed -E 's#(//[^:]+:)[^@]+@#\1***@#')"
printf '\n   Logs         : journalctl -u "garage*" -f\n'
printf '   Restart      : systemctl restart garage garage-2  (all instances: systemctl restart "garage*")\n'
printf '   Update       : git pull && sudo bash deploy/install-ubuntu24.sh\n\n'
