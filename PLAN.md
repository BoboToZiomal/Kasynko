# PLAN: 5 najważniejszych poprawek ruletki

Stan na: 2026-12-18, gałąź `Agenci`. Zgoda na start: 2026-12-18. Aktualne statusy są w tabeli "Do zrobienia".

## Zasady

- Kolejność zadań podaje tabela "Do zrobienia" w wyniku narady. Kod zmienia tylko jeden agent naraz.
- Zadanie zamykamy dopiero po OK od Testera.
- Merge, push i publikacja tylko po zgodzie właściciela.
- Po zmianie plików JS lub CSS trzeba podbić ich wersję: `?v=` w `docs/index.html` oraz `VER` w `docs/js/r3d-loader.js`. Importy wewnątrz `roulette3d/roulette.js` nie mają `?v=`, więc trzeba sprawdzić, czy przeglądarka nie bierze starych plików.
- Statusy: do zrobienia, w toku, u Testera, zamknięte.

## 1. Krótkie kręcenie w Live się zawiesza

- **Problem:** gdy na obrót zostaje ok. 1,7 do 2,0 s (późne wejście do rundy Live), program często nie znajduje rzutu, który zmieści się w czasie. W próbie 1,7 s 2 z 3 obrotów trwały nadal po 5 s i trzeba je było zatrzymać ręcznie. Dodatkowo przy szybkich animacjach (2,6 s) koło dostaje dodatkowy obrót jeszcze po tym, jak kulka zeszła z toru.
- **Cel:** każdy obrót kończy się na czas, a ruch kulki zgadza się z ruchem koła.
- **Kto:** Grafik 3D, potem Tester
- **Pliki:** `docs/js/roulette3d/roulette.js` (`planThrow`, wiersz 197), `docs/js/live.js` (próg w wierszu 399); w razie potrzeby `physics.js` i `config.js` w `docs/js/roulette3d/`
- **Wskazówka (poprawiona po naradzie):** w symulacji od 2,1 s w górę rzut mieścił się w czasie zawsze (po 20 prób). Live odejmuje jednak jeszcze 0,5 s (`live.js`, wiersze 395-401), więc do końca rundy musi zostać ok. 2,6 s. Sam wyższy próg nie wystarczy: gdy program nie znajdzie rzutu na czas, ma od razu pokazać wynik. Dodatkowy obrót koła to osobna poprawka.
- **Gotowe, gdy:** dla 1700, 2600 i 7200 ms i wszystkich 37 numerów kieszeń zgadza się z wynikiem, obrót (albo od razu pokazany wynik) kończy się najpóźniej 0,5 s po czasie, a dodatkowy obrót koła kończy się, zanim kulka zejdzie z toru.
- **Status:** zamknięte, OK Testera

## 2. Saldo po wyjściu w trakcie kręcenia

- **Problem:** po wyjściu z ruletki solo w trakcie obrotu górny pasek zostaje z saldem bez wygranej aż do następnego odświeżenia danych. Pieniądze są bezpieczne na serwerze, ale wygląda to jak utrata wygranej. Wniosek z kodu, do potwierdzenia przez Testera przed poprawką.
- **Cel:** pasek zawsze pokazuje prawdziwe saldo.
- **Kto:** Grafik 3D, potem Tester
- **Pliki:** `docs/js/games.js` (wiersze 947-991), `docs/js/roulette3d/roulette.js` (`dispose`)
- **Gotowe, gdy:** po wyjściu w trakcie wygranego obrotu pasek pokazuje saldo z wygraną bez odświeżania strony, a przy zwykłym obrocie wynik nie zdradza się przed zatrzymaniem kulki.
- **Status:** zamknięte, OK Testera

## 3. Utrata grafiki i zwalnianie pamięci

