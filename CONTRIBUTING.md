# Contributing

Thanks for wanting to help! The notes below make a change easy to accept.

## Before you start

- Report a bug or an idea as an **issue** (templates are provided). Discuss larger changes in an issue first.
- **Do not report security vulnerabilities publicly** — see [SECURITY.md](SECURITY.md).
- The [code of conduct](CODE_OF_CONDUCT.md) applies.

## Environment

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js
```

Site: <http://localhost:8082>, admin panel: <http://localhost:8082/admin/>. For testing over HTTP set `SITE_URL=http://localhost:8082` and `COOKIE_SECURE=0` in `push-server/.env`. Demo data: see [docs/deployment.md](docs/deployment.md).

Tests (Node 24):

```bash
cd push-server && npm ci && node --test
node --test admin/bracket-ascii.test.js
```

## Code guidelines

- **Server:** no new dependencies without justification (we use the built-in `node:sqlite`, `node:test`, `node:crypto`). Tournament logic in pure functions (`push-server/tournament/`), queries in `db/repo/`, rules in `service/`, thin routes. New behaviour comes with a test.
- **Panel and pages:** plain JS, no libraries or bundler. **No `innerHTML` with data** — insert data with `textContent` / `Admin.el`. Details: [admin/contract.md](admin/contract.md).
- **Security:** do not weaken session checks, `Origin` checks, rate limits or headers; describe changes to `auth/`, `docker/` and `Dockerfile` in the PR.
- **Language:** the site UI is in Polish; documentation and new code comments in English (existing Polish comments are fine to leave).
- Points in standings are fixed at 3/1/0.

## What never to commit

`.env` files, keys and tokens, database copies (`*.db`), names, phone numbers, payment data, rosters with names, reports with personal data. Real data lives in a separate private repository.

## Commits and pull requests

- Small, focused PRs. Commit messages in the imperative, ideally `type(scope): description` (e.g. `feat(admin): …`, `fix(tournament): …`, `docs: …`, `security: …`).
- Before opening a PR: tests pass, explain what and why, attach screenshots for visual changes (desktop and a 360 px phone).
- Update the documentation in `docs/` and [CHANGELOG.md](CHANGELOG.md) when a change is visible to users.
- Docker images: build with `--no-cache` before judging vulnerabilities (the "Docker images" workflow is run manually from the Actions tab).

## License

By submitting a change you agree to license it under the [MIT license](LICENSE).
