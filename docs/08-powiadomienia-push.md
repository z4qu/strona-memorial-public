# 🔔 System powiadomień push — jak działa

## 10 zdarzeń powiadomień

| # | Zdarzenie | Kiedy | Typ |
|---|-----------|-------|-----|
| 1 | Turniej za godzinę | 1h przed pierwszym meczem z Google Sheets | czasowy |
| 2 | Turniej się rozpoczął | 5 min po pierwszym meczu z Google Sheets | czasowy |
| 3 | Połowa fazy grupowej | ≥50% meczów grupowych z wynikiem | Sheets |
| 4 | Zakończenie fazy grupowej | 100% meczów grupowych z wynikiem | Sheets |
| 5 | Wynik meczu grupowego | Po wpisaniu wyniku meczu grupowego | Sheets + drużynowe/globalne |
| 6 | Wynik meczu pucharowego | Po wpisaniu wyniku 1/4, 1/2, o 3., finału | Sheets |
| 7 | Finał za 30 minut | 30 min przed finałem z Google Sheets | czasowy |
| 8 | Król Strzelców | Po zakończeniu finału (lub karnych) | Sheets |
| 9 | Turniej zakończony | Po zakończeniu finału | Sheets |
| 10 | Zdjęcia z turnieju | Gdy ustawione `PHOTOS_URL_1`, `PHOTOS_URL_2`, ... | Sheets/.env |

---

## Struktura danych Google Sheets

### Arkusz wyników (gid=1026544356)
```
Faza grupowa A:   wiersze 1–15
Faza grupowa B:   wiersze 18–32
1/4 finału:       wiersze 17–20
Półfinały:        wiersze 24–25
Mecz o 3. m.:     wiersz 28
Finał:            wiersz 29
```

### Arkusz strzelców (gid=1093520244, range P1:AC121)

CSV eksportowany z całego arkusza ma **dwie tabele obok siebie**:
- Kolumny **0–13** (A–N): grupy A-D-1/2/3/4 — niesortowane
- Kolumna **14**: pusta (separator)
- Kolumny **15–28** (P–AC): **posortowany ranking** — używany przez kod

```
Kolumna 15 (P):   lp.
Kolumna 16 (Q):   Imię
Kolumna 17 (R):   Nazwisko
Kolumna 18 (S):   Drużyna
Kolumna 19–23 (T–X): gole mecz 1–5 (faza grupowa)
Kolumna 24 (Y):   suma goli fazy grupowej (ΣG)
Kolumna 25 (Z):   gole 1/4 finału
Kolumna 26 (AA):  gole półfinał
Kolumna 27 (AB):  gole finał/o 3. miejsce
Kolumna 28 (AC):  suma końcowa (ΣK)
```

> Wiersze z `lp.` niebędącym liczbą > 0 są pomijane (nagłówki grup A-D-1/2/3/4).

---

## Warunki wysłania powiadomień

### Powiadomienia czasowe
Worker pobiera harmonogram z Google Sheets (`CSV_URL`) i z niego wylicza progi czasowe:
- `pre1h` i `started`: pierwszy mecz grupowy z kolumny `godzina`
- `final30`: wiersz `Finał` w fazie pucharowej

Godziny nie są ustawiane w `.env`. Worker sprawdza czas systemowy co 30s i porównuje z progami z arkusza. Zdarzenie wysyłane tylko raz — flaga w `state.json`.

```
state.json: { "sent": { "pre1h": true, "started": true, "final30": true } }
```

### Powiadomienia z Sheets
Worker sprawdza dane CSV i porównuje z poprzednim stanem:
- **Mecze grupowe**: liczy wiersze z wypełnionymi kolumnami goals1/goals2
- **Mecze pucharowe**: sprawdza czy `goals1 !== ''` i `goals2 !== ''`, a przy karnych — czy `winner !== ''`

```
state.json: { "koResults": { "ko-ko-17": "2:1", "ko-ko-18": "0:3" } }
```

---

## Przepływ subskrypcji

