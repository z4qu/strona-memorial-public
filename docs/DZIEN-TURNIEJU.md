# ⚽ Dzień Turnieju — Runbook operacyjny
# I Memoriał im. Bolesława Groszkowskiego — 28.06.2026, Gwiździny

> Ten plik opisuje **co i kiedy uruchomić** w dniu turnieju oraz dzień wcześniej.
> Wszystkie komendy uruchamiaj na serwerze w katalogu aplikacji.
> Serwer: `/opt/strona-memorial/` | runtime: Docker Compose

---

## 📅 DZIEŃ PRZED (27.06.2026)

### 1. Deploy ostatniej wersji strony
```bash
cd /opt/strona-memorial
git pull
docker compose up -d --build
```
> Pobiera kod z GitHuba, buduje obrazy i restartuje kontenery.

### 2. Sprawdź czy wszystko działa
```bash
bash /opt/memorial/docs/scripts/test.sh
```
> Weryfikuje: strona HTTPS, push-server, PDF, ikony, nagłówki bezpieczeństwa, SW cache v4.

### 3. Sprawdź kontenery i logi
```bash
docker compose ps
docker compose logs --tail 80 push-server
```

### 4. Wyślij powiadomienie o zamknięciu zapisów (jeśli nie było wcześniej)
```bash
bash /opt/memorial/docs/scripts/send-signup-closed.sh --dry   # podgląd
bash /opt/memorial/docs/scripts/send-signup-closed.sh          # wyślij
```

### 5. Statystyki subskrybentów
```bash
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## 🌅 RANO W DNIU TURNIEJU (28.06.2026 ~7:00)

### 6. Reset state.json (wyzerowanie wykrytych zmian CSV)
```bash
# ⚠️ TYLKO gdy arkusz Google Sheets jest pusty / przed wpisaniem pierwszych wyników
bash /opt/memorial/docs/scripts/reset-state.sh
```
> Po resecie worker CSV wykryje "nowe" zmiany dopiero gdy wpiszesz dane w arkuszu.

### 7. Upewnij się że kontenery działają
```bash
docker compose ps
docker compose up -d
```

### 8. Sprawdź statystyki subskrybentów przed turniejem
```bash
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## 🏆 W TRAKCIE TURNIEJU

### 9. Wyślij powiadomienie "Grupy rozlosowane"
```bash
bash /opt/memorial/docs/scripts/send-groups-ready.sh --dry   # podgląd
bash /opt/memorial/docs/scripts/send-groups-ready.sh          # wyślij
```

### 10. Testowe powiadomienie push (jeśli chcesz sprawdzić)
```bash
bash /opt/memorial/docs/scripts/test-push.sh
```

### 11. Testowe powiadomienie dla drużyny
```bash
bash /opt/memorial/docs/scripts/test-push-team.sh
```

### 12. Monitorowanie logów na żywo
```bash
docker compose logs -f push-server
```

### 13. Sprawdzaj statystyki co jakiś czas
```bash
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## 🏁 PO TURNIEJU

### 14. Generuj raport końcowy HTML
```bash
bash /opt/memorial/docs/scripts/generate-report.sh --deploy
```
> Generuje `assets/raport-memorial-2026.html` dostępny pod
> `https://memorial.z4quuu.com/assets/raport-memorial-2026.html`
> oraz finalną kopię archiwalną `assets/editions/2026/raport-i-memorial-2026-final.html`, jeśli jeszcze nie istnieje.

### 15. Statystyki końcowe
```bash
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## 🚨 AWARYJNE

### Restart push-server
```bash
docker compose restart push-server
docker compose logs --tail 80 push-server
```

### Ponowny deploy z GitHuba
```bash
git pull
docker compose up -d --build
```

### Sprawdź nginx w kontenerze
```bash
docker compose exec web nginx -t
```

### Pełny test systemu
```bash
bash /opt/memorial/docs/scripts/test.sh
```

---

## 📋 Skróty — wszystkie skrypty

| Skrypt | Kiedy | Opis |
|--------|-------|------|
| `test.sh` | Po wdrożeniu | Pełny test systemu |
| `reset-state.sh` | Rano w dniu turnieju | Zeruje wykryte zmiany CSV |
| `send-signup-closed.sh` | Dzień przed | Push: "zapisy zamknięte" |
| `send-groups-ready.sh` | Rano w dniu | Push: "grupy rozlosowane" |
| `test-push.sh` | W razie potrzeby | Testowe powiadomienie globalne |
| `test-push-team.sh` | W razie potrzeby | Testowe powiadomienie drużyny |
| `check-stats.sh` | Kiedy chcesz | Podgląd statystyk subskrybentów |
| `generate-report.sh` | Po turnieju | Generuj raport HTML z wynikami |
| `hardening.sh` | Po reinstalacji | Konfiguracja bezpieczeństwa nginx |
| `migrate-paths.sh` | Jednorazowo | Migracja ścieżek + reorganizacja assets |

---

## 🔗 Przydatne adresy

| Co | URL |
|----|-----|
| Strona turnieju | https://memorial.z4quuu.com/ |
| O Memoriale | https://memorial.z4quuu.com/#o-memoriale |
| Raport końcowy | https://memorial.z4quuu.com/assets/raport-memorial-2026.html |
| Raport archiwalny 2026 | https://memorial.z4quuu.com/assets/editions/2026/raport-i-memorial-2026-final.html |
| Regulamin PDF | https://memorial.z4quuu.com/assets/pdf/Regulamin-Turnieju-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf |
| Push API health | http://localhost:3001/stats (z serwera) |

---

*Ostatnia aktualizacja: 24.06.2026 — v12.11*
