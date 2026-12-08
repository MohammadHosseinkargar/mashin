#!/usr/bin/env bash
# ============================================================================
#  Garage - restore a migration backup on a NEW server
#
#  Run on the NEW server:
#      sudo bash deploy/restore-server.sh --archive /path/to/garage-migrate-*.tar.gz
#
#  What it does:
#    1. Extracts the archive
#    2. Restores project source to APP_DIR (default /var/www/garage)
#    3. Restores .env.local (secrets)
#    4. Restores uploaded files
#    5. Restores the database (PostgreSQL or JSON store)
#    6. Runs deploy/install-ubuntu24.sh to set up Node/nginx/systemd/SSL/build
#    7. Prints a final guide
#
#  Options:
#      --archive PATH          path to the backup .tar.gz (required)
#      --app-dir DIR           where to put the project (default: /var/www/garage)
#      --domain DOMAIN         site domain (default: read from .env.local)
#      --email EMAIL           Let's Encrypt email (default: admin@DOMAIN)
#      --skip-install          only restore data; do NOT run install-ubuntu24.sh
#      --skip-db               skip database restore
#      --skip-uploads          skip uploads restore
#      --no-ssl                skip Let's Encrypt (HTTP only)
#      -y, --yes               never prompt (passed to install)
#      -h, --help              show this help
# ============================================================================
set -Eeuo pipefail

ARCHIVE=""
APP_DIR="/var/www/garage"
DOMAIN=""
LE_EMAIL=""
SKIP_INSTALL=0
SKIP_DB=0
SKIP_UPLOADS=0
SKIP_SSL=0
ASSUME_YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --archive)      ARCHIVE="${2:-}"; shift 2 ;;
    --app-dir)      APP_DIR="${2:-}"; shift 2 ;;
    --domain)       DOMAIN="${2:-}"; shift 2 ;;
    --email)        LE_EMAIL="${2:-}"; shift 2 ;;
    --skip-install) SKIP_INSTALL=1; shift ;;
    --skip-db)      SKIP_DB=1; shift ;;
    --skip-uploads) SKIP_UPLOADS=1; shift ;;
    --no-ssl)       SKIP_SSL=1; shift ;;
    -y|--yes)       ASSUME_YES=1; shift ;;
    -h|--help)      sed -n '2,46p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "[error] Unknown option: $1" >&2; exit 1 ;;
  esac
done

# ---------- helpers ----------
C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
log()  { printf '%s[restore]%s %s\n' "$C_OK"   "$C_OFF" "$*"; }
warn() { printf '%s[warning]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[error]%s %s\n'   "$C_ERR"  "$C_OFF" "$*" >&2; exit 1; }
step() { CURRENT_STEP="$*"; printf '\n%s──── %s %s────%s\n' "$C_DIM" "$*" "" "$C_OFF"; }

# percent-decode a URL component (e.g. %%40 -> @). No node needed.
urldecode() { printf '%b' "$(printf '%s' "$1" | sed -E 's/%([0-9a-fA-F]{2})/\\x\1/g')"; }

# Parse DATABASE_URL with pure bash (works before Node is installed).
# Sets: DB_USER DB_PASS DB_HOST DB_PORT DB_NAME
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
WORK_DIR=""
on_error() {
  printf '\n%s[error]%s Restore FAILED during step: %s (line %s)\n' "$C_ERR" "$C_OFF" "$CURRENT_STEP" "$1" >&2
  [ -n "$WORK_DIR" ] && printf '%s[error]%s Staging folder kept at: %s\n' "$C_ERR" "$C_OFF" "$WORK_DIR" >&2
  exit 1
}
trap 'on_error $LINENO' ERR

[ "$(id -u)" -eq 0 ] || die "Run this script with sudo:  sudo bash deploy/restore-server.sh ..."
[ -n "$ARCHIVE" ] || die "--archive is required. Example: sudo bash deploy/restore-server.sh --archive /root/garage-migrate-20250101-120000.tar.gz"
[ -f "$ARCHIVE" ] || die "Archive not found: $ARCHIVE"

