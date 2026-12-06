#!/usr/bin/env bash
# ============================================================================
#  تنظیم پارامترهای PostgreSQL برای ترافیک بالا (فاز ۳ برنامه‌ی ظرفیت)
#
#      sudo bash deploy/postgres-tuning.sh                 # خودکار: RAM سرور و ۴ instance
#      sudo bash deploy/postgres-tuning.sh --instances 2   # تعداد instance ها را بدهید
#      sudo bash deploy/postgres-tuning.sh --print         # فقط نمایش، بدون نوشتن
#      sudo bash deploy/postgres-tuning.sh --ram-mb 16000  # بازنویسی RAM (برای تست)
#
#  چه چیزی تنظیم می‌شود و چرا:
#    shared_buffers         ~۲۵٪ RAM؛ کش صفحات دیتابیس، بزرگ‌ترین اثر را دارد
#    effective_cache_size   ~۶۰٪ RAM؛ به planner می‌گوید کش سیستم هم در دسترس است
#    work_mem               سقف حافظه‌ی هر مرتب‌سازی/هش؛ کوچک نگه داشته می‌شود
#                           تا با ۱۲۰+ اتصال هم‌زمان حافظه تمام نشود
#    max_connections        کافی برای «تعداد instance × PG_POOL_MAX» به‌علاوه‌ی حاشیه
#    random_page_cost=1.1   دیسک SSD/NVMe (پیش‌فرض ۴ برای دیسک چرخان است و planner
#                           را به انتخاب scan می‌کشاند)
#    effective_io_concurrency=200  برای SSD
#    wal_compression=on     WAL کمتر روی دیسک
#    checkpoint_timeout/max_wal_size  checkpoint کمتر و انفجار I/O کمتر
#    autovacuum             محافظه‌کارانه‌تر برای جدول‌های بزرگ (analytics/vehicles)
#    log_min_duration_statement=500ms  کوئری کند در لاگ دیده شود
#
#  این اسکریپت idempotent است: فایل conf.d را بازنویسی می‌کند و فقط وقتی مقدارها
#  عوض شده باشند PostgreSQL را restart می‌کند (بقیه‌ی حالت‌ها reload کافی است).
#
#  بازگشت به تنظیمات قبلی: فایل /etc/postgresql/<ver>/main/conf.d/garage-tuning.conf
#  را پاک کنید و `systemctl restart postgresql` بزنید.
# ============================================================================
set -Eeuo pipefail

RAM_MB_IN="${GARAGE_RAM_MB:-}"
INSTANCES="${GARAGE_INSTANCES:-4}"
PG_POOL_MAX="${PG_POOL_MAX:-20}"
PRINT_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --ram-mb)    RAM_MB_IN="${2:-}"; shift 2 ;;
    --instances) INSTANCES="${2:-4}"; shift 2 ;;
    --pool-max)  PG_POOL_MAX="${2:-20}"; shift 2 ;;
    --print)     PRINT_ONLY=1; shift ;;
    -h|--help)   sed -n '2,32p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "گزینه‌ی ناشناخته: $1" >&2; exit 1 ;;
  esac
done

die() { echo "[خطا] $*" >&2; exit 1; }
log() { echo "==> $*"; }

[ -n "$RAM_MB_IN" ] || RAM_MB_IN="$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo 2>/dev/null || echo 0)"
[ "${RAM_MB_IN:-0}" -gt 0 ] || die "RAM تشخیص داده نشد؛ با --ram-mb بدهید."
RAM_MB="$RAM_MB_IN"
[ "$INSTANCES" -ge 1 ] || INSTANCES=1
[ "$PG_POOL_MAX" -ge 2 ] || PG_POOL_MAX=20

# --- محاسبه‌ها (همه در MB) ---------------------------------------------------
clamp() { local v="$1" lo="$2" hi="$3"; [ "$v" -lt "$lo" ] && v="$lo"; [ "$v" -gt "$hi" ] && v="$hi"; echo "$v"; }

SHARED_MB="$(clamp $(( RAM_MB * 25 / 100 )) 128 8192)"
EFFECTIVE_MB="$(clamp $(( RAM_MB * 60 / 100 )) 512 $(( RAM_MB > 1024 ? RAM_MB - 512 : 512 )) )"
[ "$EFFECTIVE_MB" -lt "$SHARED_MB" ] && EFFECTIVE_MB="$SHARED_MB"
MAINT_MB="$(clamp $(( RAM_MB / 16 )) 128 1024)"

# سقف اتصال: نیاز اپ + حاشیه برای psql/pg_dump/مانیتورینگ
CONN_NEED=$(( INSTANCES * PG_POOL_MAX ))
MAX_CONN="$(clamp $(( CONN_NEED + 40 )) 100 400)"

# work_mem: ~۱۰٪ RAM تقسیم بر تعداد اتصال (بدترین حالت چند مرتب‌سازی هم‌زمان)
WORK_MB="$(clamp $(( RAM_MB * 10 / 100 / MAX_CONN )) 4 64)"

