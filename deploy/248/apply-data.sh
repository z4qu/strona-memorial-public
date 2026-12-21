#!/usr/bin/env bash
# Kopiuje dane edycji z repozytorium danych (strona-memorial) do katalogów na udziale, które montuje compose
# (tylko odczyt w kontenerze web). Uruchamiasz ręcznie na 248 (jako root, żeby pliki były czytelne dla nginx).
#
# Użycie:   ./apply-data.sh /sciezka/do/strona-memorial [--apply]     (bez --apply tylko podgląd)
#
# Zasady: katalogi docelowe MUSZĄ już istnieć (tworzysz je Ty, skrypt nie robi mkdir/chown/rm na udziale).
# Skrypt tylko KOPIUJE pliki (cp, bez usuwania starych). Źródła nie zmienia.
set -Eeuo pipefail

SRC="${1:?Podaj ścieżkę do repozytorium danych (katalog z editions/ i pdf/)}"
APPLY=0; [ "${2:-}" = "--apply" ] && APPLY=1
DATA="${DATA_ROOT:-/mnt/docker_backup/docker/248/strona-memorial/data}"

[ -d "$SRC/editions" ] || { echo "BŁĄD: $SRC/editions nie istnieje (to nie jest repo danych)." >&2; exit 1; }

# źródło -> cel
MAP=(
  "$SRC/editions|$DATA/editions-data|*.json"
  "$SRC/editions|$DATA/editions|*/"
  "$SRC/pdf|$DATA/pdf|*"
  "$SRC/overlay/assets|$DATA/overlay|raport-memorial-2026.html"
)
for e in "${MAP[@]}"; do
  IFS='|' read -r _ dst _ <<<"$e"
  [ -d "$dst" ] || { echo "BŁĄD: brak katalogu $dst. Utwórz go (i nadaj właściciela) wcześniej." >&2; exit 1; }
done

echo "Repo danych: $SRC"
echo "Cel:         $DATA"
for e in "${MAP[@]}"; do
  IFS='|' read -r from dst pattern <<<"$e"
  case "$pattern" in
    '*/') n=$(find "$from" -mindepth 1 -maxdepth 1 -type d | wc -l) ;;
    *)    n=$(find "$from" -maxdepth 1 -type f -name "$pattern" | wc -l) ;;
  esac
  echo "  $from ($pattern, $n) -> $dst"
  [ "$APPLY" -eq 1 ] || continue
  case "$pattern" in
    '*/') find "$from" -mindepth 1 -maxdepth 1 -type d -exec cp -R {} "$dst"/ \; ;;
    *)    find "$from" -maxdepth 1 -type f -name "$pattern" ! -name '.DS_Store' -exec cp {} "$dst"/ \; ;;
  esac
done
[ "$APPLY" -eq 1 ] || { echo; echo "PODGLĄD. Wykonanie: $0 $SRC --apply"; exit 0; }
# pliki mają być czytelne dla nginx (UID 101)
find "$DATA" -type d -exec chmod a+rx {} \; 2>/dev/null || true
find "$DATA" -type f -exec chmod a+r {} \; 2>/dev/null || true
echo "Gotowe. Zrestartuj web: docker compose -f /opt/strona-memorial/docker-compose.yml restart web"
