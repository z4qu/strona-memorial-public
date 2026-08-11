#!/bin/bash
# ══════════════════════════════════════════════════════════════════════
#  migrate-paths.sh — Migracja katalogów serwera do /opt/memorial/
#                     + reorganizacja assets/ (pdf/, icons/, logos/)
#  Uruchom z: bash /opt/memorial/docs/scripts/migrate-paths.sh
#
#  Skrypt jest idempotentny — pomija kroki już wykonane.
#  Usuwa się po zakończeniu.
# ══════════════════════════════════════════════════════════════════════
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'

header() { echo -e "\n${CYAN}══ $1 ══${NC}"; }
ok()     { echo -e "${GREEN}✔ $1${NC}"; }
warn()   { echo -e "${YELLOW}⚠ $1${NC}"; }
err()    { echo -e "${RED}✖ $1${NC}"; exit 1; }
skip()   { echo -e "${CYAN}→ $1 (pomijam — już OK)${NC}"; }

SCRIPT_PATH="$(realpath "$0")"
OLD_PUSH="/opt/push-server"
NEW_PUSH="/opt/memorial/push-server"
OLD_DOCS="/var/www/html/memorial/docs"
NEW_DOCS="/opt/memorial/docs"
WEB="/var/www/html/memorial"

# ── Sprawdzenie środowiska ────────────────────────────────────────────
header "Weryfikacja"
[[ $(id -u) -eq 0 ]] || err "Skrypt wymaga uprawnień root"
mkdir -p "$NEW_PUSH" "$NEW_DOCS" "$NEW_DOCS/scripts"
ok "Katalogi docelowe istnieją"

# ── Pokaż plan ────────────────────────────────────────────────────────
header "Plan migracji"
[[ -d "$OLD_PUSH" ]] \
  && echo "  $OLD_PUSH/  →  $NEW_PUSH/" \
  || echo "  [pominięto] $OLD_PUSH (już przeniesione)"
[[ -d "$OLD_DOCS" ]] \
  && echo "  $OLD_DOCS/  →  $NEW_DOCS/" \
  || echo "  [pominięto] $OLD_DOCS (już przeniesione)"
echo "  $WEB/assets/  →  reorganizacja: pdf/ icons/ logos/"
echo ""
echo -e "${YELLOW}UWAGA: PM2 zostanie zatrzymany jeśli wymagana jest migracja push-server.${NC}"
echo ""
read -p "Kontynuować? [t/N] " CONFIRM
[[ "$CONFIRM" =~ ^[tTyY]$ ]] || { echo "Anulowano."; exit 0; }

# ── 1. Zatrzymaj PM2 (tylko jeśli potrzebna migracja push-server) ─────
if [[ -d "$OLD_PUSH" ]]; then
  header "1. Zatrzymanie push-server (PM2)"
  if pm2 list 2>/dev/null | grep -q "push-server"; then
    pm2 stop push-server   && ok "pm2 stop OK"
    pm2 delete push-server && ok "pm2 delete OK"
  else
    warn "push-server nie jest zarejestrowany w PM2 — pomijam"
  fi
else
  skip "1. Zatrzymanie PM2 ($OLD_PUSH nie istnieje)"
fi

# ── 2. Przenieś push-server ───────────────────────────────────────────
if [[ -d "$OLD_PUSH" ]]; then
  header "2. Przenoszenie $OLD_PUSH → $NEW_PUSH"
  cp -a "$OLD_PUSH/." "$NEW_PUSH/"
  ok "Skopiowano pliki (subscriptions.json, state.json, stats.json zachowane)"
else
  skip "2. $NEW_PUSH już istnieje"
fi

# ── 3. Przenieś stary docs z web root (jeśli istnieje) ───────────────
header "3. Przenoszenie docs z web root"
if [[ -d "$OLD_DOCS" && "$(ls -A "$OLD_DOCS" 2>/dev/null)" ]]; then
  cp -a "$OLD_DOCS/." "$NEW_DOCS/"
  ok "Skopiowano $OLD_DOCS → $NEW_DOCS"
else
  skip "$OLD_DOCS jest pusty lub nie istnieje"
fi

