#!/bin/bash
# ══════════════════════════════════════════════════════════════════════
#  hardening.sh — Utwardzenie bezpieczeństwa serwera (jednorazowe)
#  Uruchom z: bash /opt/memorial/docs/scripts/hardening.sh
#  Skrypt usuwa się po zakończeniu!
# ══════════════════════════════════════════════════════════════════════
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
PUSH="/opt/memorial/push-server"
ERRORS=0

header() { echo -e "\n${CYAN}══ $1 ══${NC}"; }
ok()     { echo -e "${GREEN}✔ $1${NC}"; }
warn()   { echo -e "${YELLOW}⚠ $1${NC}"; }
err()    { echo -e "${RED}✖ $1${NC}"; ((ERRORS++)) || true; }

[[ $(id -u) -eq 0 ]] || { echo -e "${RED}Wymagany root!${NC}"; exit 1; }

# ── 1. Uprawnienia plików push-server ─────────────────────────────────
header "1. Uprawnienia plików"

# .env — tylko root może czytać (klucze VAPID, API keys)
if [[ -f "$PUSH/.env" ]]; then
  chmod 600 "$PUSH/.env"
  ok ".env → 600 (tylko root)"
else
  warn ".env nie istnieje — pomijam"
fi

# Pliki danych — tylko root
for f in subscriptions.json state.json subscriptions_teams.json; do
  if [[ -f "$PUSH/$f" ]]; then
    chmod 600 "$PUSH/$f"
    ok "$f → 600"
  fi
done

# stats.json — 644 (nie zawiera wrażliwych danych)
[[ -f "$PUSH/stats.json" ]] && chmod 644 "$PUSH/stats.json" && ok "stats.json → 644"

# Pliki JS — usuń niepotrzebny bit wykonywalny
for f in server.js worker.js package.json package-lock.json; do
  if [[ -f "$PUSH/$f" ]]; then
    chmod 644 "$PUSH/$f"
    ok "$f → 644 (bez zbędnego +x)"
  fi
done

# ── 2. SSH hardening ───────────────────────────────────────────────────
header "2. SSH — wyłączenie logowania hasłem"
mkdir -p /etc/ssh/sshd_config.d
HARDENING_FILE="/etc/ssh/sshd_config.d/hardening.conf"

if [[ -f "$HARDENING_FILE" ]] && grep -q "PasswordAuthentication no" "$HARDENING_FILE"; then
  ok "SSH hardening już aktywny"
else
  cat > "$HARDENING_FILE" <<'EOF'
# Hardening — logowanie tylko kluczem SSH
PasswordAuthentication no
ChallengeResponseAuthentication no
EOF
  # Weryfikacja składni przed przeładowaniem
  if sshd -t 2>/dev/null; then
    # Debian/Ubuntu: usługa to "ssh", inne dystrybucje: "sshd"
    SSH_SVC=$(systemctl list-units --type=service --no-legend 2>/dev/null | grep -oE '^[[:space:]]*(ssh|sshd)\.service' | tr -d ' ' | head -1 | sed 's/\.service//')
    SSH_SVC="${SSH_SVC:-ssh}"
    if systemctl reload "$SSH_SVC" 2>/dev/null || systemctl restart "$SSH_SVC" 2>/dev/null; then
      ok "SSH: PasswordAuthentication wyłączone, przeładowano ($SSH_SVC)"
    else
      rm -f "$HARDENING_FILE"
      err "Nie udało się przeładować SSH — cofnięto zmianę"
    fi
  else
    rm -f "$HARDENING_FILE"
    err "Błąd składni sshd_config — cofnięto zmianę"
  fi
fi

# ── 3. Nginx — nagłówki bezpieczeństwa ────────────────────────────────
header "3. Nginx — nagłówki bezpieczeństwa"