# ---------- 1) extract ----------
step "[1/8] Extracting archive"
WORK_DIR="$(mktemp -d /tmp/garage-restore.XXXXXX)"
tar -xzf "$ARCHIVE" -C "$WORK_DIR"
[ -f "$WORK_DIR/manifest.json" ] || die "manifest.json missing in archive; is this a garage backup?"
log "Extracted to : $WORK_DIR"
cat "$WORK_DIR/manifest.json"
# read db_mode with sed so this works before Node is installed
DB_MODE="$(sed -n 's/.*"db_mode"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$WORK_DIR/manifest.json" | head -n 1)"
if [ -z "$DB_MODE" ]; then
  if [ -f "$WORK_DIR/db/database.sql.gz" ] || [ -f "$WORK_DIR/db/database.sql" ]; then
    DB_MODE="postgres"
  elif [ -f "$WORK_DIR/db/db.json" ]; then
    DB_MODE="json"
  fi
fi
[ -n "$DB_MODE" ] || DB_MODE="json"
log "DB mode      : $DB_MODE"

# ---------- 2) restore code ----------
step "[2/8] Restoring project source"
mkdir -p "$APP_DIR"
if [ -d "$WORK_DIR/code" ] && [ "$(ls -A "$WORK_DIR/code" 2>/dev/null)" ]; then
  (cd "$WORK_DIR/code" && tar -cf - .) | (cd "$APP_DIR" && tar -xf -)
  log "Source restored to $APP_DIR"
else
  warn "No code in archive. Expecting project already present at $APP_DIR."
  [ -f "$APP_DIR/package.json" ] || die "No package.json at $APP_DIR. Re-run backup with code included, or git clone first."
fi
[ -f "$APP_DIR/package.json" ] || die "package.json not found in $APP_DIR."

# ---------- 3) restore env ----------
step "[3/8] Restoring .env.local (secrets)"
ENV_FILE="$APP_DIR/.env.local"
if [ -f "$WORK_DIR/.env.local" ]; then
  cp -a "$WORK_DIR/.env.local" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "Restored .env.local"
else
  warn "No .env.local in archive."
fi

# read values from restored env (fallback to args)
env_get() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true; }
DATABASE_URL="$(env_get DATABASE_URL)"
ADMIN_USER="$(env_get ADMIN_USERNAME)"; [ -n "$ADMIN_USER" ] || ADMIN_USER="admin"
ADMIN_PASS="$(env_get ADMIN_PASSWORD)"
AUTH_SECRET="$(env_get AUTH_SECRET)"
if [ -z "$DOMAIN" ]; then
  SITE_URL="$(env_get NEXT_PUBLIC_SITE_URL)"
  DOMAIN="$(printf '%s' "$SITE_URL" | sed -E 's#^https?://##; s#/.*$##')"
fi
case "$DOMAIN" in localhost*|127.*|0.0.0.0*|"") DOMAIN="" ;; esac
[ -n "$LE_EMAIL" ] || LE_EMAIL="admin@${DOMAIN:-example.com}"

# parse DB url
DB_IS_LOCAL=0
DB_USER=""; DB_PASS=""; DB_HOST=""; DB_PORT="5432"; DB_NAME=""
if [ -n "$DATABASE_URL" ]; then
  parse_database_url "$DATABASE_URL"
  [ -n "$DB_NAME" ] || die "Could not read the database name from DATABASE_URL in .env.local"
  log "Database     : $DB_NAME on $DB_HOST:$DB_PORT (user: $DB_USER)"
  case "$DB_HOST" in 127.0.0.1|localhost|::1) DB_IS_LOCAL=1 ;; esac
fi

# ---------- 4) restore uploads ----------
if [ "$SKIP_UPLOADS" -eq 0 ]; then
  step "[4/8] Restoring uploaded files"
  if [ -d "$WORK_DIR/data/uploads" ]; then
    mkdir -p "$APP_DIR/.data/uploads"
    cp -a "$WORK_DIR/data/uploads/." "$APP_DIR/.data/uploads/"
    log "Uploads restored: $(find "$APP_DIR/.data/uploads" -type f | wc -l) files"
  else
    warn "No uploads in archive."
  fi
  if [ -d "$WORK_DIR/data/img-cache" ]; then
    mkdir -p "$APP_DIR/.data/img-cache"
    cp -a "$WORK_DIR/data/img-cache/." "$APP_DIR/.data/img-cache/"
    log "Image cache restored."
  fi
