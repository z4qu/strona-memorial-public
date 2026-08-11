#!/bin/bash
# ============================================================
#  send-groups-ready.sh — Wyślij powiadomienie że grupy są rozlosowane
#  Wywołanie ręczne, NIE jest uruchamiane automatycznie.
#
#  Użycie:
#    bash send-groups-ready.sh           # wyślij powiadomienie
#    bash send-groups-ready.sh --dry     # podgląd bez wysyłania
# ============================================================

BASE="http://localhost:3001"
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env 2>/dev/null | cut -d= -f2 | tr -d '\"')

TITLE="📋 Grupy rozlosowane!"
BODY="Sprawdź skład grup i terminarz I Memoriału im. Bolesława Groszkowskiego – 28.06.2026 w Gwiździnach"
URL="/"

echo "════════════════════════════════════════════"
echo "  📤  Powiadomienie: Grupy rozlosowane"
echo "════════════════════════════════════════════"
echo "  Tytuł : $TITLE"
echo "  Treść : $BODY"
echo "  URL   : $URL"
echo ""

# Podgląd bez wysyłania
if [ "$1" = "--dry" ]; then
  echo "⚠️  Tryb --dry: powiadomienie NIE zostało wysłane."
  exit 0
fi

# Potwierdzenie
read -p "Wysłać do wszystkich subskrybentów? [t/N] " CONFIRM
if [[ "$CONFIRM" != "t" && "$CONFIRM" != "T" ]]; then
  echo "Anulowano."
  exit 0
fi

echo ""
echo "Wysyłam..."
RESULT=$(curl -s -X POST "$BASE/test-push" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d "{\"title\":\"$TITLE\",\"body\":\"$BODY\",\"url\":\"$URL\"}")

echo "Odpowiedź serwera: $RESULT"
echo ""

COUNT=$(curl -s "$BASE/subscribers-count" | grep -o '"count":[0-9]*' | cut -d: -f2)
echo "✅ Wysłano do $COUNT subskrybentów."
