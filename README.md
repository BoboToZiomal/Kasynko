# Diabełskie Kasyno

👉 **Zagraj: [diabelskiekasyno.online](https://diabelskiekasyno.online/#/)**

Prywatne kasyno dla znajomych na żetony kalcyjne (ŻK) – to tylko waluta w grze, nie prawdziwe pieniądze.

## Drezdenko kontra Chybice – warstwa prezentacji (js/nvp3d/)

Matematyka gry jest wyłącznie w bazie (`kasyno.nv_spin`, `dk_nvp_spin`, `dk_slot_bonus_next`). Strona tylko pokazuje wynik:

- `docs/js/nvp.js` – panel gry, zapytania do serwera (`fetchSpin` / `fetchNext` = granica „wynik z serwera → animacja”), tryb auto, wznawianie bonusu.
- `docs/js/nvp3d/events.js` – sekwencer: odpowiedź serwera → kolejka zdarzeń (`reels`, `wilds`, `battle`, `lineWins`, `scatter`, `bonusIntro`, `retrigger`, `bonusEnd`, `result` z progiem wygranej).
- `docs/js/nvp3d/player.js` – odtwarzanie kolejki na jednej osi czasu GSAP (etykiety faz, turbo ×3, pominięcie fazy).
- `docs/js/nvp3d/quality.js` – automatyczne obniżanie jakości grafiki przy spadku FPS.
- `docs/js/nvp3d/debug.js` – tryb DEBUG: sztuczne wyniki w kształcie odpowiedzi serwera (dziki bęben, walka, każdy próg wygranej, bonus, retrigger, max win). Działa tylko na `localhost`/`127.0.0.1` z `?debug=1`, np. `http://127.0.0.1:3400/?debug=1#/nvp`; na domenie produkcyjnej plik nie jest nawet pobierany.

Testy: `node tests/nvp-sequencer.test.mjs`.
