# 🎰 Kasynko

Prywatne kasyno online dla znajomych. Walutą są **żetony kalcyjne (ŻK)** — 1 ŻK = 0,50 zł wartości umownej.
To tylko waluta w grze: strona nie obsługuje żadnych prawdziwych płatności, saldo zmienia wyłącznie administrator.

## Co jest w środku

- **Konta graczy** — rejestracja i logowanie (hasła hashowane scryptem, sesja w ciasteczku).
- **Gry** (wynik zawsze losuje serwer przez `crypto.randomInt`, więc nie da się go podejrzeć ani zmienić w przeglądarce):
  - **Ruletka europejska** — numery, kolory, parzyste/nieparzyste, 1–18/19–36, tuziny, kolumny.
  - **Blackjack** — 6 talii, krupier stoi na 17, blackjack 3:2, podwojenie, split. Stan rozdania trzymany na serwerze.
  - **Siódemki** — automat 3-bębnowy (RTP ≈ 96,6%).
  - **Kości** — powyżej/poniżej progu, przewaga kasyna 1%.
- **Panel administratora** (`#/admin`):
  - dodawanie / odejmowanie / ustawianie salda z notatką (np. „wpłata 20 zł”),
  - blokowanie kont, nadawanie admina, reset hasła, zakładanie kont,
  - historia gier i transakcji każdego gracza, statystyki kasyna,
  - ustawienia: żetony na start, bonus dzienny, min/max stawka, wartość ŻK w zł, otwarta/zamknięta rejestracja.
- Bonus dzienny, poziomy VIP, ranking „TOP wygrane”, historia gier, pasek ostatnich wygranych.

## Uruchomienie

Wymagany **Node.js 22.13 lub nowszy** (baza to wbudowany w Node SQLite — nic więcej nie trzeba instalować).

```bash
npm install
npm start
```

Strona działa pod `http://localhost:3000`.

**Pierwsze konto założone na stronie automatycznie zostaje administratorem** — więc załóż swoje jako pierwsze.
Możesz też wskazać admina ręcznie:

```bash
npm run make-admin -- TwojaNazwa
```

albo zmiennymi środowiskowymi `ADMIN_USERNAME` (i opcjonalnie `ADMIN_PASSWORD`, żeby konto utworzyło się samo przy starcie).

### Zmienne środowiskowe

| Zmienna | Domyślnie | Opis |
|---|---|---|
| `PORT` | `3000` | port serwera |
| `DATA_DIR` | `./data` | folder z bazą danych `kasynko.db` |
| `ADMIN_USERNAME` | – | to konto zawsze będzie adminem |
| `ADMIN_PASSWORD` | – | jeśli konta `ADMIN_USERNAME` nie ma, zostanie utworzone z tym hasłem |

## Jak udostępnić znajomym

- **Ta sama sieć Wi-Fi**: uruchom `npm start` i daj znajomym adres `http://<IP-twojego-komputera>:3000`.
- **Przez internet z własnego komputera**: np. `cloudflared tunnel --url http://localhost:3000` lub `ngrok http 3000`.
- **Hosting**: dowolny serwis uruchamiający Node.js (Render, Railway, Fly.io, VPS). Ważne: baza to plik w `DATA_DIR`,
  więc ustaw ten folder na **trwałym dysku** (volume), inaczej salda znikną po restarcie.

Kopia zapasowa = skopiowanie pliku `data/kasynko.db` (przy wyłączonym serwerze).

## Testy

```bash
npm test
```