- **Problem:** ruletka nie obsługuje chwilowej utraty grafiki 3D (zdarza się np. na telefonach). W próbie po odzyskaniu obraz był o połowę ciemniejszy. Po zamknięciu koła jego kontekst graficzny (zasób karty graficznej) nadal żyje, więc przy częstym wchodzeniu i wychodzeniu mogą się one zbierać.
- **Cel:** koło nigdy nie zostaje czarne ani przyciemnione, a po wyjściu zwalnia zasoby.
- **Kto:** Grafik 3D, potem Tester
- **Pliki:** `docs/js/roulette3d/roulette.js`, `docs/js/games.js` (`createWheelThree`), `docs/js/live.js` (`liveWheel`); wzór: `docs/js/fx/games/crash.js`, `plinko.js`
- **Gotowe, gdy:** po wymuszonej utracie grafiki, także w trakcie obrotu, gracz widzi wynik i poprawne koło (3D albo starsze), a 20 wejść i wyjść nie daje ostrzeżeń o zbyt wielu kontekstach.
- **Status:** do zrobienia

## 4. Dźwięk na iPhonie

- **Problem:** dźwięk włącza się dopiero po odpowiedzi serwera, a nie w chwili kliknięcia. W Live obrót w ogóle nie wynika z kliknięcia. Safari może wtedy zablokować dźwięk. Wniosek z kodu, niesprawdzony na iPhonie.
- **Cel:** dźwięk działa od pierwszego obrotu.
- **Kto:** Grafik 3D, potem Tester
- **Pliki:** `docs/js/roulette3d/roulette.js` (`begin`), `docs/js/roulette3d/audio.js`, `docs/js/games.js`, `docs/js/live.js`
- **Gotowe, gdy:** na iPhonie w Safari słychać pierwszy obrót solo oraz pierwszy obrót Live po dotknięciu strony, a wyciszenie nadal działa. Potrzebny prawdziwy iPhone.
- **Status:** do zrobienia

## 5. Wygodniejszy stół do obstawiania

- **Problem:** żadnego z 49 pól nie da się wybrać klawiaturą ani czytnikiem ekranu. "Cofnij" po "2×" cofa tylko jedno pole zamiast całego podwojenia.
- **Cel:** stół da się obsłużyć bez myszy, a "Cofnij" cofa cały ostatni ruch.
- **Kto:** najpierw Grafik 3D (logika), potem Pomocnik (opisy pól, widoczne zaznaczenie), na końcu Tester
- **Pliki:** `docs/js/games.js` (wiersze 600-685 i 903-932), `docs/js/live.js` (wiersze 724-766), `docs/css/style.css`
- **Gotowe, gdy:** samą klawiaturą da się postawić zakład, zdjąć go i zakręcić, każde pole ma czytelny opis, a jedno "Cofnij" cofa całe "2×".
- **Status:** do zrobienia

## Czego nie sprawdzono

- Prawdziwej rundy Live i obrotu po zalogowaniu (nie stawiano zakładów).
- iPhone'a i Safari.
- Istniejących testów z `tests/`: na tym komputerze brakuje Node.js, programu, który je uruchamia. Żaden z przejrzanych testów ruletki nie sprawdza czasu ani ruchu obrotu.

# Wynik narady o całej stronie

Stan na: 2026-12-18. Udział: Koordynator, Grafik 3D, Tester, Pomocnik. Punkty 1-5 powyżej zostają w mocy. Plan zawiera późniejsze decyzje właściciela (sekcja niżej). Właściciel dał zgodę na start 2026-12-18. Merge, push i publikacja nadal wymagają osobnej zgody.

## Do zrobienia

Każde zadanie kończy się sprawdzeniem przez Testera. "Pewność" mówi, skąd wiemy o problemie.