if [ "$RAM_MB" -ge 8192 ]; then MAX_WAL="4GB"; else MAX_WAL="2GB"; fi
MIN_WAL="1GB"

CONF_BODY="$(cat <<EOF
# ---------------------------------------------------------------------------
#  ساخته‌شده توسط deploy/postgres-tuning.sh  (idempotent — دستی ویرایش نکنید)
#  مبنا: RAM=${RAM_MB}MB، instance=${INSTANCES}، pool هر instance=${PG_POOL_MAX}
#  بعد از تغییر سخت‌افزار یا تعداد instance این اسکریپت را دوباره اجرا کنید.
# ---------------------------------------------------------------------------

# --- حافظه ---
shared_buffers = ${SHARED_MB}MB
effective_cache_size = ${EFFECTIVE_MB}MB
work_mem = ${WORK_MB}MB
maintenance_work_mem = ${MAINT_MB}MB

# --- اتصال‌ها (چند instance پشت nginx) ---
max_connections = ${MAX_CONN}
superuser_reserved_connections = 5
# اتصال بی‌کار داخل تراکنش را نبند تا pool را قفل نکند
idle_in_transaction_session_timeout = 60s

# --- دیسک SSD/NVMe ---
random_page_cost = 1.1
seq_page_cost = 1.0
effective_io_concurrency = 200

# --- WAL و checkpoint ---
wal_compression = on
checkpoint_timeout = 15min
checkpoint_completion_target = 0.9
max_wal_size = ${MAX_WAL}
min_wal_size = ${MIN_WAL}

# --- autovacuum (جدول‌های بزرگ: vehicles، analytics_events) ---
autovacuum_naptime = 30s
autovacuum_vacuum_scale_factor = 0.05
autovacuum_analyze_scale_factor = 0.02
autovacuum_vacuum_cost_delay = 2ms

# --- لاگ کوئری‌های کند ---
log_min_duration_statement = 500ms
log_autovacuum_min_duration = 5s
log_checkpoints = on
log_lock_waits = on
EOF
)"

if [ "$PRINT_ONLY" -eq 1 ]; then
  printf '%s\n' "$CONF_BODY"
  exit 0
fi

[ "$(id -u)" -eq 0 ] || die "این اسکریپت را با sudo اجرا کنید."

PG_DIR="$(ls -d /etc/postgresql/*/main 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$PG_DIR" ] || die "پوشه‌ی کانفیگ PostgreSQL پیدا نشد (/etc/postgresql/<ver>/main). اگر دیتابیس روی سرور دیگری است، همان سرور را تنظیم کنید."
mkdir -p "$PG_DIR/conf.d"
TARGET="$PG_DIR/conf.d/garage-tuning.conf"
PREV=""
[ -f "$TARGET" ] && PREV="$(grep -E '^(shared_buffers|max_connections|work_mem) ' "$TARGET" || true)"

printf '%s\n' "$CONF_BODY" > "$TARGET"
chown postgres:postgres "$TARGET"
chmod 644 "$TARGET"
log "نوشته شد: $TARGET"

if ! pg_isready -q 2>/dev/null; then
  log "PostgreSQL در حال اجرا نیست؛ تنظیمات در بوت بعدی اعمال می‌شود."
  exit 0
fi

CURRENT="$(su -s /bin/sh postgres -c "psql -tAc \"SELECT name || ' = ' || setting || coalesce(unit,'') FROM pg_settings WHERE name IN ('shared_buffers','max_connections','work_mem')\"" 2>/dev/null || true)"
WANT="shared_buffers = $(awk '/^shared_buffers/ {print $3}' "$TARGET")
max_connections = $(awk '/^max_connections/ {print $3}' "$TARGET")
work_mem = $(awk '/^work_mem/ {print $3}' "$TARGET")"

if [ "$(printf '%s' "$CURRENT" | tr -d ' ' | sort)" = "$(printf '%s' "$WANT" | tr -d ' ' | sort)" ]; then
  systemctl reload postgresql || true
  log "تنظیمات از قبل اعمال شده بود؛ فقط reload شد."
  exit 0
fi

# shared_buffers/max_connections فقط با restart اعمال می‌شوند
systemctl restart postgresql
for _ in $(seq 1 30); do pg_isready -q && break; sleep 1; done
pg_isready -q || die "PostgreSQL بعد از restart بالا نیامد — لاگ: journalctl -u postgresql -n 50"

APPLIED="$(su -s /bin/sh postgres -c "psql -tAc \"SELECT name || ' = ' || setting || coalesce(unit,'') FROM pg_settings WHERE name IN ('shared_buffers','max_connections','work_mem','effective_cache_size','random_page_cost')\"" 2>/dev/null || true)"
log "تنظیمات فعلی دیتابیس:"
printf '%s\n' "$APPLIED" | sed 's/^/      /'
