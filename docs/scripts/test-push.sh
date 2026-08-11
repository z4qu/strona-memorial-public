#!/bin/bash
# ============================================================
#  test-push.sh — Wyślij testowe powiadomienie push (globalne)
#  Użycie: bash test-push.sh
#          bash test-push.sh --feedback
# ============================================================

BASE="http://localhost:3001"
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env 2>/dev/null | cut -d= -f2 | tr -d '\"')

green()  { echo -e "\e[32m✅ $1\e[0m"; }
red()    { echo -e "\e[31m❌ $1\e[0m"; }
yellow() { echo -e "\e[33m⚠️  $1\e[0m"; }

# ── Test globalnego powiadomienia push ────────────────────────
TITLE="🔔 Test"
BODY="Powiadomienie działa!"

while true; do
  COUNT=$(curl -s "$BASE/subscribers-count" 2>/dev/null | grep -o '"count":[0-9]*' | grep -o '[0-9]*$')

  echo ""
  echo "════════════════════════════════════════"
  echo -e "\e[1;36m🧪 Test globalnego powiadomienia push\e[0m"
  echo "════════════════════════════════════════"
  echo ""
  echo "  Tytuł        : $TITLE"
  echo "  Treść        : $BODY"
  echo "  Subskrybenci : ${COUNT:-?}"
  echo ""
  echo "  1) Popraw tytuł lub treść"
  echo "  2) Zgadzam się — wyślij do wszystkich"
  echo "  3) Test feedback (formularz zgłoszeń)"
  echo "  4) Wyjdź"
  echo ""
  read -p "Wybór [1/2/3/4]: " OPT

  case "$OPT" in
    1)
      echo ""
      echo "Co chcesz poprawić?"
      echo "  1) Tytuł  (obecnie: $TITLE)"
      echo "  2) Treść  (obecnie: $BODY)"
      read -p "Wybór [1/2]: " EDIT
      case "$EDIT" in
        1) read -p "Nowy tytuł: " TITLE ;;
        2) read -p "Nowa treść: " BODY ;;
        *) yellow "Nieprawidłowy wybór, wracam." ;;
      esac
      ;;

    2)
      JSON=$(python3 -c "import json,sys; print(json.dumps({'title':sys.argv[1],'body':sys.argv[2]}))" \
            "$TITLE" "$BODY" 2>/dev/null \
            || printf '{"title":"%s","body":"%s"}' "${TITLE//\"/\\\"}" "${BODY//\"/\\\"}")
      echo ""
      echo "Wysyłam do ${COUNT:-?} subskrybentów..."
      RESULT=$(curl -s -X POST "$BASE/test-push" \
        -H "Content-Type: application/json" \
        -H "X-Api-Key: $API_KEY" \
        --data-raw "$JSON")
      echo "$RESULT" | grep -q '"ok":true' \
        && green "Wysłano! Sprawdź urządzenia." \
        || red "Błąd: $RESULT"
      echo ""
      exit 0
      ;;

    3)
      echo ""
      echo "Wysyłam testowe zgłoszenie feedback..."
      RESULT=$(curl -s -X POST "$BASE/feedback" \
        -H "Content-Type: application/json" \
        -d '{"type":"Bug","desc":"Test zgłoszenia z test-push.sh","url":"https://memorial.z4quuu.com","ua":"test-script","ts":"'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'"}')
      echo "Odpowiedź: $RESULT"
      green "Sprawdź Google Sheet — powinien pojawić się nowy wiersz."
      echo ""
      exit 0
      ;;

    4)
      echo "Wyjście."
      exit 0
      ;;

    *)
      yellow "Nieprawidłowy wybór."
      ;;
  esac
done
