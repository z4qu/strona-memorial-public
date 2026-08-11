#!/bin/bash
# ============================================================
#  test.sh — Pełny test systemu memorial.z4quuu.com
#  Uruchom z serwera: bash /opt/memorial/docs/scripts/test.sh
# ============================================================

BASE="https://memorial.z4quuu.com"
API="$BASE/push-api"
LOCAL_API="http://localhost:3001"
PASS=0
FAIL=0

green()  { echo -e "\e[32m✅ $1\e[0m"; }
red()    { echo -e "\e[31m❌ $1\e[0m"; }
yellow() { echo -e "\e[33m⚠️  $1\e[0m"; }
header() { echo -e "\n\e[1;34m── $1 ──\e[0m"; }
pm2_status() {
  local app="${1:-push-server}"
  local status=""

  if command -v node >/dev/null 2>&1; then
    status=$(pm2 jlist 2>/dev/null | node -e "
const wanted = process.argv[1];
let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const apps = JSON.parse(raw || '[]');
    const app = apps.find(item => {
      const cwd = item.pm2_env && item.pm2_env.pm_cwd || '';
      const execPath = item.pm2_env && item.pm2_env.pm_exec_path || '';
      return item.name === wanted
        || cwd.includes('/opt/memorial/push-server')
        || execPath.includes('/opt/memorial/push-server/');
    });
    process.stdout.write(app && app.pm2_env ? app.pm2_env.status || '' : '');
  } catch (_) {}
});
" "$app")
  fi

  if [ -z "$status" ]; then
    status=$(pm2 describe "$app" 2>/dev/null | awk -F'│' 'tolower($0) ~ /status/ {gsub(/^[ \t]+|[ \t]+$/, "", $3); print $3; exit}')
  fi

  if [ -z "$status" ]; then
    status=$(pm2 list --no-color 2>/dev/null | awk '/push-server|memorial-push-server|server\.js/ && /online|stopped|errored/ {for (i=1;i<=NF;i++) if ($i ~ /online|stopped|errored/) {print $i; exit}}')
  fi

  printf "%s" "$status"
}

check() {
  local desc="$1"
  local expected="$2"
  local actual="$3"
  if echo "$actual" | grep -q "$expected"; then
    green "$desc"
    ((PASS++))
  else
    red "$desc (oczekiwano: '$expected', dostano: '$actual')"
    ((FAIL++))
  fi
}

check_http() {
  local desc="$1"
  local url="$2"
  local code
  code=$(curl -fsS -o /dev/null -w "%{http_code}" "$url" 2>/dev/null)
  if [ "$code" = "200" ]; then
    green "$desc → HTTP $code"
    ((PASS++))
  else
    red "$desc → HTTP $code (oczekiwano 200)"
    ((FAIL++))
  fi
}

# ── 1. PM2 ───────────────────────────────────────────────────
header "1. Status PM2"
STATUS=$(pm2_status push-server)
check "push-server działa (PM2)" "online" "$STATUS"

# Autostart po restarcie serwera (tylko check — nie włącza)
PM2_ENABLED=$(systemctl is-enabled pm2-root 2>/dev/null || systemctl is-enabled pm2-$(whoami) 2>/dev/null || echo "unknown")
if [ "$PM2_ENABLED" = "enabled" ]; then
  green "PM2 autostart po restarcie: enabled"
  ((PASS++))
else
  red "PM2 autostart po restarcie: $PM2_ENABLED (uruchom: pm2 startup && pm2 save)"
  ((FAIL++))
fi

NGINX_ENABLED=$(systemctl is-enabled nginx 2>/dev/null || echo "unknown")
if [ "$NGINX_ENABLED" = "enabled" ]; then
  green "nginx autostart po restarcie: enabled"
  ((PASS++))
else
  red "nginx autostart po restarcie: $NGINX_ENABLED (uruchom: systemctl enable nginx)"
  ((FAIL++))
fi

# ── 2. Push server lokalny ───────────────────────────────────
header "2. Push server — lokalny (port 3001)"
LOCAL=$(curl -s "$LOCAL_API/vapid-public-key" 2>/dev/null)
check "VAPID key lokalnie" '"key"' "$LOCAL"

SUBS=$(curl -s "$LOCAL_API/subscribers-count" 2>/dev/null)
check "subscribers-count lokalnie" '"count"' "$SUBS"
COUNT=$(echo "$SUBS" | grep -o '"count":[0-9]*' | grep -o '[0-9]*$')
yellow "Liczba subskrybentów: ${COUNT:-?}"

