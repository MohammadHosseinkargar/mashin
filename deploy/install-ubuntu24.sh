#!/usr/bin/env bash
# ============================================================================
#  نصب و راه‌اندازی کامل «گاراژ — واردات خودرو از امارات» روی Ubuntu 24.04
#
#  این اسکریپت را کنار پروژه (پوشه‌ی deploy یا ریشه‌ی پروژه) روی سرور بگذارید و:
#
#      sudo bash deploy/install-ubuntu24.sh
#
#  چه کارهایی انجام می‌دهد (همه قابل اجرای مجدد هستند):
#    ۱. نصب Node.js 22، nginx، PostgreSQL، certbot
#    ۲. ساخت کاربر سیستمی و دیتابیس/نقش PostgreSQL
#    ۳. نوشتن .env.local (رمز ادمین و AUTH_SECRET به‌صورت تصادفی ساخته می‌شوند)
#    ۴. npm ci و build پروژه
#    ۵. سرویس systemd برای اجرای دائمی سایت (پورت ۳۰۰۰ روی 127.0.0.1)
#    ۶. کانفیگ nginx به‌عنوان reverse proxy
#    ۷. گرفتن سرتیفیکیت Let's Encrypt و ریدایرکت HTTPS
#
#  گزینه‌ها (اگر ندهید، تعاملی می‌پرسد):
#      --domain example.com        دامنه‌ی سایت (خالی = بدون SSL، فقط HTTP)
#      --email me@example.com      ایمیل Let's Encrypt
#      --port 3000                 پورت داخلی اپ
#      --admin-user admin          نام کاربری پنل ادمین
#      --admin-pass '...'          رمز پنل ادمین
#      --db-pass '...'             رمز نقش PostgreSQL
#      --no-ssl                    بدون certbot
#      -y, --yes                   بدون پرسش (مقادیر پیش‌فرض/تصادفی)
# ============================================================================
set -Eeuo pipefail

# ---------------------------- متغیرهای پایه ---------------------------------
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

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ]; then
  APP_DIR="$SCRIPT_DIR"
elif [ -f "$SCRIPT_DIR/../package.json" ]; then
  APP_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
else
  echo "خطا: package.json پیدا نشد. اسکریپت را در ریشه‌ی پروژه یا پوشه‌ی deploy بگذارید." >&2
  exit 1
fi

ENV_FILE="$APP_DIR/.env.local"
SERVICE_FILE="/etc/systemd/system/garage.service"
NGINX_SITE="/etc/nginx/sites-available/garage.conf"

C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
log()  { printf '%s==>%s %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s[هشدار]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[خطا]%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2; exit 1; }
step() { printf '\n%s──── %s %s────%s\n' "$C_DIM" "$*" "" "$C_OFF"; }

trap 'die "خطا در خط $LINENO — نصب نیمه‌کاره ماند."' ERR

# ---------------------------- آرگومان‌ها ------------------------------------
while [ $# -gt 0 ]; do
  case "$1" in
    --domain)     DOMAIN="${2:-}"; shift 2 ;;
    --email)      LE_EMAIL="${2:-}"; shift 2 ;;
    --port)       APP_PORT="${2:-}"; shift 2 ;;
    --admin-user) ADMIN_USER="${2:-}"; shift 2 ;;
    --admin-pass) ADMIN_PASS="${2:-}"; shift 2 ;;
    --db-pass)    DB_PASS="${2:-}"; shift 2 ;;
    --no-ssl)     SKIP_SSL=1; shift ;;
    -y|--yes)     ASSUME_YES=1; shift ;;
    -h|--help)    sed -n '2,35p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *)            die "گزینه‌ی ناشناخته: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "این اسکریپت را با sudo اجرا کنید:  sudo bash deploy/install-ubuntu24.sh"
[ -f "$APP_DIR/package.json" ] || die "package.json پیدا نشد."
command -v apt-get >/dev/null || die "این اسکریپت برای Ubuntu/Debian است."

ask() { # ask <متغیر> <پرسش> <پیش‌فرض>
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

env_get() { # env_get KEY  → مقدار فعلی از .env.local
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true
}

rand_hex() { openssl rand -hex "${1:-16}"; }

# ---------------------------- ۱) بسته‌های سیستم -----------------------------
step "نصب بسته‌های پایه"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git nginx postgresql postgresql-contrib \
  certbot python3-certbot-nginx openssl rsync ufw

# Node.js 22 (Next 16 به Node >= 20.9 نیاز دارد؛ نسخه‌ی apt اوبونتو ۲۴ قدیمی است)
NEED_NODE=1
if command -v node >/dev/null; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  NODE_MINOR="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
  if [ "$NODE_MAJOR" -gt 20 ] || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -ge 9 ]; }; then
    NEED_NODE=0
  fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
  log "نصب Node.js 22 از NodeSource"
  curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
  bash /tmp/nodesource_setup.sh >/dev/null
  apt-get install -y nodejs
