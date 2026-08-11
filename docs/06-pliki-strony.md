# 📁 Pliki strony — wdrożenie i aktualizacja

## Struktura plików

```
/var/www/html/memorial/
├── index.html          ← techniczny plik awaryjny
├── home.html           ← stała strona główna / wizytówka Memoriału
├── memorial-2027.html  ← placeholder przygotowywanej edycji 2027
├── memorial-2026.html  ← zamrożona strona edycji 2026
├── nav.js              ← nawigacja + push subscribe + PWA + feedback modal
├── styles.css          ← style
├── sw.js               ← Service Worker (push notifications) — MUSI być w root!
├── manifest.json       ← PWA manifest
├── .gitignore          ← wykluczone pliki z repozytorium
├── assets/
│   ├── raport-memorial-2026.html   ← raport turnieju
│   ├── pdf/
│   │   ├── Regulamin-Turnieju-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf
│   │   ├── Zgoda-Rodzica-Opiekuna-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf
│   │   └── Formularz-Zgloszeniowy-I-Memorial-2026.pdf
│   ├── icons/
│   │   ├── icon-192.png
│   │   └── icon-512.png
│   └── logos/
│       ├── logo-gmina-bratian.webp / .png
│       ├── logo-wicher.webp / .png
│       ├── logo-solectwo-gwizdziny.webp / .png
│       ├── logo-Klik-nml.webp / .png
│       └── logo-og-image.jpg / .png
└── docs/               ← dokumentacja (nie serwowana)
```

> ⚠️ `sw.js` **musi być w root** (`/`) — Service Worker kontroluje tylko strony w swoim zasięgu (scope). Przeniesienie do podkatalogu ograniczyłoby jego działanie.

---

## Wdrożenie plików

```bash
cd /opt/strona-memorial
git pull
docker compose up -d --build
```

> `.env` nie jest trzymany w repozytorium. Musi istnieć lokalnie na serwerze jako `push-server/.env`.

---

## Wersjonowanie CSS i JS (cache busting)

CSS i JS są cachowane przez nginx przez **7 dni**. Po zmianie pliku trzeba zmienić wersję w `home.html` oraz aktywnych plikach `memorial-ROK.html`:

```html
<!-- Zwiększ ?v=N przy każdym wdrożeniu -->
<link rel="stylesheet" href="styles.css?v=12.12.28.06.26">
<script src="nav.js?v=12.12.28.06.26"></script>
```

Aktualnie: `?v=16.27.07.26`

---

## Co się dzieje po wgraniu plików

1. `home.html` — dostępny natychmiast pod `/`, a strony edycji pod `/memorial-ROK`
2. `nav.js`, `styles.css` — do 7 dni cache w przeglądarce, chyba że zmieniono `?v=N`
3. `sw.js` — Service Worker aktualizuje się automatycznie przez przeglądarkę (sprawdza co ~24h lub przy każdej wizycie)

---

## Weryfikacja po wdrożeniu

```bash
# Test że strona odpowiada
curl -I https://memorial.z4quuu.com/
curl -I https://memorial.z4quuu.com/nav.js

# Sprawdź Service Worker
curl -I https://memorial.z4quuu.com/sw.js
# Powinno zwrócić Content-Type: application/javascript
```

---

## Aktualizacja PWA u użytkowników

Użytkownicy z zainstalowaną PWA nie muszą jej reinstalować. Przy następnej wizycie:
- `home.html` — pobrany od razu (no-cache)
- `nav.js?v=16.27.07.26` — pobrany od razu (nowy URL = nowy cache)
- Service Worker (`sw.js`) — zaktualizowany automatycznie przez przeglądarkę

> Nie jest wymagana żadna akcja ze strony użytkownika.
