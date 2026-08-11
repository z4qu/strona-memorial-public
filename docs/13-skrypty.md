# 🛠️ Skrypty — dokumentacja

Wszystkie skrypty znajdują się w `/opt/memorial/docs/scripts/`.

---

## 📋 Przegląd skryptów

| Skrypt | Opis | Kiedy uruchamiać |
|--------|------|------------------|
| `generate-report.sh` | Generowanie raportu turnieju HTML | Przed/w trakcie/po turnieju |
| `test.sh` | Pełny test systemu | Po wdrożeniu |
| `check-stats.sh` | Podgląd statystyk push-serwera | Diagnostyka |
| `test-push.sh` | Testowe powiadomienie push (globalne) | Test push |
| `test-push-team.sh` | Testowe powiadomienie push dla drużyny | Test push drużynowy |
| `send-groups-ready.sh` | Powiadomienie: grupy rozlosowane | Dzień turnieju — po losowaniu |
| `send-signup-closed.sh` | Powiadomienie: zapisy zamknięte | Po zamknięciu zapisów |
| `reset-state.sh` | Reset state.json (wyzerowanie wykrytych zmian) | ⚠️ Przed turniejem |
| `hardening.sh` | Utwardzenie bezpieczeństwa serwera | ⚠️ Jednorazowe |
| `migrate-paths.sh` | Migracja katalogów do /opt/memorial/ | ⚠️ Jednorazowe |

## 📊 generate-report.sh

Generuje pełny raport HTML turnieju. Szczegóły w [12-raport-turnieju.md](12-raport-turnieju.md).

```bash
bash /opt/memorial/docs/scripts/generate-report.sh            # podgląd → /tmp/
bash /opt/memorial/docs/scripts/generate-report.sh --deploy   # publikacja na stronie
```

Przy publikacji skrypt aktualizuje bieżący raport `assets/raport-memorial-2026.html`, ale archiwalnego raportu edycji `assets/editions/2026/raport-i-memorial-2026-final.html` nie nadpisuje, jeśli już istnieje.

---

## 🧪 test.sh

Pełny test systemu — sprawdza API, nginx, serwer push i subskrypcje.

```bash
bash /opt/memorial/docs/scripts/test.sh
```

---

## 📈 check-stats.sh

Podgląd statystyk push-serwera: liczba subskrybentów, wysłane powiadomienia, logi.

```bash
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## 🔔 test-push.sh

Wysyła testowe powiadomienie push do wszystkich subskrybentów.

```bash
bash /opt/memorial/docs/scripts/test-push.sh
```

---

## 🔔 test-push-team.sh

Wysyła testowe powiadomienie push skierowane do konkretnej drużyny.

```bash
bash /opt/memorial/docs/scripts/test-push-team.sh
```

---

## 📣 send-groups-ready.sh

Wysyła powiadomienie push że grupy zostały rozlosowane. Uruchamiaj ręcznie w dniu turnieju po losowaniu.

```bash
bash /opt/memorial/docs/scripts/send-groups-ready.sh
```

---

## 📣 send-signup-closed.sh

Wysyła powiadomienie push że zapisy zostały zamknięte.

```bash
bash /opt/memorial/docs/scripts/send-signup-closed.sh
```

---

## ⚠️ reset-state.sh

Resetuje `state.json` — zeruje pamięć push-workera o wykrytych zmianach w CSV.

> **UWAGA:** Uruchamiaj tylko gdy arkusz jest pusty lub tuż przed turniejem, gdy chcesz żeby system świeżo wykrył wszystkie wyniki.

```bash
bash /opt/memorial/docs/scripts/reset-state.sh
```

---

## 🔒 hardening.sh

Jednorazowe utwardzenie bezpieczeństwa serwera (firewall, fail2ban, itp.).

> **UWAGA:** Jednorazowe — nie uruchamiać ponownie.

---

## 🔄 migrate-paths.sh

Jednorazowa migracja katalogów serwera do struktury `/opt/memorial/`.

> **UWAGA:** Jednorazowe — już wykonane.
