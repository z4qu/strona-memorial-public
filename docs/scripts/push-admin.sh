#!/usr/bin/env bash
# push-admin.sh — administracja push-serverem uruchomionym przez Docker Compose.
# Łączy się z kontenerem (port 3001 nie jest publikowany na zewnątrz), klucz API
# bierze ze zmiennej STATS_API_KEY ustawionej w kontenerze (push-server/.env).
#
# Użycie (z katalogu repozytorium z docker-compose.yml):
#   docs/scripts/push-admin.sh stats
#   docs/scripts/push-admin.sh test "Tytuł" "Treść"
#   docs/scripts/push-admin.sh test-team "Nazwa drużyny" ["Tytuł" "Treść"]
# Nazwę projektu Compose można ustawić przez COMPOSE_PROJECT_NAME.
set -Eeuo pipefail

cd "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"

# Wywołanie API wewnątrz kontenera (host nie potrzebuje Node ani curl).
# Argumenty: METHOD ścieżka [tytuł treść drużyna] — JSON budowany w kontenerze.
api() {
  docker compose exec -T push-server node -e '
    const [method, path, title, body, team] = process.argv.slice(1);
    const payload = path.startsWith("/test-push")
      ? JSON.stringify({ title: title || undefined, body: body || undefined, team: team || undefined })
      : undefined;
    fetch("http://127.0.0.1:3001" + path, {
      method,
      headers: { "X-Api-Key": process.env.STATS_API_KEY || "", "Content-Type": "application/json" },
      body: payload,
    }).then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); })
      .catch(e => { console.error(e.message); process.exit(1); });
  ' "$@"
}

case "${1:-}" in
  stats)     api GET /stats ;;
  test)      api POST /test-push "${2:-}" "${3:-}" ;;
  test-team) [[ -n "${2:-}" ]] || { echo "Podaj nazwę drużyny" >&2; exit 1; }
             api POST /test-push-team "${3:-}" "${4:-}" "$2" ;;
  *)         sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
