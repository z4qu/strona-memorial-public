#!/usr/bin/env bash
# check-stats.sh — podgląd statystyk push-serwera
# Użycie: ./check-stats.sh

PUSH="/opt/memorial/push-server"
KEY=$(grep 'STATS_API_KEY' "$PUSH/.env" 2>/dev/null | cut -d= -f2- | tr -d '"' | xargs || echo "")
if [ -z "$KEY" ]; then
  echo "❌ Brak STATS_API_KEY w $PUSH/.env"; exit 1
fi

STATS=$(curl -s -H "X-Api-Key: $KEY" "http://localhost:3001/stats" 2>/dev/null)
if ! echo "$STATS" | python3 -c "import json,sys; json.load(sys.stdin)" &>/dev/null; then
  echo "❌ Nie można pobrać statystyk — czy push-server działa? (pm2 status)"; exit 1
fi

echo ""
echo "════════════════════════════════════"
echo "📊 Statystyki — $(date '+%Y-%m-%d %H:%M')"
echo "════════════════════════════════════"
echo "$STATS" | python3 -c "
import json, sys
data = json.load(sys.stdin)
print(f\"  Instalacje PWA  : {data.get('pwa_installs', 0)}\")
print(f\"  Subskrybenci    : {data.get('push_subscribers', 0)} (globalni)\")
print(f\"  Sub. drużynowe  : {data.get('team_subscribers', 0)}\")
print(f\"  Ostatnia inst.  : {data.get('last_install', 'brak')}\")
bp = data.get('by_platform', {})
if bp:
    print()
    print('  Podział platform:')
    for k, v in sorted(bp.items(), key=lambda x: -x[1]):
        print(f'    {k:<22} {v}')
ri = data.get('recent_installs', [])
if ri:
    print()
    print(f'  Ostatnie {len(ri)} instalacji:')
    for inst in ri:
        ts = inst.get('ts', '?')[:16].replace('T', ' ')
        plat = inst.get('platform', '?')
        print(f'    {ts}  {plat}')
"
echo "════════════════════════════════════"
echo ""