STATS_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env 2>/dev/null | cut -d= -f2-)
STATS=$(curl -s -H "x-api-key: $STATS_KEY" "$LOCAL_API/stats" 2>/dev/null)
check "stats endpoint" '"pwa_installs"' "$STATS"
INSTALLS=$(echo "$STATS" | grep -o '"pwa_installs":[0-9]*' | grep -o '[0-9]*$')
yellow "Instalacje PWA: ${INSTALLS:-0}"

# ── 3. nginx proxy + nagłówki bezpieczeństwa ─────────────────
header "3. nginx — proxy /push-api/ + security headers"
EXT=$(curl -s "$API/vapid-public-key" 2>/dev/null)
check "VAPID key przez nginx" '"key"' "$EXT"

HEADERS=$(curl -sI "$BASE/" 2>/dev/null)
check "X-Frame-Options obecny"        "x-frame-options"        "$(echo "$HEADERS" | tr '[:upper:]' '[:lower:]')"
check "X-Content-Type-Options obecny" "x-content-type-options" "$(echo "$HEADERS" | tr '[:upper:]' '[:lower:]')"
check "Referrer-Policy obecny"        "referrer-policy"        "$(echo "$HEADERS" | tr '[:upper:]' '[:lower:]')"

# ── 4. Pliki statyczne strony ─────────────────────────────────
header "4. Pliki statyczne strony"
check_http "index.html"        "$BASE/"
check_http "memorial-2027"     "$BASE/memorial-2027"
check_http "memorial-2026"     "$BASE/memorial-2026"
check_http "nav.js"            "$BASE/nav.js"
check_http "styles.css"        "$BASE/styles.css"
check_http "sw.js"             "$BASE/sw.js"
check_http "manifest.json"     "$BASE/manifest.json"

# Sprawdź wersję JS/CSS (cache busting)
PAGE=$(curl -sL "$BASE/" 2>/dev/null)
NAV_VER=$(echo "$PAGE" | grep -o 'nav\.js?v=[^"'"'"']*' | head -1)
CSS_VER=$(echo "$PAGE" | grep -o 'styles\.css?v=[^"'"'"']*' | head -1)
yellow "nav.js wersja:    ${NAV_VER:-nieznana}"
yellow "styles.css wersja: ${CSS_VER:-nieznana}"

# Sprawdź pliki lokalnie na dysku
header "4b. Pliki na dysku serwera"
WEB="/var/www/html/memorial"
for f in index.html home.html memorial-2027.html memorial-2026.html nav.js styles.css sw.js manifest.json; do
  if [ -f "$WEB/$f" ]; then
    SIZE=$(du -h "$WEB/$f" | cut -f1)
    MOD=$(date -r "$WEB/$f" '+%Y-%m-%d %H:%M')
    green "$f ($SIZE) — $MOD"
    ((PASS++))
  else
    red "$f — BRAK PLIKU!"
    ((FAIL++))
  fi
done

# ── 5. Assets ─────────────────────────────────────────────────
header "5. Assets"
check_http "icon-192.png"              "$BASE/assets/icons/icon-192.png"
check_http "icon-512.png"              "$BASE/assets/icons/icon-512.png"
check_http "logo-Klik-nml.webp"        "$BASE/assets/logos/logo-Klik-nml.webp"
check_http "logo-gmina-bratian.webp"   "$BASE/assets/logos/logo-gmina-bratian.webp"
check_http "logo-wicher.webp"          "$BASE/assets/logos/logo-wicher.webp"
check_http "logo-solectwo-gwizdziny.webp" "$BASE/assets/logos/logo-solectwo-gwizdziny.webp"
check_http "PDF regulamin"             "$BASE/assets/pdf/Regulamin-Turnieju-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf"
check_http "PDF zgoda"                 "$BASE/assets/pdf/Zgoda-Rodzica-Opiekuna-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf"
check_http "PDF formularz"             "$BASE/assets/pdf/Formularz-Zgloszeniowy-I-Memorial-2026.pdf"
check_http "PDF.js viewer"             "$BASE/assets/vendor/pdfjs/pdf.min.js"
check_http "PDF.js worker"             "$BASE/assets/vendor/pdfjs/pdf.worker.min.js"

# Sprawdź push-server
header "5b. Push server — pliki na dysku"
PUSH="/opt/memorial/push-server"
for f in server.js worker.js package.json .env; do
  if [ -f "$PUSH/$f" ]; then
    SIZE=$(du -h "$PUSH/$f" | cut -f1)
    MOD=$(date -r "$PUSH/$f" '+%Y-%m-%d %H:%M')
    green "$f ($SIZE) — $MOD"
    ((PASS++))
  else
    red "$f — BRAK PLIKU!"
    ((FAIL++))
  fi