| Kolejność | Zadanie | Kto | Ważność | Pewność | Status |
|---|---|---|---|---|---|
| 1 | Nr 14: osobna baza do testów | Koordynator (baza), Grafik 3D (podpięcie) | wysoka | próba | zamknięte, OK Testera |
| 2 | Nr 15: wyłączenie Ustawki 3D | Grafik 3D | wysoka | decyzja | zamknięte, OK Testera, bonus też sprawdzony |
| 3 | Nr 6: Plinko Auto i pusta plansza | Grafik 3D | wysoka | próba | zamknięte, OK Testera |
| 4 | Nr 7: gry na żywo po utracie połączenia | Grafik 3D | wysoka | próba | zamknięte, OK Testera (przerwy symulowane) |
| 5 | Nr 1: krótkie kręcenie w Live | Grafik 3D | wysoka | próba w przeglądarce | zamknięte, OK Testera |
| 6 | Nr 2 + 8: prawdziwe saldo po wyjściu z gry | Grafik 3D | wysoka | próba | zamknięte, OK Testera |
| 6a | Nr 20: drobne usterki Giełdy 24/7 | Grafik 3D | średnia | próba | zamknięte, OK Testera (szerokość 390 px do sprawdzenia przy nr 10) |
| 7 | Nr 9: puste linki i komunikat dla nowych kont | Pomocnik | wysoka | linki: strona, komunikat: kod | zamknięte, OK Testera ("Sprawdź ponownie" po akceptacji w otwartej sesji niesprawdzone) |
| 8 | Nr 10: przyciski na telefonie i tablecie | Grafik 3D | wysoka | tablet: pomiar, telefon: kod | zamknięte, OK Testera (prawdziwy telefon niesprawdzony) |
| 8a | Nr 21: stawka widoczna przy przycisku na telefonie | Grafik 3D | średnia | pomiar | zamknięte, OK Testera (prawdziwa klawiatura telefonu niesprawdzona) |
| 9 | Nr 16: usunięcie kredytu | Grafik 3D, Pomocnik | wysoka | decyzja | do zrobienia, praca wstrzymana przez właściciela 2026-12-19, stąd wznawiamy |
| 10 | Nr 11: pomoc i odpowiedzialna gra | Pomocnik | średnia | kod i źródło | do zrobienia |
| 11 | Nr 13: krótsze nazwy i porządki w tekstach | Pomocnik | średnia | pliki | do zrobienia |
| 12 | Nr 17: darmowe koło | Grafik 3D, Pomocnik | średnia | decyzja | do zrobienia |
| 13 | Nr 4: dźwięk na iPhonie | Grafik 3D, właściciel sprawdza | średnia | przypuszczenie z kodu | do zrobienia |
| 14 | Nr 5: stół ruletki bez myszy | Grafik 3D, Pomocnik | średnia | przeglądarka i kod | do zrobienia |
| 15 | Nr 3: utrata grafiki i pamięć | Grafik 3D | średnia | próba w przeglądarce | do zrobienia |
| 16 | Nr 12: ograniczenie ruchu | Grafik 3D | średnia | przeglądarka | do zrobienia |
| 17 | Nr 18: Ustawka 3D jako nowa, osobna gra | Grafik 3D | średnia | decyzja | do zrobienia |
| 18 | Nr 19: gry wczytywane jako podstrony | Grafik 3D | średnia | decyzja | do zrobienia |

### 6. Plinko Auto i pusta plansza

- **Co:** szybkie "Zatrzymaj" i ponowny "Start" może uruchomić dwie serie naraz, czyli podwójne stawianie. Przy okazji: po pierwszej kulce plansza 3D rysuje się bez końca, choć nic się nie dzieje.
- **Pliki:** `docs/js/games.js` (1679-1713, 1742, 1769-1848), `docs/js/fx/games/plinko.js` (215-226)
- **Gotowe, gdy:** przy wielokrotnym szybkim Stop/Start działa najwyżej jedna seria, a po opadnięciu kulek i zgaśnięciu kołków rysowanie ustaje. Test na podmienionych odpowiedziach serwera, bez zakładów.

### 7. Gry na żywo po utracie połączenia

