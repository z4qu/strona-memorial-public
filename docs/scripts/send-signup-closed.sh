#!/bin/bash
# ============================================================
#  send-signup-closed.sh — Wyślij powiadomienie że zapisy są zamknięte
#  Wywołanie ręczne, NIE jest uruchamiane automatycznie.
#
#  Użycie:
#    bash send-signup-closed.sh           # wyślij powiadomienie
#    bash send-signup-closed.sh --dry     # podgląd bez wysyłania
# ============================================================

BASE="http://localhost:3001"
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env 2>/dev/null | cut -d= -f2 | tr -d '\"')

TITLE="✅ Zapisy zakończone!"
BODY="Wszystkie miejsca zajęte — do zobaczenia 28 czerwca w Gwiździnach! ⚽"
URL="/"

echo "════════════════════════════════════════════"
echo "  📤  Powiadomienie: Zapisy zakończone"
echo "════════════════════════════════════════════"
echo "  Tytuł : $TITLE"
echo "  Treść : $BODY"
echo "  URL   : $URL"
echo ""

# Aktualna liczba drużyn (jeśli serwer działa)
TEAMS_LIST=$(curl -s "http://localhost:3001/teams-list" 2>/dev/null)
COUNT=$(echo "$TEAMS_LIST" | python3 -c "import json,sys; d=json.load(sys.stdin); print(len(d.get('teams',[])))" 2>/dev/null || echo "0")
# teams-list zwraca tablicę — szacuj liczbę przez przecinki+1
if echo "$TEAMS_LIST" | grep -q '"teams":\[\]'; then
  echo "  ⚠️  Brak drużyn w CSV (lub TEAMS_CSV_URL nie ustawiony)"
else
  echo "  Drużyny w CSV: sprawdź /teams-list ręcznie"
fi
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

SUB_COUNT=$(curl -s "$BASE/subscribers-count" | grep -o '"count":[0-9]*' | cut -d: -f2)
echo "✅ Wysłano do $SUB_COUNT subskrybentów."
