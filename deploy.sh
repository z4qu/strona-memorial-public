#!/usr/bin/env bash

set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-strona-memorial}"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
BUILD_CACHE_MAX_AGE="${BUILD_CACHE_MAX_AGE:-24h}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8082/}"
API_HEALTH_URL="${API_HEALTH_URL:-http://127.0.0.1:8082/push-api/vapid-public-key}"
LOCK_FILE="/tmp/${PROJECT_NAME}.deploy.lock"

log() {
  printf '\n[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

fail() {
  printf '\nBLAD: %s\n' "$*" >&2
  exit 1
}

on_error() {
  local exit_code=$?
  printf '\nDeploy przerwany (kod %s, linia %s).\n' "$exit_code" "$1" >&2
  docker compose ps 2>/dev/null || true
  exit "$exit_code"
}

trap 'on_error "$LINENO"' ERR

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Brak wymaganej komendy: $1"
}

wait_for_url() {
  local url=$1
  local label=$2
  local attempt

  for attempt in {1..30}; do
    if curl --fail --silent --show-error --max-time 5 "$url" >/dev/null 2>&1; then
      log "$label odpowiada poprawnie."
      return 0
    fi
    sleep 2
  done

  fail "$label nie odpowiada pod adresem $url"
}

update_from_git() {
  local branch=$1
  local remote_ref="origin/$branch"
  local local_commit
  local remote_commit
  local base_commit
  local commit_count

  log "Sprawdzam, czy GitHub ma nowsza wersje galezi $branch..."
  git fetch --prune origin

  git show-ref --verify --quiet "refs/remotes/$remote_ref" \
    || fail "Na GitHubie nie znaleziono galezi $branch."

  local_commit="$(git rev-parse HEAD)"
  remote_commit="$(git rev-parse "$remote_ref")"
  base_commit="$(git merge-base HEAD "$remote_ref")"

  if [[ "$local_commit" == "$remote_commit" ]]; then
    log "Brak nowych zmian na GitHubie. Przechodze do budowania obrazu."
    return 0
  fi

  if [[ "$local_commit" == "$base_commit" ]]; then
    commit_count="$(git rev-list --count "HEAD..$remote_ref")"
    log "GitHub ma $commit_count nowych commitow. Pobieram zmiany..."
    git merge --ff-only "$remote_ref"
    return 0
  fi

  if [[ "$remote_commit" == "$base_commit" ]]; then
    commit_count="$(git rev-list --count "$remote_ref..HEAD")"
    fail "Serwer ma $commit_count lokalnych commitow, ktorych nie ma na GitHubie. Przerywam deploy."
  fi

  fail "Historia galezi $branch na serwerze i GitHubie jest rozbiezna. Przerywam deploy."
}

require_command docker
require_command git
require_command curl

cd "$APP_DIR"

if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  flock -n 9 || fail "Inny deploy projektu $PROJECT_NAME jest juz uruchomiony."
fi

docker info >/dev/null 2>&1 || fail "Docker nie dziala albo ten uzytkownik nie ma do niego dostepu."
docker compose version >/dev/null 2>&1 || fail "Brak wtyczki Docker Compose v2."

[[ -d .git ]] || fail "$APP_DIR nie jest repozytorium Git."
[[ -f docker-compose.yml ]] || fail "Brak pliku docker-compose.yml."
[[ -f push-server/.env ]] || fail "Brak push-server/.env. Utworz go przed deployem."

if ! git diff --quiet --ignore-submodules -- || ! git diff --cached --quiet --ignore-submodules --; then
  fail "Repozytorium ma lokalne zmiany. Zapisz je lub cofnij przed deployem."
fi

BRANCH="$(git symbolic-ref --quiet --short HEAD)" || fail "Repozytorium jest w trybie detached HEAD."

update_from_git "$BRANCH"

log "Sprawdzam konfiguracje Compose..."
docker compose config --quiet

log "Buduje aktualne obrazy z najnowszymi obrazami bazowymi..."
docker compose build --pull

log "Uruchamiam nowa wersje stacka..."
docker compose up -d --remove-orphans

log "Sprawdzam stan kontenerow..."
EXPECTED_SERVICES="$(docker compose config --services | sort)"
RUNNING_SERVICES="$(docker compose ps --services --status running | sort)"

if [[ "$EXPECTED_SERVICES" != "$RUNNING_SERVICES" ]]; then
  docker compose ps
  fail "Nie wszystkie uslugi stacka sa uruchomione."
fi

wait_for_url "$HEALTH_URL" "Strona WWW"
wait_for_url "$API_HEALTH_URL" "Push API"

log "Usuwam nieuzywane, stare obrazy tylko projektu $PROJECT_NAME..."
docker image prune --force --filter "label=com.docker.compose.project=$PROJECT_NAME"

log "Usuwam nieuzywany cache buildow starszy niz $BUILD_CACHE_MAX_AGE..."
docker builder prune --force --filter "until=$BUILD_CACHE_MAX_AGE"

log "Deploy zakonczony pomyslnie."
docker compose ps
docker system df