```
Użytkownik klika 🔔 w menu
    ↓
Notification.requestPermission() → "granted"
    ↓
pushManager.subscribe({ applicationServerKey: VAPID_PUBLIC_KEY })
    ↓
POST /push-api/subscribe (endpoint, keys)
    ↓
subscriptions.json: [ {...sub1}, {...sub2} ]
```

## Przepływ wysyłania push

```
worker.js (co 30s):
    ↓
fetch(CSV_URL) → parseCSV() → wykryj zdarzenie
    ↓
sendPush(title, body, url)  ← server.js
    ↓
webpush.sendNotification(sub, payload)  ← dla każdego subskrybenta
    ↓
Google/Mozilla Push Service
    ↓
Service Worker (sw.js) na urządzeniu → showNotification()
```

---

## Plik state.json — przykład

```json
{
  "sent": {
    "pre1h": true,
    "started": true,
    "groupHalf": true,
    "groupDone": false,
    "final30": false,
    "topScorer": false,
    "tournamentEnd": false
  },
  "koResults": {
    "ko-ko-17": "2:1",
    "ko-ko-18": "0:3 (k. 4:5)"
  },
  "groupResults": {
    "A1": "3:1",
    "B4": "0:2"
  }
}
```

> ℹ️ Wyniki w `state.json` są auto-resetowane przed pierwszym meczem z harmonogramu w Google Sheets.

---

## Reset stanu (wyczyść state.json)

Jeśli chcesz ponownie wysłać powiadomienia (np. test):
```bash
echo '{"sent":{},"koResults":{},"groupResults":{}}' > /opt/memorial/push-server/state.json
pm2 restart push-server --update-env
```

> ⚠️ To spowoduje ponowne wysłanie wszystkich powiadomień dla spełnionych warunków.

---

## Usuwanie subskrypcji

### Usuń wszystkie subskrypcje (globalne + drużynowe)
```bash
echo '[]' > /opt/memorial/push-server/subscriptions.json
echo '[]' > /opt/memorial/push-server/subscriptions_teams.json
pm2 restart push-server --update-env
```

### Usuń tylko globalne
```bash
echo '[]' > /opt/memorial/push-server/subscriptions.json
pm2 restart push-server --update-env
```

### Usuń tylko drużynowe
```bash
echo '[]' > /opt/memorial/push-server/subscriptions_teams.json
pm2 restart push-server --update-env
```

---

## Subskrypcje drużynowe

```
Użytkownik otwiera panel powiadomień w menu (🔔)
    ↓
Zaznacza checkbox drużyny
    ↓
POST /push-api/subscribe-team { subscription, team }
    ↓
subscriptions_teams.json: [{ endpoint, teams: ["Nazwa drużyny"] }]
```

**Kto dostaje co:**
| Subskrypcja | Powiadomienia |
|---|---|
| Globalna (🌍) | KO wyniki, połowa grup, koniec grupy, finał za 30min, strzelec, koniec turnieju, zdjęcia |
| Drużynowa (checkbox) | Wyniki meczów grupowych swojej drużyny + KO |
| Globalna + drużynowa | Wszystkie globalne + mecze grupowe swojej drużyny (bez duplikatów dla KO) |

**Endpoint `/team-subs`** (GET):
```
GET /push-api/team-subs?endpoint=<endpoint_url>
→ { teams: ["Wicher", "Sparta"], globalActive: true }
```
- `teams` — lista drużyn subskrybowanych przez dany endpoint
- `globalActive` — `true` jeśli endpoint jest też w globalnej liście (`subscriptions.json`)
- Używany przez panel powiadomień do wyświetlania aktualnego statusu

**Wyłączanie powiadomień — zachowanie:**
- `🔕 Wyłącz wszystkie` → usuwa z globalnej listy + browser unsubscribe → koniec wszystkich push
- `🔕 Wyłącz globalne (drużyny zostają)` → usuwa tylko z globalnej listy, subskrypcja drużynowa pozostaje aktywna
