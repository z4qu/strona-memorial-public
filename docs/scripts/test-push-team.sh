#!/bin/bash
# ============================================================
#  test-push-team.sh — Testowe powiadomienie push dla drużyny
#  Użycie: bash test-push-team.sh
# ============================================================

BASE="http://localhost:3001"
PUSH="/opt/memorial/push-server"
API_KEY=$(grep STATS_API_KEY "$PUSH/.env" 2>/dev/null | cut -d= -f2 | tr -d '\"')

green()  { echo -e "\e[32m✅ $1\e[0m"; }
red()    { echo -e "\e[31m❌ $1\e[0m"; }
yellow() { echo -e "\e[33m⚠️  $1\e[0m"; }

# Domyślne wartości testowe
TITLE="⚽ Wynik meczu"
BODY="Wicher 2:1 Sparta (gr. A, kolejka 1)"

get_teams() {
  curl -s "$BASE/teams-list" 2>/dev/null \
    | python3 -c "import json,sys; d=json.load(sys.stdin); [print(t) for t in d.get('teams',[])]" 2>/dev/null
}

while true; do
  TEAMS=$(get_teams)

  echo ""
  echo "════════════════════════════════════════"
  echo -e "\e[1;36m🧪 Test powiadomienia drużynowego\e[0m"
  echo "════════════════════════════════════════"
  echo ""
  echo "  Tytuł : $TITLE"
  echo "  Treść : $BODY"
  echo ""

  if [ -z "$TEAMS" ]; then
    yellow "Brak subskrybentów drużyn w systemie."
    echo "  Subskrybuj drużynę przez panel powiadomień na stronie."
    echo ""
  else
    echo "  Drużyny z aktywnymi subskrypcjami:"
    echo "$TEAMS" | nl -ba -w3 -s") "
    echo ""
  fi

  echo "  1) Popraw tytuł lub treść"
  echo "  2) Zgadzam się — wyślij do drużyny"
  echo "  3) Wyjdź"
  echo ""
  read -p "Wybór [1/2/3]: " OPT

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
      if [ -z "$TEAMS" ]; then
        red "Brak subskrybentów drużyn. Najpierw subskrybuj drużynę przez panel."
        exit 1
      fi
      echo ""
      echo "Wybierz drużynę do testu:"
      echo "$TEAMS" | nl -ba -w3 -s") "
      echo ""
      read -p "Numer drużyny: " TNUM
      TEAM=$(echo "$TEAMS" | sed -n "${TNUM}p")
      if [ -z "$TEAM" ]; then
        red "Nieprawidłowy numer, wracam."
        continue
      fi
      JSON=$(python3 -c "import json,sys; print(json.dumps({'team':sys.argv[1],'title':sys.argv[2],'body':sys.argv[3]}))" \
            "$TEAM" "$TITLE" "$BODY" 2>/dev/null)
      echo ""
      echo "Wysyłam do drużyny: $TEAM"
      RESULT=$(curl -s -X POST "$BASE/test-push-team" \
        -H "Content-Type: application/json" \
        -H "X-Api-Key: $API_KEY" \
        --data-raw "$JSON")
      echo "$RESULT" | grep -q '"ok":true' \
        && green "Wysłano! Sprawdź urządzenie subskrybowane na drużynę: $TEAM" \
        || red "Błąd: $RESULT"
      echo ""
      exit 0
      ;;

    3)
      echo "Wyjście."
      exit 0
      ;;

    *)
      yellow "Nieprawidłowy wybór."
      ;;
  esac
done
