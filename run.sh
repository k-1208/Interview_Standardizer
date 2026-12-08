#!/usr/bin/env bash
# One-command setup for the full stack (Postgres, Redis, migrations, API,
# workers, frontend) plus the Plaksha seed data and the NoPaperForms
# applicant sync (first sync on a fresh setup, then every 3 hours on the worker).
#
#   ./run.sh                    set up .env.docker, build, start, migrate, seed, sync
#   ./run.sh seed [--reset-passwords]   re-run only the Plaksha seed
#   ./run.sh sync               sync applicants from NoPaperForms now
#   ./run.sh status | logs | down
#
# Safe to run repeatedly: existing values in .env.docker are never overwritten,
# migrations only apply what is new, and the seed only adds what is missing.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

ENV_FILE=".env.docker"
ENV_EXAMPLE=".env.docker.example"
BACKEND_ENV="backend/.env"
# Keys that may be copied from backend/.env when empty in .env.docker.
# DATABASE_URL / DIRECT_URL / REDIS_URL are deliberately excluded so Docker
# always uses its own bundled Postgres and Redis.
IMPORTABLE_KEYS=(GEMINI_API_KEY GEMINI_MODEL GEMINI_EVALUATION_MODEL GROQ_API_KEY RECALL_API_KEY
  AWS_ACCESS_KEY AWS_SECRET_KEY S3_BUCKET SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM_EMAIL
  NOPAPERFORMS_ACCESS_KEY NOPAPERFORMS_SECRET_KEY NOPAPERFORMS_FORM_ID NOPAPERFORMS_WORKSPACE_SLUG
  NOPAPERFORMS_SYNC_CRON NOPAPERFORMS_SYNC_TZ)
REQUIRED_KEYS=(JWT_SECRET AWS_ACCESS_KEY AWS_SECRET_KEY)
RECOMMENDED_KEYS=(GEMINI_API_KEY S3_BUCKET SETTINGS_ENCRYPTION_KEY SMTP_USER SMTP_PASS)
WAIT_SECONDS=300

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m ✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m !\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m ✗\033[0m %s\n' "$*" >&2; exit 1; }

dc() { docker compose --env-file "$ENV_FILE" "$@"; }

# Value of KEY in FILE (last uncommented assignment), or empty.
get_env() {
  local file=$1 key=$2
  [[ -f $file ]] || return 0
  K="$key" awk 'BEGIN { k = ENVIRON["K"] "=" }
    index($0, k) == 1 { v = substr($0, length(k) + 1) } END { print v }' "$file"
}

# Set KEY=VALUE in FILE: replace the existing line or append one.
# Values are passed through the environment so no characters need escaping.
set_env() {
  local file=$1 key=$2 value=$3 tmp
  tmp="$(mktemp)"
  K="$key" V="$value" awk 'BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"]; done = 0 }
    index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }' "$file" > "$tmp"
  cat "$tmp" > "$file" && rm -f "$tmp"
}

random_hex() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex 32
  else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}

check_docker() {
  command -v docker >/dev/null 2>&1 || die "Docker is not installed: https://docs.docker.com/get-docker/"
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (docker compose ...)."
  docker info >/dev/null 2>&1 || die "Docker daemon is not running (or this user can't access it)."
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) is running"
}

