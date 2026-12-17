# Silnik efektów (`js/fx/`)

Wspólna oprawa wygranych dla wszystkich gier. Działa **wyłącznie w warstwie prezentacji**: zawsze pokazuje wynik,
który serwer już zwrócił. Nie zmienia matematyki, wypłat, RTP ani losowań.

## Ładowanie

- `js/fx-loader.js` (klasyczny skrypt, ~2 KB gzip) ładuje się na każdej stronie. Udostępnia globalny obiekt `FX`
  z ustawieniami i z funkcjami-pośrednikami.
- Moduł `js/fx/index.js` razem z three.js i GSAP pobiera się **dopiero przy pierwszym efekcie** w grze.
  Strona główna i profil go nie pobierają.
- Moduł wczytuje się tylko przez `FX.load()` (URL z `?v=`). Bezpośredni `import` utworzyłby drugą kopię silnika.

## Użycie w grze

```js
// po odpowiedzi serwera (kwoty w groszach); el – scena gry, z której lecą monety
FX.win({ payout: r.payout, bet: r.bet, el: stageEl });
```

- **Przegrana i zwrot** (wypłata ≤ stawki): brak efektu.
- **Zwykła wygrana:** monety, iskry i fajerwerki. Ich liczba rośnie z mnożnikiem.
- **Wielka wygrana (od 15×):** pełny ekran z licznikiem przechodzącym przez kolejne progi. Tapnięcie albo spacja
  przeskakuje do kwoty końcowej.

| Próg      | Od mnożnika |
|-----------|-------------|
| Duża      | 15×         |
| Mega      | 40×         |
| Epicka    | 100×        |
| Diabelska | 500×        |
| MAX       | maksimum gry (`capped` / `maxX`) |

### Opcje `FX.win`

- `cost`: koszt, jeśli różni się od stawki (np. kupiony bonus).
- `capped`: wypłata trafiła w limit gry.
- `maxX`: maksymalny mnożnik gry.
- `big: false`: bez ekranu wielkiej wygranej.

Gry, które pokazują wynik przez wspólne `resultPop(host, { mult, payout, kind, bet })` (js/games.js),
dostają to automatycznie, razem z żetonami lecącymi do salda. Opcje `resultPop`:

- `bet`: stawka albo koszt (domyślnie `payout / mult`).
- `fx: false`: gra ma własną oprawę wygranej (Drezdenko).

Jeśli `kind` to `'win'`, a wypłata ≤ stawki, okienko zmienia się samo na „zwrot” (`push`): bez świętowania.

## Interfejs (lekki moduł `hud.js`: GSAP, bez three.js)

- `FX.toBalance({ from, payout, bet })`: żetony ŻK lecą z miejsca wygranej do salda w nagłówku. Ich liczba rośnie
  z mnożnikiem. Przy saldzie pojawia się „+kwota”.
- `FX.toBalance({ from, amount, n })`: to samo dla bonusu, rakebacku i nagrody za osiągnięcie.
  `from` to element albo `{ x, y }`.
- `FX.vipUp({ level, index, bonusMult, next, nextBonusMult })`: ekran awansu VIP. Jest jednorazowy, bez pętli,
  i czeka, aż skończy się ekran wielkiej wygranej. Odpala go samo `setUser()`, gdy serwer zwróci wyższy poziom VIP.

## Pojedyncze efekty

Wszystkie zwracają Promise.

- `FX.coinRain({amount, duration, chips})`
- `FX.fireworks({bursts, colors, el})`
- `FX.explosion(x, y, {size})`
- `FX.sparks(x, y, {n, color})`
- `FX.confetti()`
- `FX.shake(siła, {el})`
- `FX.flash(kolor, siła)`
- `FX.counter(el, od, do, {duration})`
- `FX.bigWin({multiplier, amount})`
- `FX.clear()`

## Ustawienia (Profil → „Efekty i animacje”, zapisywane na urządzeniu)

| Funkcja | Zwraca |
|---------|--------|
| `FX.level()` | `'full'`, `'lite'` albo `'off'`. Przy `prefers-reduced-motion` domyślnie `'lite'`. |
| `FX.reduced()` | `true` przy poziomie lekkim lub wyłączonym. Wtedy nie ma wstrząsów, błysków ani ruchów kamery. |
| `FX.turbo()` | `true` przy włączonych „Szybkich animacjach” (ok. 3× krócej). |
| `FX.fast('dk.<gra>.fast')` | Własny przełącznik szybkości gry, a jeśli gracz go nie ustawił – ustawienie z profilu. |

## Pliki

| Plik | Zawartość |
|------|-----------|
| `tiers.js` | Progi wygranych (wspólne z Drezdenkiem) i `intensity()`. |
| `particles.js` | Cząsteczki: monety i żetony ŻK, fajerwerki, iskry, wybuchy, dym, konfetti. Pule obiektów i InstancedMesh, bez alokacji w pętli. |
| `overlay.js` | Jedna przezroczysta warstwa WebGL nad stroną. Renderuje tylko w trakcie efektu i ma automatyczną jakość według FPS. |
| `quality.js` | Regulator jakości: rozdzielczość, cienie, liczba cząsteczek. Używają go też ruletka 3D i Drezdenko. |
| `bigwin.js` | Oś czasu ekranu wielkiej wygranej (GSAP). |
| `hud.js` | Żetony do salda, „+kwota”, ekran awansu VIP (pula elementów DOM, GSAP). |
| `demo.js` | Strona testowa, działa tylko na localhost z `?fx-demo=1`. |