- **Co:** po zerwaniu połączenia Crash dalej podnosi mnożnik, a ostrzeżenie znika. Podobnie mogą działać Ruletka Live, Blackjack Live, obie giełdy i Poker Spin.
- **Pliki:** `docs/js/live.js` (574-599, 884-887, 943-989, 1063-1066, 1326-1340, 1402, 2084-2100), `docs/js/spin.js` (118, 602-621)
- **Gotowe, gdy:** w trybie offline każda z tych gier pokazuje stały komunikat i zatrzymuje liczniki, a po powrocie sieci sama wraca do aktualnej rundy.
- **Uwaga z testu:** w Crashu mnożnik rośnie jeszcze ok. 2,5 s, zanim pojawi się komunikat. To czas ponawiania odczytu. Wypłata się nie dubluje, zostawiamy.

### 8. Saldo w pozostałych grach (razem z punktem 2)

- **Co:** Blackjack solo i Baccarat po wyjściu w trakcie rozdania mogą zostawić na pasku saldo bez wygranej. Saldo w Ustawce 3D, które zdradza wynik walki, poprawiamy w zadaniu 18, bo tryb jest na razie wyłączony.
- **Dopisane po teście Plinka (potwierdzone przez Testera):** po serii Auto albo po wyjściu w jej trakcie pasek zostaje z saldem niższym o ostatnie wygrane, np. 48,58 zamiast 48,83, aż do odświeżenia strony. W bazie saldo jest poprawne. Prawdopodobna przyczyna: `setUser` w `docs/js/app.js` (670-685) porównuje nowe saldo z poprzednim zapisanym, a nie z pokazywanym, więc nie zatrzymuje trwającego przeliczania. To może dotyczyć też innych gier. Osobno sprawdzić wyjście z Plinka (`docs/js/games.js`, `land` ok. 1750 i `onLeave`).
- **Pliki:** `docs/js/games.js` (1169-1188), `docs/js/baccarat.js` (85, 239, 289)
- **Gotowe, gdy:** po wyjściu pasek od razu pokazuje prawdziwe saldo, w trakcie animacji nie zdradza wyniku, a spóźniona odpowiedź nie nadpisuje nowszego salda. Bez zmian w bazie.

### 9. Puste linki i komunikat dla nowych kont

- **Co:** na 6 stronach linki powrotu do kasyna są puste i prowadzą do tej samej strony. Niezaakceptowane konto dostaje radę, by napisać do administratora, ale czat ma zablokowany.
- **Pliki:** `strony/gen.py` i strony z niego powstałe: `docs/gry.html`, `o-kasynie.html`, `odpowiedzialna-gra.html`, `prywatnosc.html`, `regulamin.html`, `uczciwosc.html` (37, 38, 41, 42); `docs/js/app.js` (981-982), `strony/pages/r-regulamin.html`
- **Tekst:** "Twoje konto czeka na akceptację administratora. Po akceptacji dostaniesz żetony powitalne i możesz zacząć grę. Nie musisz nic robić."
- **Gotowe, gdy:** każdy link z 6 stron otwiera właściwe miejsce, ponowne wygenerowanie stron nie psuje poprawki, a komunikat nie każe robić niczego, co jest zablokowane. Adresu kontaktowego nie dodajemy (decyzja właściciela).

### 10. Przyciski na telefonie i tablecie

- **Co:** na tablecie 1024×768 "Graj" w Crashu i "Kup" w Giełdzie 24/7 są poniżej ekranu (870 i 2037 px od góry). Na telefonie dolny pasek pomija "Idź dalej" w Przeprawie i sprzedaż na obu giełdach.
- **Pliki:** `docs/css/style.css` (625-629, 2515-2523), `docs/js/app.js` (1121-1156), `docs/js/cross.js` (82), `docs/js/live.js` (1112-1115, 1503-1524, 1885)
- **Gotowe, gdy:** przy 390 px i 1024×768 wszystkie główne akcje, także pojawiające się w trakcie gry, są widoczne bez przewijania i niczego nie zasłaniają.

### 11. Pomoc i odpowiedzialna gra