NGINX_CONF="/etc/nginx/sites-enabled/default"
[[ -f "$NGINX_CONF" ]] || NGINX_CONF=$(ls /etc/nginx/sites-enabled/* 2>/dev/null | head -1)
[[ -f "$NGINX_CONF" ]] || NGINX_CONF=$(ls /etc/nginx/conf.d/*.conf 2>/dev/null | head -1)

if [[ -z "${NGINX_CONF:-}" || ! -f "$NGINX_CONF" ]]; then
  err "Nie znaleziono konfiguracji nginx — pomiń ręcznie"
else
  # Sprawdź czy nagłówki już dodane
  if grep -q "X-Frame-Options" "$NGINX_CONF"; then
    ok "Nagłówki bezpieczeństwa już obecne w nginx"
  else
    # Kopia zapasowa — POZA sites-enabled (nginx nie wczyta .bak)
    BACKUP_FILE="/etc/nginx/$(basename ${NGINX_CONF}).bak.$(date +%Y%m%d%H%M%S)"
    cp "$NGINX_CONF" "$BACKUP_FILE"
    ok "Kopia zapasowa nginx config: $BACKUP_FILE"

    # Wstaw nagłówki i X-Forwarded-For po linii "listen 80;"
    python3 - "$NGINX_CONF" <<'PYEOF'
import sys, re

conf = open(sys.argv[1]).read()

HEADERS = """
    # ── Nagłówki bezpieczeństwa ──────────────────────────────────
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
"""

# Dodaj nagłówki za blokiem index index.html;
conf = conf.replace(
    'index index.html;',
    'index index.html;\n' + HEADERS,
    1
)

# Dodaj X-Forwarded-For do proxy push-api
conf = conf.replace(
    'proxy_set_header X-Real-IP $remote_addr;',
    'proxy_set_header X-Real-IP $remote_addr;\n          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;'
)

open(sys.argv[1], 'w').write(conf)
print("OK")
PYEOF

    # Walidacja
    if nginx -t 2>/dev/null; then
      systemctl reload nginx
      ok "Nginx: nagłówki bezpieczeństwa dodane, przeładowano"
    else
      # Przywróć kopię zapasową
      [ -n "${BACKUP_FILE:-}" ] && cp "$BACKUP_FILE" "$NGINX_CONF" || true
      err "Błąd walidacji nginx — przywrócono kopię zapasową"
    fi
  fi
fi

# ── 4. Uzupełnij state.json o groupResults ────────────────────────────
header "4. state.json — uzupełnienie groupResults"
STATE="$PUSH/state.json"
if [[ -f "$STATE" ]]; then
  if python3 -c "import json; d=json.load(open('$STATE')); exit(0 if 'groupResults' in d else 1)" 2>/dev/null; then
    ok "groupResults już istnieje w state.json"
  else
    python3 - "$STATE" <<'PYEOF'
import json, sys
path = sys.argv[1]
d = json.load(open(path))
d.setdefault('groupResults', {})
json.dump(d, open(path, 'w'), ensure_ascii=False, indent=2)
print("OK")
PYEOF
    ok "state.json uzupełniony o groupResults"
  fi
fi

# ── 5. Wyczyść stare logi PM2 ─────────────────────────────────────────
header "5. Czyszczenie starych logów PM2"
pm2 flush push-server 2>/dev/null && ok "Logi PM2 wyczyszczone" || warn "pm2 flush nieudany"

# ── 6. Restart push-server (nowy server.js z 127.0.0.1) ──────────────
header "6. Restart PM2 (nowy server.js)"
if pm2 restart push-server --update-env 2>/dev/null; then
  sleep 2
  if pm2 list --no-color | grep push-server | grep -q "online"; then
    ok "push-server online"
  else
    err "push-server nie uruchomił się — sprawdź: pm2 logs push-server --lines 20 --nostream"
  fi
else
  warn "pm2 restart nieudany (uruchom ręcznie)"
fi

# ── Podsumowanie ──────────────────────────────────────────────────────
header "Podsumowanie"
echo ""
if [[ $ERRORS -eq 0 ]]; then
  echo -e "${GREEN}✅ Wszystkie kroki wykonane bez błędów!${NC}"
else
  echo -e "${YELLOW}⚠ Zakończono z ${ERRORS} błędem/błędami — sprawdź log powyżej.${NC}"
fi
echo ""
echo "Zweryfikuj:"
echo "  ss -tlnp | grep 3001               # powinno być 127.0.0.1:3001"
echo "  stat /opt/memorial/push-server/.env # powinno być 0600"
echo "  curl -sI https://memorial.z4quuu.com | grep -E 'X-Frame|X-Content'"
echo "  bash /opt/memorial/docs/scripts/test.sh"
echo ""

echo -e "${GREEN}✔ Gotowe!${NC}"