fi
NODE_BIN="$(command -v node)"
NPM_BIN="$(command -v npm)"
log "Node: $("$NODE_BIN" -v)  |  npm: $("$NPM_BIN" -v)"

# اگر رم کم است، برای build یک سواپ بساز (build نکست حافظه‌بر است)
MEM_MB="$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo)"
if [ "$MEM_MB" -lt 3000 ] && ! swapon --show | grep -q .; then
  log "حافظه کم است (${MEM_MB}MB) — ساخت ۲ گیگابایت سواپ"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# اجرای دستور به‌عنوان کاربر دیگر (sudo اگر بود، وگرنه runuser — وقتی با root کار می‌کنیم)
as_user() {
  local u="$1"; shift
  if command -v sudo >/dev/null 2>&1; then
    sudo -u "$u" -H "$@"
  else
    runuser -u "$u" -- "$@"
  fi
}

# ---------------------------- ۲) کاربر سیستمی -------------------------------
step "کاربر سیستمی $APP_USER"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

# ---------------------------- ۳) PostgreSQL ---------------------------------
step "راه‌اندازی PostgreSQL"
systemctl enable --now postgresql

EXISTING_DB_URL="$(env_get DATABASE_URL)"
USE_LOCAL_DB=1
if [ -n "$EXISTING_DB_URL" ] && ! printf '%s' "$EXISTING_DB_URL" | grep -Eq '@(127\.0\.0\.1|localhost)'; then
  USE_LOCAL_DB=0
  DATABASE_URL="$EXISTING_DB_URL"
  warn "DATABASE_URL فعلی به سرور خارجی اشاره می‌کند؛ همان حفظ می‌شود و PostgreSQL محلی ساخته نمی‌شود."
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
  DATABASE_URL="postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"
  log "دیتابیس محلی آماده است: $DB_NAME (کاربر $DB_USER)"
fi

# ---------------------------- ۴) دامنه و .env.local -------------------------
step "تنظیمات سایت"
CUR_SITE_URL="$(env_get NEXT_PUBLIC_SITE_URL)"
CUR_DOMAIN="$(printf '%s' "$CUR_SITE_URL" | sed -E 's#^https?://##; s#/.*$##' | grep -v '^$' || true)"
case "$CUR_DOMAIN" in
  localhost*|127.*|0.0.0.0*) CUR_DOMAIN="" ;;
esac

