#!/usr/bin/env bash
# ============================================================================
#  Garage - full server backup for migration
#
#  Run on the OLD server:
#      sudo bash deploy/backup-server.sh
#
#  What it backs up:
#    1. Database: PostgreSQL (pg_dump) when DATABASE_URL is set, otherwise the
#       local JSON store (.data/db.json and related files)
#    2. Uploaded files (.data/uploads)
#    3. Image cache (.data/img-cache)  [optional, see --include-img-cache]
#    4. Secrets and config (.env.local)
#    5. Project source (without node_modules, .next, .git)  [optional]
#    6. manifest.json with metadata
#
#  Result: a single .tar.gz you copy to the new server.
#
#  Options:
#      --output DIR            where to write the archive (default: /var/backups/garage-migration)
#      --include-img-cache     include .data/img-cache (can be large; regenerable)
#      --no-code               skip project source (you will git clone on the new server)
#      --db-only               backup only the database
#      --uploads-only          backup only uploaded files
#      -h, --help              show this help
# ============================================================================
set -Eeuo pipefail

OUTPUT_DIR="/var/backups/garage-migration"
INCLUDE_IMG_CACHE=0
INCLUDE_CODE=1
DB_ONLY=0
UPLOADS_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --output)            OUTPUT_DIR="${2:-}"; shift 2 ;;
    --include-img-cache) INCLUDE_IMG_CACHE=1; shift ;;
    --no-code)           INCLUDE_CODE=0; shift ;;
    --db-only)           DB_ONLY=1; shift ;;
    --uploads-only)      UPLOADS_ONLY=1; shift ;;
    -h|--help)           sed -n '2,40p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "[error] Unknown option: $1" >&2; exit 1 ;;
  esac
done

# ---------- helpers ----------
C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
log()  { printf '%s[backup]%s %s\n' "$C_OK"   "$C_OFF" "$*"; }
warn() { printf '%s[warning]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[error]%s %s\n'   "$C_ERR"  "$C_OFF" "$*" >&2; exit 1; }
step() { CURRENT_STEP="$*"; printf '\n%s──── %s %s────%s\n' "$C_DIM" "$*" "" "$C_OFF"; }

# percent-decode a URL component (e.g. %%40 -> @). No node needed.
urldecode() { printf '%b' "$(printf '%s' "$1" | sed -E 's/%([0-9a-fA-F]{2})/\\x\1/g')"; }

