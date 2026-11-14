#!/usr/bin/env bash
# Kopiuje dane z prywatnego repozytorium danych do drzewa roboczego tej aplikacji.
# Użycie: docs/scripts/sync-private-data.sh /sciezka/do/strona-memorial-data
# Skopiowane pliki NIE trafiają do gita tego repo:
#  - nowe pliki są w .gitignore (assets/pdf/, assets/editions/*/),
#  - nadpisane pliki śledzone (np. przykładowe assets/data/editions/2026.json)
#    dostają --skip-worktree, więc `git status` pozostaje czysty.
#
# Układ repozytorium danych:
#   editions/ROK.json  -> assets/data/editions/ROK.json   dane zakończonej edycji
#   editions/ROK/      -> assets/editions/ROK/            raport i pliki edycji
#   pdf/               -> assets/pdf/                     dokumenty; lista linków w pdf/index.json
#   overlay/           -> ./ (korzeń aplikacji)           dowolne pliki nadpisujące przykładowe
#                                                         (np. overlay/assets/raport-memorial-2026.html)
#
# Powrót do danych przykładowych: docs/scripts/sync-private-data.sh --reset
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [[ "${1:-}" == "--reset" ]]; then
  git ls-files -v | awk '/^S /{ $1=""; sub(/^ /,""); print }' | while read -r f; do
    git update-index --no-skip-worktree -- "$f"
    git checkout -- "$f"
  done
  echo "Przywrócono pliki przykładowe."
  exit 0
fi

SRC="${1:?Podaj ścieżkę do prywatnego repo danych}"
[[ -d "$SRC/editions" ]] || { echo "BLAD: brak $SRC/editions — to nie jest repo danych" >&2; exit 1; }

copy_tree() { # $1 = źródło, $2 = cel
  [[ -d "$1" ]] || return 0
  mkdir -p "$2"
  cp -R "$1"/. "$2"/
  echo "  $1 -> $2"
}

echo "Synchronizacja danych z $SRC"
# Dane edycji: editions/ROK.json -> assets/data/editions/ROK.json
mkdir -p assets/data/editions
for f in "$SRC"/editions/*.json; do
  [[ -e "$f" ]] || continue
  cp "$f" assets/data/editions/
  rel="assets/data/editions/$(basename "$f")"
  git ls-files --error-unmatch "$rel" >/dev/null 2>&1 && git update-index --skip-worktree "$rel"
  echo "  $f -> $rel"
done
# Raporty edycji: editions/ROK/ -> assets/editions/ROK/
for d in "$SRC"/editions/*/; do
  [[ -d "$d" ]] || continue
  copy_tree "$d" "assets/editions/$(basename "$d")"
done
# Dokumenty (PDF): pdf/ -> assets/pdf/
copy_tree "$SRC/pdf" "assets/pdf"
# Nakładka: pliki z overlay/ trafiają na te same ścieżki w drzewie aplikacji
if [[ -d "$SRC/overlay" ]]; then
  while IFS= read -r -d '' f; do
    rel="${f#"$SRC"/overlay/}"
    mkdir -p "$(dirname "$rel")"
    cp "$f" "$rel"
    git ls-files --error-unmatch -- "$rel" >/dev/null 2>&1 && git update-index --skip-worktree -- "$rel"
    echo "  overlay: $rel"
  done < <(find "$SRC/overlay" -type f ! -name .DS_Store -print0)
fi
echo "Gotowe."