if [ -z "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ]; then
  ask DOMAIN "دامنه‌ی سایت (مثلاً garage.ir — خالی بگذارید تا فقط HTTP بماند)" "$CUR_DOMAIN"
fi
DOMAIN="$(printf '%s' "$DOMAIN" | sed -E 's#^https?://##; s#/.*$##' | tr -d '[:space:]')"

if [ -n "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ] && [ -z "$LE_EMAIL" ]; then
  ask LE_EMAIL "ایمیل برای Let's Encrypt (برای هشدارهای انقضا)" "admin@$DOMAIN"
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
  warn "دامنه‌ای تنظیم نشد؛ سایت روی http://${SERVER_IP:-IP-سرور} بالا می‌آید (بدون SSL)."
fi

log "نوشتن $ENV_FILE"
if [ -f "$ENV_FILE" ]; then
  cp -a "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d-%H%M%S)"
fi
TMP_ENV="$(mktemp)"
if [ -f "$ENV_FILE" ]; then
  grep -vE '^(DATABASE_URL|ADMIN_USERNAME|ADMIN_PASSWORD|AUTH_SECRET|NEXT_PUBLIC_SITE_URL|UPLOAD_DIR)=' "$ENV_FILE" > "$TMP_ENV" || true
fi
cat >> "$TMP_ENV" <<EOF
# --- تنظیمات تولید (ساخته‌شده توسط deploy/install-ubuntu24.sh) ---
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

# ---------------------------- ۵) ساخت پروژه --------------------------------
step "نصب پکیج‌ها و build"
mkdir -p "$APP_DIR/.data/uploads" "$APP_DIR/.next/cache"
chown -R "$APP_USER:$APP_USER" "$APP_DIR/.data" "$APP_DIR/.next" 2>/dev/null || true

cd "$APP_DIR"
export NEXT_TELEMETRY_DISABLED=1
if [ "$MEM_MB" -lt 3000 ]; then
  export NODE_OPTIONS="--max-old-space-size=2048"
fi

# مالکیت فایل‌ها برای کاربر سرویس؛ build با همان کاربر انجام می‌شود
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
if ! as_user "$APP_USER" test -r "$APP_DIR/package.json"; then
  die "کاربر $APP_USER به $APP_DIR دسترسی ندارد (احتمالاً پروژه داخل /root است). پروژه را به /var/www/garage منتقل کنید و دوباره اجرا کنید."
fi

run_as_app() {
  as_user "$APP_USER" env PATH="$(dirname "$NODE_BIN"):/usr/local/bin:/usr/bin:/bin" \
    NEXT_TELEMETRY_DISABLED=1 ${NODE_OPTIONS:+NODE_OPTIONS="$NODE_OPTIONS"} bash -c "$*"
}

log "npm ci"
run_as_app "cd '$APP_DIR' && '$NPM_BIN' ci --no-audit --no-fund"

log "npm run build"
run_as_app "cd '$APP_DIR' && '$NPM_BIN' run build"

# ---------------------------- ۶) سرویس systemd ------------------------------
step "سرویس systemd"
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=Garage — UAE car import (Next.js)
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
Environment=PORT=$APP_PORT
ExecStart=$NODE_BIN $APP_DIR/node_modules/next/dist/bin/next start -p $APP_PORT
Restart=always
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
SyslogIdentifier=garage
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable garage.service
systemctl restart garage.service

log "انتظار برای بالا آمدن اپ روی 127.0.0.1:$APP_PORT"
APP_OK=0
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/"; then APP_OK=1; break; fi
  sleep 2
done
if [ "$APP_OK" -ne 1 ]; then
  warn "سایت روی پورت $APP_PORT پاسخ نداد. ۳۰ خط آخر لاگ:"
  journalctl -u garage.service -n 30 --no-pager || true
  die "بررسی لاگ بالا لازم است."
fi
log "سایت روی پورت داخلی $APP_PORT پاسخ می‌دهد."

# ---------------------------- ۷) nginx --------------------------------------
step "پیکربندی nginx"
NGINX_TUNING="/etc/nginx/conf.d/garage-tuning.conf"

#
# تنظیمات سطح http: کش لبه، محدودیت نرخ و upstream با keepalive.
# چرا: بدون کش، هر بازدید به Node می‌رسد؛ بدون محدودیت نرخ، یک IP می‌تواند
# کل ظرفیت را مصرف کند؛ و بدون keepalive برای هر درخواست یک اتصال TCP جدید باز می‌شود.
write_nginx_tuning() {
  install -d -o www-data -g www-data -m 700 /var/cache/nginx/garage
  cat > "$NGINX_TUNING" <<EOF
# ساخته‌شده توسط deploy/install-ubuntu24.sh
proxy_cache_path /var/cache/nginx/garage levels=1:2 keys_zone=garage_cache:32m max_size=512m inactive=15m use_temp_path=off;

limit_req_zone \$binary_remote_addr zone=garage_pub:20m rate=40r/s;
limit_req_zone \$binary_remote_addr zone=garage_api:10m rate=15r/s;
limit_req_zone \$binary_remote_addr zone=garage_img:10m rate=80r/s;
limit_conn_zone \$binary_remote_addr zone=garage_conn:10m;

# درخواست‌های ادمین هرگز از کش سرو نشوند
map \$http_cookie \$garage_skip_cache {
    default 0;
    ~*admin_session 1;
}

upstream garage_backend {
    server 127.0.0.1:$APP_PORT;
    keepalive 32;
}
EOF
}

# بدنه‌ی مشترک هر دو حالت (HTTP و HTTPS)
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

    # فایل‌های build نکست: تغییرناپذیر، بدون عبور از محدودیت نرخ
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

    # health check برای Load Balancer / مانیتورینگ
    location = /api/health {
        proxy_pass http://garage_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_cache off;
        access_log off;
    }

    # نرخ ارز برای همه یکسان است: کش ۱۰ ثانیه‌ای لبه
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

    # تصاویر خودروها: کش طولانی لبه (اولین درخواست از Node، بعد از آن از دیسک)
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

    # فایل‌های آپلودی مستقیماً از دیسک (بدون مصرف RAM/CPU نود)
    location /uploads/ {
        alias $APP_DIR/.data/uploads/;
        try_files \$uri =404;
        expires 30d;
        add_header Cache-Control "public, max-age=2592000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        access_log off;
    }

    # پنل مدیریت: هرگز کش نشود (شامل خود /admin بدون اسلش انتهایی)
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

    # بقیه‌ی APIها: بدون کش، با محدودیت نرخ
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

        # micro-cache ۵ ثانیه‌ای صفحات عمومی: ترافیک انفجاری را جذب می‌کند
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
    echo "# ساخته‌شده توسط deploy/install-ubuntu24.sh"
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
    echo "# ساخته‌شده توسط deploy/install-ubuntu24.sh"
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

write_nginx_tuning
write_nginx_http_only
rm -f /etc/nginx/sites-enabled/default
ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/garage.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx
log "nginx آماده است."

# ---------------------------- ۸) فایروال ------------------------------------
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 'Nginx Full' >/dev/null 2>&1 || true
  log "پورت‌های ۸۰/۴۴۳ در ufw باز شد."
fi

# ---------------------------- ۹) سرتیفیکیت SSL ------------------------------
if [ -n "$DOMAIN" ] && [ "$SKIP_SSL" -eq 0 ]; then
  step "سرتیفیکیت Let's Encrypt برای $DOMAIN"
  CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

  # هر بار تمدید شد، nginx ری‌لود شود (مستقل از این اسکریپت)
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy
  printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
  chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

  if [ ! -f "$CERT_DIR/fullchain.pem" ]; then
    if certbot certonly --nginx -d "$DOMAIN" --non-interactive --agree-tos \
         -m "$LE_EMAIL" --deploy-hook "systemctl reload nginx"; then
      log "سرتیفیکیت با موفقیت گرفته شد."
    else
      warn "گرفتن سرتیفیکیت ناموفق بود (معمولاً چون DNS دامنه هنوز به این سرور اشاره نمی‌کند)."
      warn "سایت فعلاً روی http://$DOMAIN کار می‌کند؛ بعد از تنظیم DNS این را اجرا کنید:"
      warn "  sudo certbot certonly --nginx -d $DOMAIN -m $LE_EMAIL --agree-tos"
      warn "  سپس همین اسکریپت را دوباره اجرا کنید تا HTTPS فعال شود."
    fi
  else
    log "سرتیفیکیت از قبل وجود دارد؛ تمدید خودکار با تایمر certbot انجام می‌شود."
  fi

  if [ -f "$CERT_DIR/fullchain.pem" ]; then
    write_nginx_ssl
    if nginx -t; then
      systemctl reload nginx
      log "HTTPS فعال شد: https://$DOMAIN"
    else
      warn "کانفیگ SSL خطا داشت؛ به حالت HTTP برگشت داده شد."
      write_nginx_http_only
      nginx -t && systemctl reload nginx || true
    fi
  fi
fi

# ---------------------------- ۱۰) پشتیبان‌گیری روزانه ------------------------
step "پشتیبان‌گیری روزانه از دیتابیس"
BACKUP_SCRIPT="/usr/local/bin/garage-backup.sh"
install -d -m 700 /var/backups/garage
cat > "$BACKUP_SCRIPT" <<EOF
#!/bin/sh
# ساخته‌شده توسط deploy/install-ubuntu24.sh — پشتیبان فشرده‌ی روزانه، نگه‌داری ۷ روز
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
log "پشتیبان روزانه تنظیم شد (۰۳:۱۵، نگه‌داری ۷ روز، مسیر /var/backups/garage)."

# ---------------------------- پایان ----------------------------------------
printf '\n   پشتیبان‌گیری : /usr/local/bin/garage-backup.sh (cron روزانه ۰۳:۱۵)\n'
printf '\n%s✅ نصب کامل شد%s\n' "$C_OK" "$C_OFF"
printf '   آدرس سایت      : %s\n' "$SITE_URL"
printf '   پنل مدیریت     : %s/admin\n' "$SITE_URL"
printf '   کاربر ادمین    : %s\n' "$ADMIN_USER"
if [ "${ADMIN_PASS_SET_NOW:-0}" -eq 1 ]; then
  printf '   رمز ادمین      : %s   %s(فقط یک‌بار نمایش داده می‌شود؛ در .env.local هم هست)%s\n' "$ADMIN_PASS" "$C_WARN" "$C_OFF"
else
  printf '   رمز ادمین      : همان مقدار قبلی در %s\n' "$ENV_FILE"
fi
printf '   فایل تنظیمات   : %s\n' "$ENV_FILE"
printf '   دیتابیس        : %s\n' "$(printf '%s' "$DATABASE_URL" | sed -E 's#(//[^:]+:)[^@]+@#\1***@#')"
printf '\n   لاگ‌ها      : journalctl -u garage -f\n'
printf '   ری‌استارت   : systemctl restart garage\n'
printf '   به‌روزرسانی  : git pull && sudo bash deploy/install-ubuntu24.sh\n\n'
