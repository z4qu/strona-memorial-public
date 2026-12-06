# Polityka bezpieczeństwa

## Zgłaszanie luk

**Nie zgłaszaj luk w publicznych issue ani PR.** Użyj prywatnego zgłoszenia GitHub:
**Security → Report a vulnerability** w tym repozytorium
(<https://github.com/z4qu/strona-memorial-public/security/advisories/new>).

Opisz: co jest podatne, kroki odtworzenia, wpływ i — jeśli możesz — propozycję poprawki. Nie podawaj prawdziwych danych osobowych.

Odpowiedź: staram się potwierdzić zgłoszenie w ciągu **7 dni**, a poprawkę krytycznych luk przygotować w ciągu **30 dni**. Autorów zgłoszeń wymienię w historii zmian, jeśli sobie tego życzą.

## Obsługiwane wersje

Poprawki dotyczą tylko najnowszej wersji z gałęzi `main`.

## W zakresie

Serwer (`push-server/`), panel admina (`admin/`), strony publiczne, konfiguracja nginx i obrazy Docker: obejście logowania i sprawdzania `Origin`, wstrzyknięcia (SQL, XSS), wycieki danych, SSRF, błędy w limitach i nagłówkach.

## Poza zakresem

Ataki wymagające dostępu do serwera lub konta admina, ataki DoS wolumetryczne, brak nagłówków na stronach zewnętrznych (Cloudflare, Google), podatności w zależnościach bez wykazanego wpływu na projekt.

## Zasady dla autorów zmian

Nie commituj sekretów, plików `.env` ani danych osobowych. Opis zabezpieczeń: [docs/bezpieczenstwo.md](docs/bezpieczenstwo.md).
