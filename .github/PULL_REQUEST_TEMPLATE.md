## What and why

<!-- Short description of the change and the reason. Link the issue: Closes #… -->

## How to verify

<!-- Steps or commands; for visual changes attach screenshots (desktop and a 360 px phone) -->

## Checklist

- [ ] Tests pass (`cd push-server && node --test`, `node --test admin/bracket-ascii.test.js`)
- [ ] No `innerHTML` with data, no new dependencies without justification
- [ ] No secrets, `.env` files, database copies or personal data
- [ ] Documentation / CHANGELOG updated (if the change is visible to users)
- [ ] Changes to `auth/`, `docker/`, `Dockerfile` are described above