else
  log "Skipping uploads (--skip-uploads)."
fi

# ---------- 5) restore database ----------
if [ "$SKIP_DB" -eq 0 ]; then
  if [ "$DB_MODE" = "postgres" ] && [ -n "$DATABASE_URL" ]; then
    if [ "$DB_IS_LOCAL" -eq 1 ]; then
      step "[5/8] Restoring PostgreSQL database (local)"
      command -v psql >/dev/null 2>&1 || { apt-get update -y >/dev/null 2>&1; apt-get install -y --no-install-recommends postgresql postgresql-contrib >/dev/null 2>&1; }
      systemctl enable --now postgresql
      # ensure role + db exist
      as_pg() {
        if command -v sudo >/dev/null 2>&1; then sudo -u postgres "$@"; else runuser -u postgres -- "$@"; fi
      }
      if [ "$(as_pg psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'")" != "1" ]; then
        as_pg psql -v ON_ERROR_STOP=1 -c "CREATE ROLE \"$DB_USER\" WITH LOGIN PASSWORD '$DB_PASS'" >/dev/null
        log "Created DB role: $DB_USER"
      else
        as_pg psql -v ON_ERROR_STOP=1 -c "ALTER ROLE \"$DB_USER\" WITH LOGIN PASSWORD '$DB_PASS'" >/dev/null
        log "Updated DB role password: $DB_USER"
      fi
      if [ "$(as_pg psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" = "1" ]; then
        # drop & recreate for clean restore
        as_pg dropdb --if-exists "$DB_NAME" >/dev/null 2>&1 || true
        log "Dropped existing database: $DB_NAME"
      fi
      as_pg createdb -O "$DB_USER" "$DB_NAME"
      log "Created database: $DB_NAME"
      as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL ON SCHEMA public TO \"$DB_USER\"" >/dev/null
      # restore dump
      if [ -f "$WORK_DIR/db/database.sql.gz" ]; then
        gunzip -c "$WORK_DIR/db/database.sql.gz" | as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" >/dev/null
        log "Database restored from dump."
      elif [ -f "$WORK_DIR/db/database.sql" ]; then
        as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -f "$WORK_DIR/db/database.sql" >/dev/null
        log "Database restored from dump."
      else
        die "No database dump found in archive."
      fi
      # make sure the app role can read/write the restored tables
      as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT USAGE ON SCHEMA public TO \"$DB_USER\"" >/dev/null
      as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO \"$DB_USER\"" >/dev/null
      as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO \"$DB_USER\"" >/dev/null
      as_pg psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO \"$DB_USER\"" >/dev/null
      log "Granted privileges to $DB_USER."
      # The dump is restored by the superuser, so every table belongs to postgres.
      # The app runs ALTER TABLE / CREATE INDEX at startup and needs to own them.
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
      log "Tables and sequences now owned by $DB_USER."
    else
      step "[5/8] PostgreSQL is external (host: $DB_HOST)"
      log "Skipping local restore; new server will use the same external database."
      log "Make sure the new server can reach $DB_HOST:$DB_PORT."
    fi
  elif [ "$DB_MODE" = "json" ]; then
    step "[5/8] Restoring JSON store"
    mkdir -p "$APP_DIR/.data"
    for f in "$WORK_DIR"/db/*; do
      [ -e "$f" ] || continue
      cp -a "$f" "$APP_DIR/.data/"
    done
    log "JSON store restored."
  else
    warn "Unknown DB mode '$DB_MODE'; skipping DB restore."
  fi
else
  log "Skipping database restore (--skip-db)."
fi

# ---------- 6) ownership ----------
step "[6/8] Fixing file ownership"
if id -u garage >/dev/null 2>&1; then
  chown -R garage:garage "$APP_DIR/.data" 2>/dev/null || true
  chown garage:garage "$ENV_FILE" 2>/dev/null || true
  chmod 600 "$ENV_FILE" 2>/dev/null || true
fi
log "Ownership fixed."

# ---------- 7) install ----------
if [ "$SKIP_INSTALL" -eq 0 ]; then
  step "[7/8] Running install-ubuntu24.sh (Node, nginx, systemd, build, SSL)"
  INSTALL_SCRIPT="$APP_DIR/deploy/install-ubuntu24.sh"
  [ -f "$INSTALL_SCRIPT" ] || die "install-ubuntu24.sh not found at $INSTALL_SCRIPT"
  chmod +x "$INSTALL_SCRIPT"

  INSTALL_ARGS=()
  [ "$ASSUME_YES" -eq 1 ] && INSTALL_ARGS+=("-y")
  [ -n "$DOMAIN" ] && INSTALL_ARGS+=("--domain" "$DOMAIN")
  [ -n "$LE_EMAIL" ] && [ "$LE_EMAIL" != "admin@example.com" ] && INSTALL_ARGS+=("--email" "$LE_EMAIL")
  [ -n "$ADMIN_USER" ] && INSTALL_ARGS+=("--admin-user" "$ADMIN_USER")
  [ -n "$ADMIN_PASS" ] && INSTALL_ARGS+=("--admin-pass" "$ADMIN_PASS")
  [ -n "$AUTH_SECRET" ] && [ "${#AUTH_SECRET}" -ge 32 ] && export AUTH_SECRET
  if [ -n "$DB_PASS" ]; then
    INSTALL_ARGS+=("--db-pass" "$DB_PASS")
  fi
  if [ "$SKIP_SSL" -eq 1 ] || [ -z "$DOMAIN" ]; then
    INSTALL_ARGS+=("--no-ssl")
  fi

  log "Running: bash $INSTALL_SCRIPT ${INSTALL_ARGS[*]}"
  bash "$INSTALL_SCRIPT" "${INSTALL_ARGS[@]}"
else
  log "Skipping install (--skip-install). Run it manually later:"
  log "  sudo bash $APP_DIR/deploy/install-ubuntu24.sh -y --domain $DOMAIN --db-pass '...'"
fi

# ---------- 8) final guide ----------
step "[8/8] Restore complete - printing guide"
printf '\n%s========================================%s\n' "$C_OK" "$C_OFF"
printf '  RESTORE COMPLETE\n'
printf '  App dir  : %s\n' "$APP_DIR"
printf '  Site URL : %s\n' "${DOMAIN:+https://$DOMAIN}"
printf '  DB mode  : %s\n' "$DB_MODE"
printf '%s========================================%s\n' "$C_OK" "$C_OFF"

printf '\n--- What was restored ---\n'
printf '  Code     : %s\n' "$APP_DIR"
printf '  Env      : %s/.env.local\n' "$APP_DIR"
printf '  Uploads  : %s/.data/uploads\n' "$APP_DIR"
printf '  Database : %s\n' "$([ "$SKIP_DB" -eq 0 ] && echo restored || echo skipped)"

printf '\n--- Useful commands (run as root) ---\n'
printf '  Check services   : systemctl status "garage*" --no-pager\n'
printf '  Restart all      : systemctl restart "garage*"\n'
printf '  View app logs    : journalctl -u "garage*" -n 50 --no-pager\n'
printf '  Follow logs      : journalctl -u garage -f\n'
printf '  Test HTTP        : curl -fsS http://127.0.0.1:3000/ && echo OK\n'
printf '  Nginx test       : nginx -t && systemctl reload nginx\n'
printf '  DB connect       : sudo -u postgres psql -d %s\n' "${DB_NAME:-garage}"
printf '  Daily backup     : /usr/local/bin/garage-backup.sh\n'

printf '\n--- If something is wrong ---\n'
printf '  1. App not answering : journalctl -u garage -n 60 --no-pager\n'
printf '  2. DB connection err : check .env.local DATABASE_URL and run: sudo -u postgres psql -d %s -c "\\\\dt"\n' "${DB_NAME:-garage}"
printf '  3. 502 from nginx    : systemctl status "garage*" ; nginx -t\n'
printf '  4. Missing uploads   : ls -la %s/.data/uploads | head\n' "$APP_DIR"
printf '  5. Re-run restore    : sudo bash %s/deploy/restore-server.sh --archive %s --skip-install (data only)\n' "$APP_DIR" "$ARCHIVE"
printf '     Full re-run       : sudo bash %s/deploy/restore-server.sh --archive %s\n\n' "$APP_DIR" "$ARCHIVE"

# cleanup
rm -rf "$WORK_DIR"
WORK_DIR=""
printf 'Staging folder cleaned up. Migration finished.\n'
