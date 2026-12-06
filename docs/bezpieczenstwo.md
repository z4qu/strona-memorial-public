# Bezpieczeństwo

## Panel i API

- **Logowanie:** konta z hasłem min. 12 znaków (hash scrypt). Sesje w bazie jako sha256 identyfikatora; ciasteczko `mid` — `HttpOnly`, `SameSite=Strict`, `Secure`, ścieżka `/push-api`.
- **Ochrona przed CSRF:** zapisy wymagają nagłówka `Origin` z listy (`SITE_URL` + `ADMIN_ORIGINS`).
- **Limity:** logowanie 10 prób / 15 min; ciało żądania ograniczone (413).
- **Dane:** zapytania SQL parametryzowane; dane wstawiane do stron przez `textContent` (brak `innerHTML` z danymi); wydruk i strona publiczna escapują dane.
- **Trasy publiczne `/t/*`** są tylko do odczytu i nie zawierają danych osobowych.
- **Subskrypcje push:** adresy endpointów tylko ze znanych usług push (ochrona przed SSRF; dodatkowe hosty w `PUSH_ENDPOINT_HOSTS`).

## Kontenery i sieć

- nginx i serwer działają bez roota, z systemem plików tylko do odczytu, `cap_drop: ALL`, `no-new-privileges`.
- Nagłówki: CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`. Panel `/admin/` bez cache i bez indeksowania.
- Trasy techniczne (`/push-api/stats`, `test-push`) nie są dostępne z zewnątrz.
- Obraz `push-server` nie zawiera npm (mniejsza powierzchnia ataku); serwer startuje poleceniem `node server.js`.

## Kontrola przed wdrożeniem

```bash
cd push-server && npm ci && node --test           # w tym test bezpieczeństwa tras (brak dostępu bez sesji, Origin, SQLi, wycieki)
docker build --no-cache -t memorial-web -f Dockerfile .
docker build --no-cache -t memorial-push push-server
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock:ro aquasec/trivy image --severity HIGH,CRITICAL memorial-web
```

Buduj obrazy z `--no-cache`/`--pull`, żeby łatki systemowe nie pochodziły ze starej warstwy cache.

## Dane osobowe

- Kopia bazy (`/admin/backup`, `deploy.sh backup`) zawiera kontakty, płatności i hashe haseł adminów — traktuj jak sekret, trzymaj poza repozytoriami.
- Archiwum edycji nie zawiera danych osobowych.
- Dane demo i próby tylko na osobnej bazie; aktywacja turnieju wysyła powiadomienia do prawdziwych subskrybentów.
