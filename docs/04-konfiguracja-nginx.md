# 🌐 Konfiguracja nginx

## Plik konfiguracyjny

```
/etc/nginx/sites-available/memorial
```

---

## Zastosowanie zmian

```bash
nginx -t                  # sprawdź składnię
systemctl reload nginx    # przeładuj bez downtime
```

---

## Weryfikacja

```bash
# Nagłówki bezpieczeństwa
curl -sI https://memorial.z4quuu.com/ | grep -i "x-frame\|x-content\|referrer"

# Cache sw.js (powinno być no-store)
curl -sI https://memorial.z4quuu.com/sw.js | grep -i "cache-control"

# Cache CSS (powinno być public, max-age=604800)
curl -sI https://memorial.z4quuu.com/styles.css | grep -i "cache-control"

# Push API
curl https://memorial.z4quuu.com/push-api/vapid-public-key

# SSE stream (powinno odpowiedzieć text/event-stream)
curl -sI https://memorial.z4quuu.com/push-api/stream | grep -i "content-type"
```

---

## Ważne uwagi

### Kolejność bloków location
`location /push-api/stream` musi być **przed** `location /push-api/` — nginx dopasowuje od najbardziej szczegółowego (dłuższy prefix wygrywa).

Kolejność ogólna: exact `=` → prefix szczegółowy `/push-api/stream` → prefix ogólny `/push-api/` → regex `~*`.

### SSE (Server-Sent Events)
`/push-api/stream` wymaga `proxy_buffering off` — inaczej nginx buforuje dane i eventy nie docierają do klienta na bieżąco. `proxy_read_timeout 3600s` zapobiega zamknięciu długotrwałego połączenia SSE przez nginx.

### Cloudflare a proxy
Cloudflare terminuje SSL i przekazuje HTTP do nginx na port 80. Konfiguracja nginx słucha tylko na 80 — SSL obsługuje Cloudflare.

### Cache CSS/JS a aktualizacje
CSS i JS mają cache 7 dni. Aby wymusić odświeżenie u użytkowników, zmień wersję w HTML:
```html
<link rel="stylesheet" href="styles.css?v=12.12.28.06.26">
<script src="nav.js?v=12.12.28.06.26"></script>
```

### Service Worker (sw.js)
`sw.js` ma `Cache-Control: no-store` — Cloudflare i przeglądarki zawsze pobierają świeżą wersję. Dzięki temu po deploy użytkownicy PWA otrzymują aktualizację SW przy następnej wizycie.

---

## Diagnostyka nginx

```bash
# Status serwisu
systemctl status nginx

# Logi błędów
tail -f /var/log/nginx/error.log

# Logi dostępu
tail -f /var/log/nginx/access.log | grep push-api

# Test konfiguracji
nginx -t
```

---

## ✅ Pełna konfiguracja — do skopiowania

```nginx
# ── Snippet nagłówków bezpieczeństwa — powtarzaj w każdym location z add_header!
# Nginx nie dziedziczy add_header z bloku server jeśli location ma własny add_header.
# UWAGA: plik snippetu → /etc/nginx/snippets/security-headers.conf
#
# Treść snippetu (skopiuj do pliku):
#   add_header X-Frame-Options "SAMEORIGIN" always;
#   add_header X-Content-Type-Options "nosniff" always;
#   add_header Referrer-Policy "strict-origin-when-cross-origin" always;
#   add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
#   add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
#   add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; frame-src https://www.google.com https://maps.google.com; connect-src 'self' https://docs.google.com https://api.open-meteo.com https://challenges.cloudflare.com; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'" always;

server {
    listen 80;
    server_name memorial.z4quuu.com;

    root /var/www/html/memorial;
    index index.html;

    # ── Nagłówki bezpieczeństwa (server-level — dla lokalizacji BEZ własnych add_header)
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; frame-src https://www.google.com https://maps.google.com; connect-src 'self' https://docs.google.com https://api.open-meteo.com https://challenges.cloudflare.com; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'" always;

    # ── Redirect /index.html → / ─────────────────────────────────
    if ($request_uri ~ ^/index\.html$) {
        return 301 /;
    }

    # ── SSE /stream — PRZED /push-api/ (bardziej szczegółowy) ────
    # Server-Sent Events: wyłącz buforowanie żeby eventy docierały natychmiast.
    # proxy_read_timeout 3600s — zapobiega zamknięciu długiego połączenia SSE.
    location /push-api/stream {
        proxy_pass http://127.0.0.1:3001/stream;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_http_version 1.1;
        chunked_transfer_encoding on;
    }

    # ── Push API → Node.js (port 3001) ───────────────────────────
    location /push-api/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # ── Fallback SPA / czyste URL-e ──────────────────────────────
    try_files $uri $uri.html $uri/ =404;

    # ── Service Worker — NIGDY nie cachuj ────────────────────────
    # sw.js musi być zawsze świeży — przeglądarka sprawdza go przy każdej wizycie.
    location = /sw.js {
        expires -1;
        add_header Cache-Control "no-store, no-cache, must-revalidate";
        # Powtarzamy wszystkie nagłówki bezpieczeństwa (nginx nie dziedziczy add_header z server)
        include /etc/nginx/snippets/security-headers.conf;
        access_log off;
    }

    # ── Cache statycznych plików ──────────────────────────────────
    # Grafiki i ikony – 1 rok (immutable – nie zmieniają się nigdy)
    location ~* \.(png|webp|jpg|jpeg|svg|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        include /etc/nginx/snippets/security-headers.conf;
        access_log off;
    }

    # CSS i JS – 7 dni (cache-busting przez ?v= w HTML)
    location ~* \.(css|js)$ {
        expires 7d;
        add_header Cache-Control "public";
        include /etc/nginx/snippets/security-headers.conf;
        access_log off;
    }

    # Czcionki – 1 rok (immutable)
    location ~* \.(woff2|woff|ttf)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        include /etc/nginx/snippets/security-headers.conf;
        access_log off;
    }

    # PDF – bez cache (może być aktualizowany w trakcie turnieju)
    location ~* \.pdf$ {
        expires -1;
        add_header Cache-Control "no-cache";
        include /etc/nginx/snippets/security-headers.conf;
    }
}
```

### Plik snippetu — utwórz raz na serwerze

```bash
# Utwórz snippet:
sudo mkdir -p /etc/nginx/snippets
sudo tee /etc/nginx/snippets/security-headers.conf > /dev/null << 'EOF'
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; frame-src https://www.google.com https://maps.google.com; connect-src 'self' https://docs.google.com https://api.open-meteo.com https://challenges.cloudflare.com; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'" always;
EOF

# Weryfikacja i reload:
sudo nginx -t && sudo systemctl reload nginx
```