done
# Sprawdź czy FEEDBACK_SCRIPT_URL jest w .env
if grep -q "FEEDBACK_SCRIPT_URL" "$PUSH/.env" 2>/dev/null; then
  green ".env zawiera FEEDBACK_SCRIPT_URL"
  ((PASS++))
else
  red ".env — brak FEEDBACK_SCRIPT_URL (feedback nie będzie działać)"
  ((FAIL++))
fi
if grep -q "LINEUPS_CSV_URL" "$PUSH/.env" 2>/dev/null; then
  green ".env zawiera LINEUPS_CSV_URL"
  ((PASS++))
else
  red ".env — brak LINEUPS_CSV_URL"
  ((FAIL++))
fi

# ── 6. manifest.json zawartość ────────────────────────────────
header "6. manifest.json"
MANIFEST=$(curl -sL "$BASE/manifest.json" 2>/dev/null)
check "name w manifeście"        "Memoriał"    "$MANIFEST"
check "ikony w manifeście"       "icon-192"    "$MANIFEST"
check "display: standalone"      "standalone"  "$MANIFEST"

# ── 7. Service Worker ─────────────────────────────────────────
header "7. Service Worker (sw.js)"
SW=$(cat /var/www/html/memorial/sw.js 2>/dev/null)
check "sw.js zawiera addEventListener push" "push"              "$SW"
check "sw.js zawiera notificationclick"     "notificationclick" "$SW"
check "sw.js zawiera icon-192"              "icon-192"          "$SW"
check "sw.js cache memorial-v15.27.07.26"             "memorial-v15.27.07.26"       "$SW"

# ── 8. Google Sheets CSV ──────────────────────────────────────
header "8. Google Sheets CSV"
RESULTS_CSV=$(curl -sL "https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=1026544356&single=true&output=csv" 2>/dev/null | head -1)
check "Wyniki CSV (gid=1026544356)" "," "$RESULTS_CSV"

SCORERS_CSV=$(curl -sL "https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=1093520244&single=true&output=csv" 2>/dev/null | head -1)
check "Strzelcy CSV (gid=1093520244)" "," "$SCORERS_CSV"

TEAMS_CSV=$(curl -sL "https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=210143333&single=true&output=csv" 2>/dev/null | head -1)
check "Drużyny CSV (gid=210143333)" "," "$TEAMS_CSV"

LINEUPS_CSV=$(curl -sL "https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=341223089&single=true&output=csv" 2>/dev/null | head -1)
check "Składy meczowe CSV (gid=341223089)" "," "$LINEUPS_CSV"

# ── 8b. Proxy CSV (push-server /csv) ─────────────────────────
header "8b. Proxy CSV (/csv endpoint)"
CSV_RESULTS=$(curl -s "$LOCAL_API/csv?type=results" 2>/dev/null | head -1)
check "/csv?type=results zwraca dane" "," "$CSV_RESULTS"

CSV_SCORERS=$(curl -s "$LOCAL_API/csv?type=scorers" 2>/dev/null | head -1)
check "/csv?type=scorers zwraca dane" "," "$CSV_SCORERS"

CSV_TEAMS=$(curl -s "$LOCAL_API/csv?type=teams" 2>/dev/null | head -1)
check "/csv?type=teams zwraca dane" "," "$CSV_TEAMS"

CSV_LINEUPS=$(curl -s "$LOCAL_API/csv?type=lineups" 2>/dev/null | head -1)
check "/csv?type=lineups zwraca dane" "," "$CSV_LINEUPS"

CSV_BAD=$(curl -s "$LOCAL_API/csv?type=invalid" 2>/dev/null)
check "/csv?type=invalid zwraca błąd 400" "Nieznany" "$CSV_BAD"

# ETag — drugi request powinien zwrócić 304
ETAG_HEADER=$(curl -sI "$LOCAL_API/csv?type=results" 2>/dev/null | grep -i "^etag:" | tr -d '\r')
ETAG_VAL=$(echo "$ETAG_HEADER" | sed 's/[Ee][Tt][Aa][Gg]: *//')
if [ -n "$ETAG_VAL" ]; then
  ETAG_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -H "If-None-Match: $ETAG_VAL" "$LOCAL_API/csv?type=results" 2>/dev/null)
  check "/csv ETag — drugi request zwraca 304" "304" "$ETAG_STATUS"
else
  yellow "/csv ETag — brak nagłówka ETag (pomiń)"
fi

# ── 9. Logi push servera ──────────────────────────────────────
header "9. Logi push-server (ostatnie 5 linii)"
pm2 logs push-server --lines 5 --nostream 2>/dev/null | grep -v "^$" | tail -5