# Parse DATABASE_URL with pure bash. Sets: DB_USER DB_PASS DB_HOST DB_PORT DB_NAME
parse_database_url() {
  local rest="$1" userinfo="" hostport="" path=""
  DB_USER=""; DB_PASS=""; DB_HOST="127.0.0.1"; DB_PORT="5432"; DB_NAME=""
  rest="${rest#*://}"
  if [[ "$rest" == *@* ]]; then
    userinfo="${rest%@*}"
    rest="${rest##*@}"
  fi
  if [[ "$userinfo" == *:* ]]; then
    DB_USER="$(urldecode "${userinfo%%:*}")"
    DB_PASS="$(urldecode "${userinfo#*:}")"
  else
    DB_USER="$(urldecode "$userinfo")"
  fi
  hostport="${rest%%/*}"
  if [[ "$rest" == */* ]]; then path="${rest#*/}"; fi
  path="${path%%\?*}"
  DB_NAME="$path"
  if [[ "$hostport" == \[*\]:* ]]; then
    DB_HOST="${hostport%%]:*}]"
    DB_PORT="${hostport##*]:}"
  elif [[ "$hostport" == *:* ]]; then
    DB_HOST="${hostport%%:*}"
    DB_PORT="${hostport##*:}"
  else
    DB_HOST="$hostport"
  fi
  [ -n "$DB_HOST" ] || DB_HOST="127.0.0.1"
  [ -n "$DB_PORT" ] || DB_PORT="5432"
}

CURRENT_STEP="startup"
on_error() {
  printf '\n%s[error]%s Backup FAILED during step: %s (line %s)\n' "$C_ERR" "$C_OFF" "$CURRENT_STEP" "$1" >&2
  printf '%s[error]%s See the messages above for the reason. The staging folder is kept at: %s\n' "$C_ERR" "$C_OFF" "${STAGE_DIR:-<not created>}" >&2
  exit 1
}
trap 'on_error $LINENO' ERR

# ---------- 0) locate project ----------
step "[1/7] Locating project directory"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ]; then
  APP_DIR="$SCRIPT_DIR"
elif [ -f "$SCRIPT_DIR/../package.json" ]; then
  APP_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
else
  die "package.json not found. Put this script in the project root or in the deploy/ folder."
fi
ENV_FILE="$APP_DIR/.env.local"
log "App directory : $APP_DIR"
log "Env file      : $ENV_FILE"

STAGE_DIR="$(mktemp -d /tmp/garage-backup.XXXXXX)"
trap 'rm -rf "$STAGE_DIR"' EXIT
# keep stage on error for debugging: override trap above
trap 'on_error $LINENO' ERR

mkdir -p "$STAGE_DIR/db" "$STAGE_DIR/data" "$STAGE_DIR/code"

# ---------- 1) read env ----------
step "[2/7] Reading configuration"
DATABASE_URL=""
if [ -f "$ENV_FILE" ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
fi
if [ -n "$DATABASE_URL" ]; then
  log "Mode          : PostgreSQL"
  log "DATABASE_URL  : $(printf '%s' "$DATABASE_URL" | sed -E 's#(//[^:]+:)[^@]+@#\1***@#')"
else
  log "Mode          : local JSON store (.data/db.json)"
fi

# ---------- 2) database backup ----------
if [ "$UPLOADS_ONLY" -eq 0 ]; then
  step "[3/7] Backing up database"
  if [ -n "$DATABASE_URL" ]; then
    command -v pg_dump >/dev/null 2>&1 || die "pg_dump not found. Install postgresql-client: sudo apt-get install -y postgresql-client"
    # parse url (pure bash, no external tools)
    parse_database_url "$DATABASE_URL"
    [ -n "$DB_NAME" ] || die "Could not parse database name from DATABASE_URL."
    log "Dumping database '$DB_NAME' from $DB_HOST:$DB_PORT ..."
    PGPASSWORD="$DB_PASS" pg_dump \
      --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$DB_NAME" \
      --no-owner --no-privileges --clean --if-exists \
      --file="$STAGE_DIR/db/database.sql"
    gzip -9 "$STAGE_DIR/db/database.sql"
    log "Database dump : $STAGE_DIR/db/database.sql.gz"
  else
    # JSON store
    if [ -f "$APP_DIR/.data/db.json" ]; then
      cp -a "$APP_DIR/.data/db.json" "$STAGE_DIR/db/db.json"
      log "Copied .data/db.json"
    else
      warn "No .data/db.json found (fresh install?). Skipping."
    fi
    # copy other small state files if present
    for f in ck.txt er.json era.json fc.json; do
      [ -f "$APP_DIR/.data/$f" ] && cp -a "$APP_DIR/.data/$f" "$STAGE_DIR/db/" || true
    done
  fi
fi

# ---------- 3) uploads ----------
if [ "$DB_ONLY" -eq 0 ]; then
  step "[4/7] Backing up uploaded files"
  if [ -d "$APP_DIR/.data/uploads" ]; then
    mkdir -p "$STAGE_DIR/data/uploads"
    cp -a "$APP_DIR/.data/uploads/." "$STAGE_DIR/data/uploads/"
    UPLOAD_COUNT="$(find "$STAGE_DIR/data/uploads" -type f | wc -l)"
    log "Uploaded files: $UPLOAD_COUNT"
  else
    warn "No .data/uploads directory. Skipping."
  fi

  if [ "$INCLUDE_IMG_CACHE" -eq 1 ] && [ -d "$APP_DIR/.data/img-cache" ]; then
    mkdir -p "$STAGE_DIR/data/img-cache"
    cp -a "$APP_DIR/.data/img-cache/." "$STAGE_DIR/data/img-cache/"
    log "Image cache   : $(find "$STAGE_DIR/data/img-cache" -type f | wc -l) files"
  fi
fi

# ---------- 4) env ----------
if [ "$DB_ONLY" -eq 0 ] && [ "$UPLOADS_ONLY" -eq 0 ]; then
  step "[5/7] Backing up secrets and config"
  if [ -f "$ENV_FILE" ]; then
    cp -a "$ENV_FILE" "$STAGE_DIR/.env.local"
    chmod 600 "$STAGE_DIR/.env.local"
    log "Copied .env.local (secrets included)"
  else
    warn "No .env.local found."
  fi
fi

# ---------- 5) code ----------
if [ "$DB_ONLY" -eq 0 ] && [ "$UPLOADS_ONLY" -eq 0 ] && [ "$INCLUDE_CODE" -eq 1 ]; then
  step "[6/7] Backing up project source"
  # copy source excluding heavy/generated dirs (tar is available everywhere; rsync may not be)
  tar -C "$APP_DIR" \
    --exclude='node_modules' --exclude='.next' --exclude='.git' \
    --exclude='.data/uploads' --exclude='.data/img-cache' \
    --exclude='*.log' --exclude='graphify-out' \
    -cf - . | tar -C "$STAGE_DIR/code" -xf -
  log "Source copied (node_modules/.next/.git excluded)."
fi

# ---------- 6) manifest ----------
step "[7/7] Writing manifest and creating archive"
cat > "$STAGE_DIR/manifest.json" <<EOF
{
  "created_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "app_dir": "$APP_DIR",
  "db_mode": "$([ -n "$DATABASE_URL" ] && echo postgres || echo json)",
  "include_img_cache": $INCLUDE_IMG_CACHE,
  "include_code": $INCLUDE_CODE,
  "db_only": $DB_ONLY,
  "uploads_only": $UPLOADS_ONLY
}
EOF

mkdir -p "$OUTPUT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$OUTPUT_DIR/garage-migrate-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$STAGE_DIR" .
chmod 600 "$ARCHIVE"

# remove trap so stage cleanup happens
trap - EXIT
rm -rf "$STAGE_DIR"

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
log "Archive created : $ARCHIVE"
log "Archive size    : $SIZE"

printf '\n%s========================================%s\n' "$C_OK" "$C_OFF"
printf '  BACKUP COMPLETE\n'
printf '  File : %s\n' "$ARCHIVE"
printf '%s========================================%s\n' "$C_OK" "$C_OFF"
printf '\nNext steps:\n'
printf '  1. Copy the archive to the new server, for example:\n'
printf '       scp %s root@NEW_SERVER_IP:/root/\n' "$ARCHIVE"
printf '  2. On the new server run:\n'
printf '       sudo bash deploy/restore-server.sh --archive /root/$(basename %s)\n' "$ARCHIVE"
printf '     (or extract manually and run install-ubuntu24.sh)\n'
printf '  3. Check the restore guide printed at the end of restore-server.sh.\n\n'
