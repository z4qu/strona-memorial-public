# 📚 Dokumentacja — I Memoriał im. Bolesława Groszkowskiego

Dokumentacja systemu Web Push i strony turnieju.

> Publiczna kopia repozytorium nie zawiera arkuszy rejestracyjnych, danych kontaktowych,
> produkcyjnych subskrypcji, surowych składów zawodników ani formularzy z danymi osobowymi.
> Dołączone dane edycji i raport są anonimowymi przykładami.

---

## 📂 Struktura dokumentacji

| Plik | Temat |
|------|-------|
| [01-architektura.md](01-architektura.md) | Ogólna architektura systemu |
| [02-instalacja-push-server.md](02-instalacja-push-server.md) | Instalacja serwera push na VPS |
| [03-konfiguracja-env.md](03-konfiguracja-env.md) | Konfiguracja zmiennych środowiskowych (.env) |
| [04-konfiguracja-nginx.md](04-konfiguracja-nginx.md) | Konfiguracja nginx |
| [05-pm2-autostart.md](05-pm2-autostart.md) | PM2 — zarządzanie procesem i autostart |
| [06-pliki-strony.md](06-pliki-strony.md) | Pliki strony — wdrożenie i aktualizacja |
| [07-pwa.md](07-pwa.md) | PWA — instalacja i Service Worker |
| [08-powiadomienia-push.md](08-powiadomienia-push.md) | System powiadomień push — jak działa |
| [09-testowanie.md](09-testowanie.md) | Testowanie — API, push, subskrypcje |
| [10-debugowanie.md](10-debugowanie.md) | Debugowanie — logi, błędy, diagnostyka |
| [11-aktualizacja.md](11-aktualizacja.md) | Aktualizacja strony i serwera push |
| [12-raport-turnieju.md](12-raport-turnieju.md) | Generowanie raportu PDF/HTML turnieju |
| [13-skrypty.md](13-skrypty.md) | Wszystkie skrypty — opis i użycie |
| [14-docker.md](14-docker.md) | Docker, GitHub deploy i uruchomienie przez Compose |
| [15-archiwum-edycji.md](15-archiwum-edycji.md) | Archiwum edycji i trasy |
| [16-dane-historyczne.md](16-dane-historyczne.md) | Dodawanie danych historycznych, repo danych |
| [NASTEPNY-TURNIEJ-ARCHITEKTURA.md](NASTEPNY-TURNIEJ-ARCHITEKTURA.md) | Architektura następnego turnieju |
| [CHANGELOG.md](CHANGELOG.md) | Historia zmian |
| [AI-CONTEXT.md](AI-CONTEXT.md) | 🤖 Kontekst dla AI — przeczytaj jako pierwszy |

---

## 🚀 Szybki start

### Serwer jest już uruchomiony?
```bash
docker compose ps
curl https://memorial.z4quuu.com/push-api/vapid-public-key
curl https://memorial.z4quuu.com/push-api/subscribers-count
```

### Deploy po zmianach przez GitHub:
```bash
cd /opt/strona-memorial
git pull
docker compose up -d --build
```

### Restart po zmianach serwera:
```bash
docker compose restart
```

### Test powiadomienia:
```bash
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)
curl -X POST https://memorial.z4quuu.com/push-api/test-push \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d '{"title":"Test","body":"Działa!"}'
```

---

## 🛠️ Skrypty

Pełna dokumentacja wszystkich skryptów: [13-skrypty.md](13-skrypty.md)

| Skrypt | Użycie |
|--------|--------|
| `generate-report.sh` | `bash ... generate-report.sh [--deploy]` |
| `test.sh` | `bash /opt/memorial/docs/scripts/test.sh` |
| `check-stats.sh` | `bash /opt/memorial/docs/scripts/check-stats.sh` |
| `send-groups-ready.sh` | `bash /opt/memorial/docs/scripts/send-groups-ready.sh` |
| `send-signup-closed.sh` | `bash /opt/memorial/docs/scripts/send-signup-closed.sh` |
| `reset-state.sh` | ⚠️ Przed turniejem: `bash /opt/memorial/docs/scripts/reset-state.sh` |