# ── 3b. Przenieś skrypty do docs/scripts/ ────────────────────────────
header "3b. Przenoszenie skryptów do $NEW_DOCS/scripts/"
MOVED=0
for sh in "$NEW_DOCS"/*.sh; do
  [[ -f "$sh" ]] || continue
  fname="$(basename "$sh")"
  if [[ "$fname" == "migrate-paths.sh" ]]; then
    cp "$sh" "$NEW_DOCS/scripts/$fname"
  else
    mv "$sh" "$NEW_DOCS/scripts/$fname"
  fi
  MOVED=$((MOVED+1))
done
if [[ $MOVED -gt 0 ]]; then
  ok "Przeniesiono $MOVED skryptów do $NEW_DOCS/scripts/"
  chmod +x "$NEW_DOCS/scripts/"*.sh
  ok "chmod +x dla skryptów"
else
  skip "Skrypty już w $NEW_DOCS/scripts/ (lub brak do przeniesienia)"
fi

# ── 4. Reorganizacja assets/ (pdf/ icons/ logos/) ────────────────────
header "4. Reorganizacja $WEB/assets/"

ASSETS="$WEB/assets"
mkdir -p "$ASSETS/pdf" "$ASSETS/icons" "$ASSETS/logos"

# PDF — przenieś jeśli jeszcze w głównym katalogu
for f in "$ASSETS"/*.pdf; do
  [[ -f "$f" ]] || continue
  fname="$(basename "$f")"
  if [[ ! -f "$ASSETS/pdf/$fname" ]]; then
    mv "$f" "$ASSETS/pdf/$fname"
    ok "Przeniesiono: $fname → assets/pdf/"
  else
    rm -f "$f"
    ok "Usunięto duplikat: $fname (już w assets/pdf/)"
  fi
done

# Ikony — przenieś jeśli jeszcze w głównym katalogu
for f in "$ASSETS"/icon-*.png; do
  [[ -f "$f" ]] || continue
  fname="$(basename "$f")"
  if [[ ! -f "$ASSETS/icons/$fname" ]]; then
    mv "$f" "$ASSETS/icons/$fname"
    ok "Przeniesiono: $fname → assets/icons/"
  else
    rm -f "$f"
    ok "Usunięto duplikat: $fname (już w assets/icons/)"
  fi
done

# Loga — przenieś jeśli jeszcze w głównym katalogu
for f in "$ASSETS"/logo-*.png "$ASSETS"/logo-*.webp "$ASSETS"/logo-*.jpg; do
  [[ -f "$f" ]] || continue
  fname="$(basename "$f")"
  if [[ ! -f "$ASSETS/logos/$fname" ]]; then
    mv "$f" "$ASSETS/logos/$fname"
    ok "Przeniesiono: $fname → assets/logos/"
  else
    rm -f "$f"
    ok "Usunięto duplikat: $fname (już w assets/logos/)"
  fi
done

ok "Reorganizacja assets/ zakończona"
echo "  Zawartość assets/:"
ls "$ASSETS/" | sed 's/^/    /'

# ── 5. Uruchom PM2 z nowej lokalizacji (tylko jeśli był zatrzymany) ───
if [[ -d "$OLD_PUSH" ]]; then
  header "5. Uruchamianie PM2 z nowej ścieżki"
  cd "$NEW_PUSH"
  pm2 start server.js --name push-server && ok "pm2 start OK"
  pm2 save && ok "pm2 save OK"
  sleep 3
  if pm2 list | grep push-server | grep -q "online"; then
    ok "push-server działa (online)"
  else
    err "push-server nie wystartował! Sprawdź: pm2 logs push-server --lines 30 --nostream"
  fi
else
  skip "5. PM2 nie był zatrzymany (push-server już działał w $NEW_PUSH)"
fi

# ── 6. Usuń stare katalogi ────────────────────────────────────────────
header "6. Czyszczenie starych katalogów"
if [[ -d "$OLD_PUSH" ]]; then
  rm -rf "$OLD_PUSH"
  ok "Usunięto $OLD_PUSH"
fi
if [[ -d "$OLD_DOCS" ]]; then
  rm -rf "$OLD_DOCS"
  ok "Usunięto $OLD_DOCS"
fi

# ── Podsumowanie ──────────────────────────────────────────────────────
header "Gotowe!"
echo ""
echo -e "${GREEN}Ścieżki:${NC}"
echo "  Push server:  $NEW_PUSH"
echo "  Docs:         $NEW_DOCS"
echo "  Skrypty:      $NEW_DOCS/scripts/"
echo "  Assets PDF:   $ASSETS/pdf/"
echo "  Assets ikony: $ASSETS/icons/"
echo "  Assets loga:  $ASSETS/logos/"
echo ""
echo -e "${CYAN}Weryfikacja:${NC}"
echo "  pm2 list"
echo "  pm2 logs push-server --lines 20 --nostream"
echo "  bash $NEW_DOCS/scripts/test.sh"
echo ""

# ── Self-delete ───────────────────────────────────────────────────────
echo -e "${YELLOW}Usuwam skrypt migracji...${NC}"
rm -- "$SCRIPT_PATH"
ok "Skrypt usunięty. Migracja zakończona!"

# ══════════════════════════════════════════════════════════════════════
#  migrate-paths.sh — Migracja katalogów serwera do /opt/memorial/
#  Uruchom z: bash /opt/memorial/docs/scripts/migrate-paths.sh
#  lub jeśli skrypt jest w starym miejscu:
#  bash /opt/memorial/docs/migrate-paths.sh
#
#  Skrypt jest idempotentny — pomija kroki już wykonane.
#  Usuwa się po zakończeniu.
# ══════════════════════════════════════════════════════════════════════
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'

header() { echo -e "\n${CYAN}══ $1 ══${NC}"; }
ok()     { echo -e "${GREEN}✔ $1${NC}"; }
warn()   { echo -e "${YELLOW}⚠ $1${NC}"; }
err()    { echo -e "${RED}✖ $1${NC}"; exit 1; }
skip()   { echo -e "${CYAN}→ $1 (pomijam — już OK)${NC}"; }

SCRIPT_PATH="$(realpath "$0")"
OLD_PUSH="/opt/push-server"
NEW_PUSH="/opt/memorial/push-server"
OLD_DOCS="/var/www/html/memorial/docs"
NEW_DOCS="/opt/memorial/docs"

# ── Sprawdzenie środowiska ────────────────────────────────────────────
header "Weryfikacja"
[[ $(id -u) -eq 0 ]] || err "Skrypt wymaga uprawnień root"
mkdir -p "$NEW_PUSH" "$NEW_DOCS" "$NEW_DOCS/scripts"
ok "Katalogi docelowe istnieją"

# ── Pokaż plan ────────────────────────────────────────────────────────
header "Plan migracji"
[[ -d "$OLD_PUSH" ]] \
  && echo "  $OLD_PUSH/  →  $NEW_PUSH/" \
  || echo "  [pominięto] $OLD_PUSH (już przeniesione)"
[[ -d "$OLD_DOCS" ]] \
  && echo "  $OLD_DOCS/  →  $NEW_DOCS/" \
  || echo "  [pominięto] $OLD_DOCS (już przeniesione)"
ls "$NEW_DOCS"/*.sh &>/dev/null \
  && echo "  $NEW_DOCS/*.sh  →  $NEW_DOCS/scripts/" \
  || echo "  [pominięto] docs/scripts/ (skrypty już na miejscu)"
echo ""
echo -e "${YELLOW}UWAGA: PM2 zostanie zatrzymany jeśli wymagana jest migracja push-server.${NC}"
echo ""
read -p "Kontynuować? [t/N] " CONFIRM
[[ "$CONFIRM" =~ ^[tTyY]$ ]] || { echo "Anulowano."; exit 0; }

# ── 1. Zatrzymaj PM2 (tylko jeśli potrzebna migracja push-server) ─────
if [[ -d "$OLD_PUSH" ]]; then
  header "1. Zatrzymanie push-server (PM2)"
  if pm2 list 2>/dev/null | grep -q "push-server"; then
    pm2 stop push-server   && ok "pm2 stop OK"
    pm2 delete push-server && ok "pm2 delete OK"
  else
    warn "push-server nie jest zarejestrowany w PM2 — pomijam"
  fi
else
  skip "1. Zatrzymanie PM2 ($OLD_PUSH nie istnieje)"
fi

# ── 2. Przenieś push-server ───────────────────────────────────────────
if [[ -d "$OLD_PUSH" ]]; then
  header "2. Przenoszenie $OLD_PUSH → $NEW_PUSH"
  cp -a "$OLD_PUSH/." "$NEW_PUSH/"
  ok "Skopiowano pliki (subscriptions.json, state.json, stats.json zachowane)"
else
  skip "2. $NEW_PUSH już istnieje"
fi

# ── 3. Przenieś stary docs z web root (jeśli istnieje) ───────────────
header "3. Przenoszenie docs z web root"
if [[ -d "$OLD_DOCS" && "$(ls -A "$OLD_DOCS" 2>/dev/null)" ]]; then
  cp -a "$OLD_DOCS/." "$NEW_DOCS/"
  ok "Skopiowano $OLD_DOCS → $NEW_DOCS"
else
  skip "$OLD_DOCS jest pusty lub nie istnieje"
fi

# ── 3b. Przenieś skrypty do docs/scripts/ ────────────────────────────
header "3b. Przenoszenie skryptów do $NEW_DOCS/scripts/"
MOVED=0
for sh in "$NEW_DOCS"/*.sh; do
  [[ -f "$sh" ]] || continue
  fname="$(basename "$sh")"
  if [[ "$fname" == "migrate-paths.sh" ]]; then
    # Skopiuj zamiast przenosić — self-delete następuje po zakończeniu
    cp "$sh" "$NEW_DOCS/scripts/$fname"
  else
    mv "$sh" "$NEW_DOCS/scripts/$fname"
  fi
  MOVED=$((MOVED+1))
done
if [[ $MOVED -gt 0 ]]; then
  ok "Przeniesiono $MOVED skryptów do $NEW_DOCS/scripts/"
  chmod +x "$NEW_DOCS/scripts/"*.sh
  ok "chmod +x dla skryptów"
else
  skip "Skrypty już w $NEW_DOCS/scripts/ (lub brak do przeniesienia)"
fi

# ── 4. Uruchom PM2 z nowej lokalizacji (tylko jeśli był zatrzymany) ───
if [[ -d "$OLD_PUSH" ]]; then
  header "4. Uruchamianie PM2 z nowej ścieżki"
  cd "$NEW_PUSH"
  pm2 start server.js --name push-server && ok "pm2 start OK"
  pm2 save && ok "pm2 save OK"
  sleep 3
  if pm2 list | grep push-server | grep -q "online"; then
    ok "push-server działa (online)"
  else
    err "push-server nie wystartował! Sprawdź: pm2 logs push-server --lines 30 --nostream"
  fi
else
  skip "4. PM2 nie był zatrzymany (push-server już działał w $NEW_PUSH)"
fi

# ── 5. Usuń stare katalogi ────────────────────────────────────────────
header "5. Czyszczenie starych katalogów"
if [[ -d "$OLD_PUSH" ]]; then
  rm -rf "$OLD_PUSH"
  ok "Usunięto $OLD_PUSH"
fi
if [[ -d "$OLD_DOCS" ]]; then
  rm -rf "$OLD_DOCS"
  ok "Usunięto $OLD_DOCS"
fi

# ── Podsumowanie ──────────────────────────────────────────────────────
header "Gotowe!"
echo ""
echo -e "${GREEN}Ścieżki:${NC}"
echo "  Push server:  $NEW_PUSH"
echo "  Docs:         $NEW_DOCS"
echo "  Skrypty:      $NEW_DOCS/scripts/"
echo ""
echo -e "${CYAN}Weryfikacja:${NC}"
echo "  pm2 list"
echo "  pm2 logs push-server --lines 20 --nostream"
echo "  bash $NEW_DOCS/scripts/test.sh"
echo ""

# ── Self-delete ───────────────────────────────────────────────────────
echo -e "${YELLOW}Usuwam skrypt migracji...${NC}"
rm -- "$SCRIPT_PATH"
ok "Skrypt usunięty. Migracja zakończona!"
