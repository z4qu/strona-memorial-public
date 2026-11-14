# Wariant bez uprawnień roota: proces nginx działa jako użytkownik nginx (uid 101),
# nasłuchuje na porcie 8080 (porty <1024 wymagają roota).
FROM nginxinc/nginx-unprivileged:1.30-alpine

# Łatki bezpieczeństwa pakietów Alpine nowsze niż obraz bazowy (wymaga roota tylko na czas buildu)
USER root
RUN apk upgrade --no-cache
USER nginx

COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=nginx:nginx docker/security-headers.conf /etc/nginx/security-headers.conf

COPY --chown=nginx:nginx index.html home.html memorial-2026.html memorial-2027.html historia-edycji.html historia-edycji.js styles.css nav.js sw.js manifest.json /usr/share/nginx/html/
COPY --chown=nginx:nginx assets /usr/share/nginx/html/assets

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
