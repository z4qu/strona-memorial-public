# Security

## Panel and API

- **Login:** accounts with a password of at least 12 characters (scrypt hash). Sessions are stored in the database as the sha256 of the session id; the `mid` cookie is `HttpOnly`, `SameSite=Strict`, `Secure`, path `/push-api`.
- **CSRF protection:** writes require an `Origin` header from the allowed list (`SITE_URL` + `ADMIN_ORIGINS`).
- **Limits:** login 10 attempts / 15 min; request body size is capped (HTTP 413).
- **Data handling:** SQL queries are parameterised; data goes into pages via `textContent` (no `innerHTML` with data); print output and public pages escape data.
- **Public `/t/*` routes** are read-only and contain no personal data except player names in line-ups (as in the 2026 edition).
- **Push subscriptions:** endpoint hosts are restricted to known push services (SSRF protection; extra hosts via `PUSH_ENDPOINT_HOSTS`).

## Containers and network

- nginx and the server run unprivileged, with a read-only filesystem, `cap_drop: ALL` and `no-new-privileges`.
- Headers: CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`. The `/admin/` panel is not cached or indexed.
- Technical routes (`/push-api/stats`, `test-push`) are not reachable from outside.
- The `push-server` image ships without npm (smaller attack surface); the server starts with `node server.js`.

## Pre-deployment checks

```bash
cd push-server && npm ci && node --test           # includes the route security test (no access without a session, Origin, SQLi, leaks)
docker build --no-cache -t memorial-web -f Dockerfile .
docker build --no-cache -t memorial-push push-server
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock:ro aquasec/trivy image --severity HIGH,CRITICAL memorial-web
```

Build images with `--no-cache` / `--pull` so system patches do not come from a stale cache layer. The same checks are available as a manually triggered GitHub workflow ("Docker images").

## Personal data

- A database backup (`/admin/backup`, `deploy.sh backup`) contains contacts, payments and admin password hashes — treat it as a secret and keep it outside repositories.
- The edition archive contains no personal data.
- Demo data and trial runs belong on a separate database; activating a tournament sends notifications to real subscribers.
