FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

COPY index.html home.html memorial-2026.html memorial-2027.html historia-edycji.html historia-edycji.js styles.css nav.js sw.js manifest.json /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets
