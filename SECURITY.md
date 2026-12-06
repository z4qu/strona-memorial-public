# Security policy

## Reporting a vulnerability

**Do not report vulnerabilities in public issues or pull requests.** Use GitHub's private reporting:
**Security → Report a vulnerability** in this repository
(<https://github.com/z4qu/strona-memorial-public/security/advisories/new>).

Please describe what is vulnerable, steps to reproduce, the impact and, if you can, a suggested fix. Do not include real personal data.

I aim to acknowledge a report within **7 days** and to prepare a fix for critical issues within **30 days**. Reporters will be credited in the changelog if they wish.

## Supported versions

Fixes are made only for the latest version on the `main` branch.

## In scope

The server (`push-server/`), the admin panel (`admin/`), public pages, the nginx configuration and Docker images: login or `Origin` check bypass, injection (SQL, XSS), data leaks, SSRF, flaws in rate limits and headers.

## Out of scope

Attacks that require access to the server or an admin account, volumetric DoS, missing headers on third-party sites (Cloudflare, Google), dependency vulnerabilities with no demonstrated impact on the project.

## Rules for contributors

Never commit secrets, `.env` files or personal data. Description of the safeguards: [docs/security.md](docs/security.md).