- **Co:** numer 800 199 990 jest poprawny, ale ma starą nazwę instytucji, a na stronie "Odpowiedzialna gra" w ogóle go brakuje. Strona główna obiecuje grę "bez ryzyka".
- **Pliki:** `docs/js/app.js` (643), `strony/pages/r-odpowiedzialna.html` (36), `docs/odpowiedzialna-gra.html` (78), `docs/index.html` (71)
- **Tekst:** "Ogólnopolski Telefon Zaufania „Uzależnienia”: 800 199 990" oraz "Grasz wyłącznie za darmowe żetony. Nie można ich kupić ani wymienić na pieniądze."
- **Gotowe, gdy:** numer i nazwa są takie same w obu miejscach, a obietnica "bez ryzyka" zniknęła.

### 12. Ograniczenie ruchu

- **Co:** gdy gracz ma w systemie włączone ograniczenie animacji, baner oraz ozdoby w Wieży i Przeprawie nadal się ruszają.
- **Pliki:** `docs/js/app.js` (1296-1302), `docs/css/style.css` (740-744, 1942-1955)
- **Gotowe, gdy:** przy włączonym ograniczeniu baner zmienia się tylko po kliknięciu, a ozdoby stoją.

### 13. Krótsze nazwy i porządki w tekstach

- **Pliki:** `docs/js/app.js` (901-919, 1197-1207), `docs/js/games.js` (1229, 1385, 1596, 1830), `strony/pages/r-gry.html`, `p-blackjack.html`, `p-kosci.html` i strony z nich powstałe
- **Co:**
  - Banery: usunąć nieaktualne "NOWOŚĆ" i powtórkę "Losowa gra", dodać automat Ustawka. Zamiast "poradniki do każdej gry": "Poznaj zasady wybranych gier i sprawdź swoje szanse".
  - Angielskie słowa: "Poniżej / Powyżej", "8 spółek · gra na spadek", "Auto-sprzedaż pozwala ustawić próg zysku i próg straty".
  - Krótsze nazwy (zatwierdzone): Łódzka Ustawka → Ustawka, Piekielna Kuźnia → Kuźnia, Piekielna Przeprawa → Przeprawa, Diabelskie Wiertła → Wiertła. Drezdenko kontra Chybice i pozostałe bez zmian. Wszędzie Wieża i Giełda bez "Diabelska".
  - Giełdy: zawsze odróżniamy "Giełdę" od "Giełdy 24/7".
  - Rejestracja (`supabase/schema.sql` 1114, 1120): komunikaty o limicie kont radzą "napisz do administratora", a osoba bez konta nie ma czatu. Usunąć tę radę. Zmiana w bazie: najpierw testowa, prawdziwa po zgodzie właściciela.
  - Konto czekające na akceptację (uwagi Testera): "Sprawdź ponownie" ma odpowiadać "Konto nadal czeka na akceptację.", okno rejestracji ma mówić, że żetony powitalne są po akceptacji, a pole czatu przy stole ma być zablokowane przed akceptacją. Przy teście sprawdzić też przycisk po akceptacji w otwartej sesji.
  - Limit w trybie Auto: "Minimalne saldo po odjęciu następnej stawki" i "Zatrzymano grę, bo kolejna stawka obniżyłaby saldo poniżej limitu".
  - Kości: "Podziel 99 przez szansę wyrażoną w procentach. Przy 30% mnożnik wynosi 99 ÷ 30 = 3,30."
  - Baccarat: "Krupier rozdaje wszystkim graczom karty z jednego pojemnika zwanego butem. Na początku mieści się w nim osiem talii."
  - Poradniki Blackjack i Kości: "Przed grą widzisz cyfrowy skrót ziarna serwera. Po grze kliknij „Zmień ziarno”, żeby poznać poprzednie ziarno i sprawdzić wynik."
- **Gotowe, gdy:** teksty zgadzają się z działaniem gier, te same gry nazywają się wszędzie tak samo, a nowe napisy mieszczą się przy 390 px.

### 14. Osobna baza do testów