# ── 10. Test push (opcjonalny) ────────────────────────────────
header "10. Test powiadomienia push"
if [ "$1" = "--send-push" ] || [ "$2" = "--send-push" ]; then
  PUSH_RESULT=$(curl -s -X POST "$LOCAL_API/test-push" \
    -H "Content-Type: application/json" \
    -H "x-api-key: $STATS_KEY" \
    -d '{"title":"🧪 Test systemu","body":"Wszystko działa poprawnie!"}' 2>/dev/null)
  check "Wysłanie test-push" '"ok":true' "$PUSH_RESULT"
else
  yellow "Pominięto (dodaj --send-push żeby wysłać testowe powiadomienie)"
fi

# ── 11. Test feedback proxy ───────────────────────────────────
# Wysyłany przez localhost (req.ip=127.0.0.1) → pomija weryfikację captcha
header "11. Test feedback proxy"
if [ "$1" = "--send-feedback" ] || [ "$2" = "--send-feedback" ]; then
  FB_RESULT=$(curl -s -X POST "$LOCAL_API/feedback" \
    -H "Content-Type: application/json" \
    -d '{"type":"Bug","desc":"Test z test.sh","url":"https://memorial.z4quuu.com","ua":"test-script","ts":"'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'"}' 2>/dev/null)
  check "Feedback proxy /feedback (localhost)" '"ok":true' "$FB_RESULT"
else
  yellow "Pominięto (dodaj --send-feedback żeby przetestować formularz zgłoszeń)"
fi

# ── 12. Subskrypcje drużyn ────────────────────────────────────
header "12. Subskrypcje drużyn"
TEAMS_LIST=$(curl -s "$LOCAL_API/teams-list" 2>/dev/null)
check "GET /teams-list zwraca JSON" "teams" "$TEAMS_LIST"
TEAMS_COUNT=$(echo "$TEAMS_LIST" | python3 -c "import json,sys; d=json.load(sys.stdin); print(len(d.get('teams',[])))" 2>/dev/null || echo "?")
yellow "Drużyny w cache: ${TEAMS_COUNT:-?}"
# Sprawdź nowy format {lp, name} zamiast samych stringów
TEAMS_FORMAT=$(echo "$TEAMS_LIST" | python3 -c "import json,sys; d=json.load(sys.stdin); t=d.get('teams',[]); print('ok' if t and isinstance(t[0],dict) and 'lp' in t[0] and 'name' in t[0] else 'stary')" 2>/dev/null || echo "?")
if [ "$TEAMS_FORMAT" = "ok" ]; then
  green "/teams-list format {lp, name} ✓"
  ((PASS++))
else
  yellow "/teams-list format: $TEAMS_FORMAT (oczekiwano {lp,name} — poczekaj na restart workera)"
fi

PHOTOS=$(curl -s "$LOCAL_API/photos-list" 2>/dev/null)
if echo "$PHOTOS" | grep -q '"albums"'; then
  ALBUM_COUNT=$(echo "$PHOTOS" | python3 -c "import json,sys; d=json.load(sys.stdin); print(len(d.get('albums',[])))" 2>/dev/null || echo "?")
  green "GET /photos-list → ${ALBUM_COUNT} album(ów)"
  ((PASS++))
else
  yellow "GET /photos-list — brak skonfigurowanych albumów (dodaj PHOTOS_URL_1 do .env)"
fi

TEAM_SUBS_FILE="/opt/memorial/push-server/subscriptions_teams.json"
if [ -f "$TEAM_SUBS_FILE" ]; then
  TEAM_COUNT=$(python3 -c "import json,sys; d=json.load(open('$TEAM_SUBS_FILE')); print(len(d))" 2>/dev/null || echo "?")
  green "subscriptions_teams.json istnieje (${TEAM_COUNT} wpisów)"
  ((PASS++))
else
  yellow "subscriptions_teams.json nie istnieje (zostanie utworzony przy pierwszej subskrypcji drużyny)"
fi

TEAMS_CACHE="/opt/memorial/push-server/teams_cache.json"
if [ -f "$TEAMS_CACHE" ]; then
  CACHED=$(python3 -c "import json,sys; d=json.load(open('$TEAMS_CACHE')); print(len(d.get('teams',[])))" 2>/dev/null || echo "?")
  MOD=$(date -r "$TEAMS_CACHE" '+%Y-%m-%d %H:%M')
  green "teams_cache.json istnieje (${CACHED} drużyn, aktualizacja: $MOD)"
  ((PASS++))
