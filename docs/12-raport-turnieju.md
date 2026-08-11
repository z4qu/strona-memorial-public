# 📊 Raport turnieju

Skrypt `generate-report.sh` generuje pełny raport HTML turnieju na podstawie danych z Google Sheets (CSV).

---

## 📁 Lokalizacja

```
/opt/memorial/docs/scripts/generate-report.sh
```

---

## 🚀 Użycie

### Podgląd (bez publikacji)
```bash
bash /opt/memorial/docs/scripts/generate-report.sh
```
Generuje HTML do `/tmp/raport-memorial-2026.html`.

Podgląd w przeglądarce:
```bash
python3 -m http.server 8888 --directory /tmp
# Otwórz: http://YOUR_SERVER_IP:8888/raport-memorial-2026.html
```

### Publikacja na stronie
```bash
bash /opt/memorial/docs/scripts/generate-report.sh --deploy
```
Kopiuje HTML do `/var/www/html/memorial/assets/raport-memorial-2026.html`.
Jeśli archiwalny raport edycji jeszcze nie istnieje, zapisuje też kopię finalną:
`/var/www/html/memorial/assets/editions/2026/raport-i-memorial-2026-final.html`.
Istniejący plik archiwalny nie jest nadpisywany.

Dostępny pod adresem:
```
https://memorial.z4quuu.com/assets/raport-memorial-2026.html
https://memorial.z4quuu.com/assets/editions/2026/raport-i-memorial-2026-final.html
```

---

## 📋 Zawartość raportu

| Strona | Sekcja |
|--------|--------|
| 1 | Lista drużyn (12 zespołów) |
| 2 | Harmonogram — Grupa A |
| 3 | Harmonogram — Grupa B |
| 4 | Harmonogram — Faza pucharowa |
| 5 | Wyniki Grupy A |
| 6 | Tabela Grupy A |
| 7 | Wyniki Grupy B |
| 8 | Tabela Grupy B |
| 9 | Faza Pucharowa |
| 10 | Podium + Klasyfikacja Generalna |
| 11 | Klasyfikacja Strzelców (TOP 10) |
| 12 | Statystyki drużynowe |
| 13 | Statystyki ogólne |

---

## 🖼️ Loga i QR

- Loga × 4 zakodowane jako base64 (Gmina Bratiań, KS Wicher, Sołectwo Gwiździny, Klik NML)
- QR code linkujący do `memorial.z4quuu.com` — wymaga `python3-qrcode` (`apt install python3-qrcode`)
- Stopka na każdej stronie: `I Memoriał im. Bolesława Groszkowskiego • Gwiździny, 28.06.2026` + `© 2026 Jan Gawiński · z4quuu`

---

## 📦 Źródła danych

| Dane | Źródło |
|------|--------|
| Wyniki, tabele, drużyny | `https://memorial.z4quuu.com/push-api/csv?type=results` |
| Strzelcy | `https://memorial.z4quuu.com/push-api/csv?type=scorers` |

---

## 🔄 Workflow podczas turnieju

1. Przed turniejem: `generate-report.sh` — sprawdź czy dane się ładują
2. W trakcie: uruchamiaj co jakiś czas `--deploy` — raport aktualizuje się na żywo
3. Po zakończeniu: ostatni `--deploy` — pełny raport z podium, strzelcami, statystykami