- **Co:** lokalna kopia łączy się z prawdziwą bazą graczy, więc nie da się bezpiecznie sprawdzić zakładów ani zmian w bazie. Potrzebny drugi, pusty projekt Supabase.
- **Pliki:** `docs/config.js` (wybór bazy dla adresu lokalnego), `supabase/schema.sql` (tylko do wgrania)
- **Gotowe, gdy:** strona uruchomiona lokalnie używa wyłącznie bazy testowej, strona publiczna nadal prawdziwej, a Tester może się zalogować i postawić zakład testowy.
- **Zrobione:** projekt `kasynko-test` z czystym schematem, adres `https://tgzpqupijwusmhubupwt.supabase.co`, klucz publiczny `sb_publishable_XvUSnUhyFL3aTRhRcPdudw_1FS8F2iC`. Konta testowe są w pliku `kasynko-test-konta.txt` w folderze `Shared`, poza repo.
- **Uwaga:** testową bazę wybiera tylko adres `localhost` i `127.0.0.1`. Lokalna kopia otwarta na telefonie przez adres sieciowy (np. 192.168...) użyje prawdziwej bazy. Trzeba to rozwiązać przed testem na iPhonie (nr 4).
- **Uwaga:** zadania 16, 17 i 18 zmieniają bazę. Najpierw sprawdzamy je w bazie testowej, do prawdziwej trafiają tylko po zgodzie właściciela. Darmowy projekt zasypia po ok. tygodniu bez ruchu, wtedy trzeba go wznowić w Supabase.

### 15. Wyłączenie Ustawki 3D

- **Co:** ukryć przycisk "Ustawka 3D" do czasu, aż powstanie z niej osobna gra (zadanie 18). Zwykły automat zostaje. Kod trybu 3D zostaje w repo.
- **Pliki:** `docs/js/zule.js` (115, 165-190)
- **Gotowe, gdy:** nie da się wejść w tryb 3D, a automat działa jak dotąd.

### 16. Usunięcie kredytu

- **Co:** usunąć kredyt z menu, ekranów, panelu administratora i tekstów, a w bazie zablokować nowe wnioski, odsetki, kary i pobieranie spłat. Historia transakcji zostaje. Otwarte kredyty umarzamy, bez zabierania żetonów (zatwierdzone).
- **Pliki:** `docs/js/credit.js`, `docs/js/app.js`, `docs/js/admin.js`, `docs/js/hidden.js`, `docs/index.html`, `supabase/schema.sql` (427, 4811-4991 i powiązane)
- **Gotowe, gdy:** kredytu nie da się wziąć ani ze strony, ani wprost przez serwer, nikomu nie rosną odsetki, stary link nie daje błędu, a historia się otwiera.

### 17. Darmowe koło

- **Co:** jedno darmowe kręcenie na 24 godziny dla każdego zaakceptowanego konta. Wynik losuje serwer. Koło nie zależy od przegranych ani pustego salda i nie zachęca do powrotu po przegranej. Nagrody: od 500 do 1000 ŻK, administrator może je zmienić.
- **Pliki:** `supabase/schema.sql`, `docs/js/app.js` (promocje, 1472-1515), `docs/js/admin.js`, `docs/css/style.css`
- **Gotowe, gdy:** drugie kręcenie przed czasem odrzuca serwer, także przy dwóch kliknięciach naraz, koło staje na wylosowanej nagrodzie, saldo rośnie dokładnie o nią, a szanse są podane na ekranie.

### 18. Ustawka 3D jako nowa, osobna gra

- **Co:** własny kafelek w menu, własny adres, limity stawek i historia zamiast zapisu jako "Kości". Nie jest już trybem automatu Ustawka. Saldo ma się zmieniać dopiero po walce.
- **Pliki:** `supabase/schema.sql` (wzór: `dk_dice_roll`), `docs/js/ustawka/view.js` (35, 87, 250-261), `docs/js/app.js`, `docs/js/admin.js`, `docs/js/fair.js`
- **Gotowe, gdy:** nowe walki mają w historii własną nazwę, stare wpisy są nietknięte, uczciwość wyniku da się sprawdzić. Gra jest dostępna z menu, a w automacie nie ma już przycisku "Ustawka 3D".