else
  yellow "teams_cache.json nie istnieje (zostanie utworzony po pierwszym cyklu workera — ~30s po starcie)"
fi

# Podział platform ze stats
if echo "$STATS" | grep -q "by_platform"; then
  BY_PLATFORM=$(echo "$STATS" | python3 -c "import json,sys; d=json.load(sys.stdin); [print(f'  {k}: {v}') for k,v in d.get('by_platform',{}).items()]" 2>/dev/null)
  [ -n "$BY_PLATFORM" ] && { green "Podział instalacji wg platformy:"; echo "$BY_PLATFORM"; } || yellow "Brak instalacji PWA (stats puste)"
fi

# ── 13. Walidacja endpointów (złe dane → 400) ────────────────
header "13. Walidacja endpointów"
check "POST /subscribe — brak body → 400" \
  "Nieprawidłowa" \
  "$(curl -s -X POST "$LOCAL_API/subscribe" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)"

check "DELETE /unsubscribe — brak endpoint → 400" \
  "Brak endpoint" \
  "$(curl -s -X DELETE "$LOCAL_API/unsubscribe" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)"

check "POST /subscribe-team — brak body → 400" \
  "Nieprawidłowa" \
  "$(curl -s -X POST "$LOCAL_API/subscribe-team" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)"

check "DELETE /unsubscribe-team — brak pól → 400" \
  "Brak wymaganych" \
  "$(curl -s -X DELETE "$LOCAL_API/unsubscribe-team" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)"

check "GET /team-subs — brak endpoint → 400" \
  "Brak endpoint" \
  "$(curl -s "$LOCAL_API/team-subs" 2>/dev/null)"

check "GET /check-subscription — brak endpoint → 400" \
  "exists" \
  "$(curl -s "$LOCAL_API/check-subscription?endpoint=https://fake.example.com/push/test" 2>/dev/null)"

# ── 8c. SSE /stream ───────────────────────────────────────────
header "8c. SSE /stream (Server-Sent Events)"
SSE_CT=$(curl -sI "$LOCAL_API/stream" 2>/dev/null | grep -i "^content-type:" | tr -d '\r')
check "/stream zwraca Content-Type: text/event-stream" "text/event-stream" "$SSE_CT"
# Sprawdź czy SSE wysyła dane (timeout 3s, odbierz pierwszy event)
SSE_DATA=$(curl -s --max-time 3 "$LOCAL_API/stream" 2>/dev/null | head -1)
check "/stream wysyła dane (data:)" "data:" "$SSE_DATA"

# ── 14. Log instalacji PWA ────────────────────────────────────
header "14. Log instalacji (POST /log-install)"
LOG_RESULT=$(curl -s -X POST "$LOCAL_API/log-install" \
  -H "Content-Type: application/json" \
  -d '{"ua":"Mozilla/5.0 (test) test.sh/1.0"}' 2>/dev/null)
check "POST /log-install zwraca ok" '"ok":true' "$LOG_RESULT"

echo ""
echo "════════════════════════════════"
echo -e "\e[1mWynik: \e[32m$PASS ✅\e[0m / \e[31m$FAIL ❌\e[0m"
echo "════════════════════════════════"
if [ $FAIL -eq 0 ]; then
  echo -e "\e[1;32m🎉 Wszystkie testy przeszły!\e[0m"
else
  echo -e "\e[1;31m⚠️  $FAIL test(y) nie przeszło — sprawdź logi powyżej\e[0m"
fi
echo ""
echo "Opcje:"
echo "  bash test.sh --send-push       # wyślij testowe powiadomienie"
echo "  bash test.sh --send-feedback   # przetestuj formularz zgłoszeń"
echo "  bash test.sh --send-push --send-feedback  # oba"
echo ""
echo "Parametry URL do testowania strony:"
echo "  ?testtime=HH:MM   — symuluje godzinę turnieju (live-badge, widget mecze, fazy)"
echo "  ?testsubs=N       — symuluje liczbę subskrybentów push (panel + stopka + karta)"
echo ""
echo "Przykłady:"
echo "  https://memorial.z4quuu.com/?testtime=09:45           # ⏳ Za chwilę"
echo "  https://memorial.z4quuu.com/?testtime=10:30           # ⚽ Faza grupowa"
echo "  https://memorial.z4quuu.com/?testtime=13:35           # 🥊 Faza pucharowa"
echo "  https://memorial.z4quuu.com/?testtime=14:25           # 🏆 FINAŁ"
echo "  https://memorial.z4quuu.com/?testsubs=15              # 35 subskrybentów (15+20)"
echo "  https://memorial.z4quuu.com/?testtime=13:35\&testsubs=15  # oba razem"
