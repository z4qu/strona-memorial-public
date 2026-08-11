# Public repository data policy

This repository is intentionally separated from production data.

Use private storage for:

- team registration records;
- contact names and phone numbers;
- payment and administrative information;
- player consent forms and signed documents;
- push subscriptions, statistics and worker state;
- feedback exports and user-agent logs.

If Google Sheets is used as a public data source, publish a separate sanitized sheet containing only tournament data needed by the frontend. Never publish registration or contact columns through a public CSV URL.

The checked-in edition fixture and report are anonymized examples for demonstrating the UI.