### 19. Gry wczytywane jako podstrony

- **Co:** pliki gry pobierają się dopiero po wejściu na jej podstronę. Obecne adresy, np. `#/crash`, zostają, więc stare linki, logowanie i czat działają bez zmian. Na końcu, bo dotyka wszystkich gier.
- **Pliki:** `docs/index.html`, `docs/js/app.js` (1113-1171), `docs/js/boot.js`, `docs/js/games.js` (podział na gry) i pliki gier
- **Gotowe, gdy:** strona główna nie pobiera kodu gier, każda gra działa po wejściu z menu i z bezpośredniego linku, przy błędzie pobierania jest "Spróbuj ponownie", a pomiar przed i po pokazuje mniejszy start.

### 20. Drobne usterki Giełdy 24/7

- **Kto:** Grafik 3D, po zadaniu 2 + 8.
- **Co:** (1) po sprzedaży ostatniej pozycji panel "Twój portfel" zostaje ze starą treścią, bo `.gx-port {display:flex}` nadpisuje `hidden`; (2) po zmianie spółki przez chwilę widać poprzedni kurs i "kupno 0,00 · sprzedaż 0,00"; (3) po zmianie wykresu w czasie przerwy w sieci powrót trwał raz na ok. 6 prób 12-15 s zamiast poniżej 1,5 s, przyczyna nieznana.
- **Pliki:** `docs/css/style.css`, `docs/js/live.js`
- **Gotowe, gdy:** pusty portfel znika od razu, nie widać zerowych ani cudzych cen, a powrót po zmianie wykresu trwa do 3 s w 20 próbach.

### 21. Stawka widoczna przy przycisku na telefonie

- **Kto:** Grafik 3D, po zadaniu 10.
- **Co:** po przypięciu przycisków na dole przy 390 px na starcie nie widać stawki w Giełdzie, Blackjacku Live, Baccaracie, Siódemkach, Drezdenku, Ustawce i Kuźni. W Kościach i Coin Pusherze pole jest częściowo ucięte, a Ruletka Live nie pokazuje na pasku sumy zakładów.
- **Pliki:** `docs/css/style.css`, `docs/js/app.js`, `docs/js/live.js`, w razie potrzeby pliki tych gier
- **Gotowe, gdy:** w każdej z tych gier przy 390x844 gracz przed stuknięciem widzi kwotę, którą wyda, a kwota zgadza się z zapisanym zakładem.

## Odrzucone

| Pomysł | Dlaczego |
|---|---|
| Samo podniesienie progu w ruletce Live | Nie usuwa przyczyny i nie daje pewności, że rzut się znajdzie. |
| Adres kontaktowy na stronie | Decyzja właściciela. |
| Przerwa od gry ustawiana przez gracza | Decyzja właściciela. |
| Długie nazwy gier w menu | Właściciel chce krótszych. |

## Decyzje właściciela (2026-12-18)

1. Adres kontaktowy: nie dodajemy.
2. Kredyt: usuwamy.
3. Ustawka 3D: na razie wyłączamy, potem robimy z niej nową grę.
4. Przerwa od gry: nie.
5. iPhone do testu dźwięku: jest.
6. Gry wczytujemy jako podstrony (narada wcześniej to odrzuciła).
7. Dodajemy darmowe koło, nagrody 500-1000 ŻK (narada wcześniej to odrzuciła).
8. Zmieniamy bazę, żeby Ustawka miała własną historię (narada wcześniej to odrzuciła).
9. Skracamy nazwy gier, Drezdenko kontra Chybice zostaje.
10. Otwarte kredyty umarzamy.
11. Testową bazę zakłada Koordynator na koncie Supabase właściciela.

## Czego nie sprawdzono w naradzie

- Gry po zalogowaniu: lokalna kopia łączy się z prawdziwą bazą, więc nikt nie stawiał zakładów ani nie pisał na czacie.
- Zadań 6, 7 i 8 w działaniu. To wnioski z kodu, Tester potwierdza je przed poprawką.
