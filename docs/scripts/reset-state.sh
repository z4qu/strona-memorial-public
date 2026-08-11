#!/usr/bin/env bash
# reset-state.sh — resetuje state.json przed turniejem (wyzerowanie wykrytych zmian)
# ⚠️  UWAGA: po restarcie worker znowu pobierze CSV i wykryje "nowe" zmiany jeśli
#           cokolwiek jest w arkuszu — uruchamiaj tylko gdy arkusz jest PUSTY lub
#           bezpośrednio przed pierwszą aktualizacją wyników.
# Użycie: ./reset-state.sh [--force]

set -euo pipefail

PUSH="/opt/memorial/push-server"
STATE="$PUSH/state.json"

red()    { echo -e "\e[31m✗ $*\e[0m"; }
green()  { echo -e "\e[32m✓ $*\e[0m"; }
yellow() { echo -e "\e[33m⚠ $*\e[0m"; }

if [ ! -f "$STATE" ]; then
  yellow "state.json nie istnieje — nic do resetowania"
  exit 0
fi

echo ""
echo "════════════════════════════════════════"
echo "🔄 Reset state.json"
echo "════════════════════════════════════════"
echo ""
echo "Aktualny state.json:"
cat "$STATE" | python3 -m json.tool 2>/dev/null || cat "$STATE"
echo ""

if [ "${1:-}" != "--force" ]; then
  echo "⚠️  To wyzeruje wszystkie zapisane stany wyników!"
  echo "   Worker będzie traktował następny odczyt CSV jako 'pierwsze uruchomienie'"
  echo "   i NIE wyśle powiadomień o już istniejących danych."
  echo ""
  read -r -p "Kontynuować? [y/N] " CONFIRM
  [[ "$CONFIRM" =~ ^[Yy]$ ]] || { echo "Anulowano."; exit 0; }
fi

# Backup
cp "$STATE" "${STATE}.bak.$(date +%Y%m%d_%H%M%S)"
green "Backup: ${STATE}.bak.$(date +%Y%m%d_%H%M%S)"

# Reset do pustego stanu
echo '{}' > "$STATE"
green "state.json wyczyszczony"

# Restart workera żeby załadował nowy state
pm2 restart push-server 2>/dev/null && green "PM2 push-server zrestartowany" || yellow "Nie można zrestartować PM2 — zrób to ręcznie: pm2 restart push-server"

echo ""
echo "════════════════════════════════════════"
echo "✅ Gotowe. Worker zacznie od nowa."
echo "════════════════════════════════════════"
echo ""