prepare_env() {
  info "Preparing $ENV_FILE"
  if [[ ! -f $ENV_FILE ]]; then
    cp "$ENV_EXAMPLE" "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    ok "Created $ENV_FILE from $ENV_EXAMPLE"
  fi

  # Secrets: generate only when missing or still a placeholder.
  local jwt; jwt="$(get_env "$ENV_FILE" JWT_SECRET)"
  if [[ -z $jwt || ${#jwt} -lt 32 || $jwt == change-me* || $jwt == *"<"* ]]; then
    set_env "$ENV_FILE" JWT_SECRET "$(random_hex)"
    ok "Generated JWT_SECRET"
  fi
  if [[ -z "$(get_env "$ENV_FILE" SETTINGS_ENCRYPTION_KEY)" ]]; then
    set_env "$ENV_FILE" SETTINGS_ENCRYPTION_KEY "$(random_hex)"
    ok "Generated SETTINGS_ENCRYPTION_KEY (back up $ENV_FILE; changing it later breaks saved API keys)"
  fi

  # Fill empty provider/AWS/SMTP keys from backend/.env when available.
  if [[ -f $BACKEND_ENV ]]; then
    local key value imported=()
    for key in "${IMPORTABLE_KEYS[@]}"; do
      [[ -n "$(get_env "$ENV_FILE" "$key")" ]] && continue
      value="$(get_env "$BACKEND_ENV" "$key")"
      [[ -z $value || $value == *"<"* ]] && continue
      set_env "$ENV_FILE" "$key" "$value"
      imported+=("$key")
    done
    ((${#imported[@]})) && ok "Copied from $BACKEND_ENV: ${imported[*]}"
  fi

  # S3 rejects requests sent to the wrong region; ask S3 where the bucket lives.
  local bucket region current
  bucket="$(get_env "$ENV_FILE" S3_BUCKET)"
  if [[ -n $bucket ]] && command -v curl >/dev/null 2>&1; then
    region="$(curl -sI --max-time 10 "https://$bucket.s3.amazonaws.com" \
      | awk 'tolower($1) == "x-amz-bucket-region:" { gsub(/\r/, "", $2); print $2 }' || true)"
    current="$(get_env "$ENV_FILE" AWS_REGION)"
    if [[ -n $region && $region != "$current" ]]; then
      set_env "$ENV_FILE" AWS_REGION "$region"
      ok "Set AWS_REGION=$region (bucket $bucket lives there; was '${current:-unset}')"
    fi
  fi

  local missing=()
  for key in "${REQUIRED_KEYS[@]}"; do
    [[ -z "$(get_env "$ENV_FILE" "$key")" ]] && missing+=("$key")
  done
  ((${#missing[@]} == 0)) || die "Set these in $ENV_FILE, then re-run: ${missing[*]}"

  for key in "${RECOMMENDED_KEYS[@]}"; do
    [[ -z "$(get_env "$ENV_FILE" "$key")" ]] && warn "$key is empty (related features won't work)"
  done
  ok "$ENV_FILE is ready"
}

host_port() { # "127.0.0.1:3000" or "3000" -> 3000
  local v=${1:-$2}; echo "${v##*:}"
}

wait_for_backend() {
  info "Waiting for the API to become healthy"
  local id status deadline=$((SECONDS + WAIT_SECONDS))
  while ((SECONDS < deadline)); do
    id="$(dc ps -q backend 2>/dev/null || true)"
    if [[ -n $id ]]; then
      status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || true)"
      [[ $status == healthy ]] && { ok "API is healthy"; return 0; }
      [[ $status == exited || $status == dead ]] && break
    fi
    sleep 3
  done
  dc logs --tail 40 migrate backend || true
  die "API did not become healthy (see logs above)."
}

wait_for_frontend() {
  local port; port="$(host_port "$(get_env "$ENV_FILE" FRONTEND_PORT)" 3000)"
  info "Waiting for the frontend on port $port"
  local deadline=$((SECONDS + WAIT_SECONDS))
  while ((SECONDS < deadline)); do
    curl -fsS -o /dev/null "http://127.0.0.1:$port" 2>/dev/null && { ok "Frontend is up"; return 0; }
    sleep 3
  done
  dc logs --tail 40 frontend || true
  die "Frontend did not respond (see logs above)."
}

run_seed() {
  info "Seeding the Plaksha organisation"
  dc exec -T backend node dist/src/scripts/seedPlaksha.js "$@"
}

# Applicant sync from NoPaperForms. The worker runs the import and its 3-hourly
# schedule; this only starts a sync (or, with --if-never-synced, the first one).
sync_enabled() {
  [[ -n "$(get_env "$ENV_FILE" NOPAPERFORMS_ACCESS_KEY)" && -n "$(get_env "$ENV_FILE" NOPAPERFORMS_SECRET_KEY)" &&
     -n "$(get_env "$ENV_FILE" NOPAPERFORMS_WORKSPACE_SLUG)" ]]
}

run_sync() {
  if ! sync_enabled; then
    warn "Applicant sync is off: set NOPAPERFORMS_ACCESS_KEY, NOPAPERFORMS_SECRET_KEY and NOPAPERFORMS_WORKSPACE_SLUG in $ENV_FILE"
    return 0
  fi
  info "Applicant sync (NoPaperForms)"
  dc exec -T backend node dist/src/scripts/syncApplicants.js "$@" | grep -v 'injected env' || warn "Could not start the applicant sync (see ./run.sh logs worker)"
}

sync_status() {
  sync_enabled || { echo "  Applicant sync : off (NOPAPERFORMS_* keys not set)"; return 0; }
  dc exec -T backend node dist/src/scripts/syncApplicants.js --status 2>/dev/null | grep -v 'injected env' | sed 's/^/  /' || true
}

summary() {
  local frontend_url backend_url
  frontend_url="$(get_env "$ENV_FILE" FRONTEND_URL)"
  backend_url="$(get_env "$ENV_FILE" NEXT_PUBLIC_BACKEND_URL)"
  cat <<EOF

$(ok "Everything is running")
  App      : ${frontend_url:-http://localhost:3000}
  API      : ${backend_url:-http://localhost:4000}  (health: /ready)

  Logins (workspace "Plaksha"):
    umair.rashid@plaksha.edu.in      super_admin (owner)
    kunal.gupta.ug23@plaksha.edu.in  admin
  Initial passwords are set by the seed (or SEED_*_PASSWORD in $ENV_FILE).
  Change them after first login.

  Applicant sync (NoPaperForms):
$(sync_status)

  ./run.sh sync | status | logs | down
EOF
}

cmd=${1:-up}
case $cmd in
  up)
    check_docker
    prepare_env
    info "Building and starting containers (first build takes a few minutes)"
    dc up -d --build
    wait_for_backend
    run_seed
    run_sync --if-never-synced
    wait_for_frontend
    summary
    ;;
  seed)
    shift
    check_docker
    [[ -f $ENV_FILE ]] || die "$ENV_FILE not found; run ./run.sh first."
    run_seed "$@"
    ;;
  sync)
    check_docker
    [[ -f $ENV_FILE ]] || die "$ENV_FILE not found; run ./run.sh first."
    run_sync
    ;;
  status) dc ps -a; echo; sync_status ;;
  logs)   shift; dc logs -f --tail 100 "$@" ;;
  down)   dc down; ok "Stopped (data volumes kept; 'docker compose --env-file $ENV_FILE down -v' deletes them)" ;;
  -h|--help|help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) die "Unknown command '$cmd'. Use: up | seed | sync | status | logs | down" ;;
esac
