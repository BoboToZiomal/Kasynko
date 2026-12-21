# Diabełskie Kasyno

👉 **Zagraj: [diabelskiekasyno.online](https://diabelskiekasyno.online/#/)**

Prywatne kasyno dla znajomych na żetony kalcyjne (ŻK) – to tylko waluta w grze, nie prawdziwe pieniądze.

## Drezdenko kontra Chybice – warstwa prezentacji (js/nvp3d/)

Matematyka gry jest wyłącznie w bazie (`kasyno.nv_spin`, `dk_nvp_spin`, `dk_slot_bonus_next`). Strona tylko pokazuje wynik:

- `docs/js/nvp.js` – panel gry, zapytania do serwera (`fetchSpin` / `fetchNext` = granica „wynik z serwera → animacja”), tryb auto, wznawianie bonusu.
- `docs/js/nvp3d/events.js` – sekwencer: odpowiedź serwera → kolejka zdarzeń (`reels`, `wilds`, `battle`, `lineWins`, `scatter`, `bonusIntro`, `bonusTotal`, `retrigger`, `bonusEnd`, `result` z progiem wygranej).
- `docs/js/nvp3d/player.js` – odtwarzanie kolejki na jednej osi czasu GSAP (etykiety faz, turbo ×3, pominięcie fazy). „Szybkie animacje” = turbo: wszystko ~3× szybciej, a walka i wielka wygrana dodatkowo w wersji skróconej; autoplay gra przez ten sam sekwencer.
- `docs/js/nvp3d/reels.js` – bębny w WebGL (to samo płótno co scena, drugi przebieg w prostokącie siatki): atlas symboli z rysunków SVG, rozmycie ruchu, sprężyste zatrzymanie, napięcie przy 2 znakach BITKA, karty żuli z portretem postaci, animacje wygranych symboli. Siatka DOM zostaje pod spodem jako przezroczysta warstwa (odznaki mnożników, walka) i jako zapas bez WebGL. Tap w bębny albo spacja pomija bieżącą fazę.
- `docs/js/nvp3d/battle.js` – BITKA (walka mnożników) w 3D: przyciemnienie planszy, zbliżenie kamery, ciosy i uniki, iskry, komiksowe napisy, spowolnienie przy KO, mnożniki przeciwnika lecą do zwycięzcy i się mnożą. Zwycięzca i łączny mnożnik zawsze pochodzą z odpowiedzi serwera (`battle.winner`, `battle.total`). Bez WebGL działa stara walka 2D.
- `docs/js/nvp3d/bigwin.js` – wielkie wygrane: progi względem stawki (Duża ≥15×, Mega ≥40×, Epicka ≥100×, Diabelska ≥500×, MAX 10 000×), licznik nabija się od zera i przechodzi przez kolejne progi (napis, kolor, fanfara, wstrząs), mój zawodnik tańczy, drugi łapie się za głowę. Tap/spacja: pierwszy raz końcowa kwota, drugi raz koniec. Wygrana ≤ koszt spinu nie jest świętowana (tylko cicha kwota „Zwrot”). Kwota i próg pochodzą z odpowiedzi serwera.
- `docs/js/nvp3d/fx.js` – efekty WebGL (trzeci przebieg): deszcz złotych monet i żetonów ŻK z fizyką (obrót, odbicia, stos na dole; InstancedMesh + pula obiektów, liczba zależna od jakości i prefers-reduced-motion), fajerwerki, promienie i winieta w jednym pełnoekranowym przebiegu.
- `docs/js/nvp3d/bonus.js` – BITKA jako darmowe spiny: ekran „BITKA!” z odliczaniem liczby spinów, licznik spinów i łącznej wygranej bonusu nad bębnami (widoczny przez cały bonus), retrigger „+5 SPINÓW!” z osobną animacją, na końcu podsumowanie z wielkim licznikiem albo (od 15× stawki) ekran wielkiej wygranej. Liczba spinów, suma i wygrana pochodzą z odpowiedzi `dk_slot_bonus_next`.
- `docs/js/nvp3d/ustawka.js` – scena bonusu „nocna ustawka”: płonące beczki (i ognisko na środku na telefonie), girlanda żarówek, publiczność schodząca się z boków i wiwatująca przy wygranych; ogień i iskry to jedna chmura punktów, publiczność – InstancedMesh. Wraca do zwykłej sceny po bonusie.
- `docs/js/nvp3d/quality.js` – automatyczne obniżanie jakości grafiki przy spadku FPS.
- `docs/js/nvp-audio.js` – muzyka i warstwy dźwięku (Web Audio, bez plików): muzyka dnia i osobny utwór nocnej ustawki w czasie bitki (z gwarem publiczności i trzaskiem ognia), szum kręcenia bębnów i narastanie przy napięciu, gong i bojowe bębny przy walce, wiwaty tłumu, ściszenie muzyki na czas wielkiej wygranej. Krótkie efekty gra wspólny `sound.js`. Wszystko idzie za globalnym przyciskiem dźwięku strony; głośność muzyki ma osobny suwak w panelu gry (zapamiętywany). Muzyka zatrzymuje się przy ukrytej karcie i po wyjściu z gry.
- `docs/js/nvp3d/debug.js` – tryb DEBUG: sztuczne wyniki w kształcie odpowiedzi serwera (dziki bęben, walka, każdy próg wygranej, bonus, retrigger, max win). Działa tylko na `localhost`/`127.0.0.1` z `?debug=1`, np. `http://127.0.0.1:3400/?debug=1#/nvp`; na domenie produkcyjnej plik nie jest nawet pobierany.

Testy: `node tests/nvp-sequencer.test.mjs`.

### Scena 3D i własne modele postaci (.glb)

Scena (`docs/js/nvp3d/scene.js`, `town.js`, `fighter.js`) działa bez żadnych plików – rysuje miasteczko i postacie zastępcze.
Żeby podmienić postacie na własne modele:

1. Wrzuć pliki do `docs/assets/nvp/`:
   - `mietek.glb` – Makulacha z Drezdenka (stoi z lewej, z piłą mechaniczną),
   - `rysiek.glb` – Binek z Chybic (stoi z prawej, w rękawicach bokserskich).
2. W `docs/assets/nvp/models.json` ustaw `true` przy pliku, który dodajesz, np. `{ "mietek": true, "rysiek": true }`
   (dzięki temu strona nie pyta o nieistniejące pliki i konsola zostaje czysta).

Wymagania dla pliku `.glb` (glTF 2.0, binarny):

| Klip (nazwa animacji) | Kiedy grany | Pętla |
|---|---|---|
| `idle` | spoczynek (wymagany) | tak |
| `taunt` | wybór strony, wejście w bonus | nie |
| `punch` | cios piłą lub prawy prosty | nie |
| `hit` | oberwanie | nie |
| `dodge` | unik | nie |
| `ko` | nokaut – postać zostaje na ziemi, aż gra każe wstać | nie (ostatnia klatka trzymana) |
| `victory` | wygrana walka, duża wygrana | nie |
| `cheer` | kibicowanie przy wygranej | nie |

- Nazwy klipów małymi literami; przedrostek eksportera typu `Armature|idle` jest w porządku.
- Postać stoi stopami w punkcie (0, 0, 0), oś Y w górę, przodem do +Z (domyślne ustawienia eksportu glTF z Blendera).
- Skala dowolna – wysokość jest dopasowywana automatycznie.
- Model z kośćmi (skinning) i wypalonymi animacjami; tekstury osadzone w `.glb`; bez kompresji Draco/Meshopt.
- Zalecane: do ~15 tys. trójkątów i ~2 MB na postać (telefony).
- Brakujący klip (oprócz `idle`) zastępowany jest przez `idle`. Plik bez `idle` jest pomijany i zostaje postać zastępcza.
