# Wariant bez uprawnień roota: proces nginx działa jako użytkownik nginx (uid 101),
# nasłuchuje na porcie 8080 (porty <1024 wymagają roota).
FROM nginxinc/nginx-unprivileged:1.30-alpine

# Łatki bezpieczeństwa nowsze niż obraz bazowy (root tylko na czas buildu):
#  - pakiety Alpine z repozytoriów dystrybucji,
#  - nginx z oficjalnego, stabilnego repo nginx.org (klucz podpisu jest już w obrazie). Obraz bazowy
#    nginx-unprivileged bywa kilka dni za wydaniem nginx, więc tu doprowadzamy go do najnowszej wersji stable.
#  - dynamiczne moduły nginx (geoip, image-filter, njs, xslt) są nieużywane (brak load_module) — usuwamy je,
#    co zmniejsza powierzchnię ataku i pozwala podnieść sam nginx bez wersji modułów.
USER root
RUN set -eux; \
    R="https://nginx.org/packages/alpine/v$(grep -oE '^[0-9]+\.[0-9]+' /etc/alpine-release)/main"; \
    apk upgrade --no-cache; \
    apk del --no-cache nginx-module-geoip nginx-module-image-filter nginx-module-njs nginx-module-xslt; \
    apk add --no-cache --upgrade -X "$R" nginx; \
    rm -f /etc/nginx/nginx.conf.apk-new /etc/nginx/conf.d/default.conf.apk-new; \
    nginx -v
USER nginx

COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=nginx:nginx docker/security-headers.conf /etc/nginx/security-headers.conf

COPY --chown=nginx:nginx index.html home.html memorial-2026.html memorial-2027.html historia-edycji.html historia-edycji.js styles.css nav.js sw.js manifest.json /usr/share/nginx/html/
COPY --chown=nginx:nginx assets /usr/share/nginx/html/assets
COPY --chown=nginx:nginx admin /usr/share/nginx/html/admin

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
