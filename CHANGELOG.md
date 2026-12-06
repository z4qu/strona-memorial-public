# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows [SemVer](https://semver.org/).

## [Unreleased]

## [2.0.0] - 2026-12-06

The tournament is run entirely from the admin panel, without Google Sheets.

### Added
- Admin panel `/admin/`: tournament wizard, teams and groups, schedule, results and scorers, standings, knockout stage, printable protocols, users, archiving.
- SQLite database and tournament engine (groups, standings, bracket, schedule) with tests.
- Shared edition page template `/memorial-<year>` (2026 layout) and the edition archive in v2 format.
- Web push notifications driven by the database (start, team matches, final, end of tournament).
- Announcements on the tournament page edited in the panel; database backup (`deploy.sh backup`); demo data; line-ups on the public tournament page.
- Documentation, MIT license, contribution guidelines, security policy, CI.

### Changed
- New admin panel look (dark theme, side menu and a bottom bar on phones).
- Points fixed at 3/1/0; the knockout stage is chosen with a single "starting round" field.
- The "Edition <year>" link and the list of editions come from the API; the landing page shows compact edition cards (3, then 10, then more on scroll).
- The year now uniquely identifies an edition; a second tournament with the same year is refused.

### Security
- Login (scrypt), sessions, `Origin` checks, rate limits; a security test covering every route.
- The push-server image ships without npm; Alpine and nginx packages updated.

## [1.0.0] - 2026-06-28

First Memorial: live page fed by a Google Sheet, push notifications, PWA, edition 2026 archive.
