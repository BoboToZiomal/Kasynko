# 😈 Diabełskie Kasyno

Prywatne kasyno online dla znajomych. Walutą są **żetony kalcyjne (ŻK)**: 1 ŻK = 0,50 zł wartości umownej.
To tylko waluta w grze. Strona nie obsługuje prawdziwych płatności, a saldo zmienia wyłącznie administrator.

**Gry:** Crash, Ruletka europejska, Blackjack, Siódemki (automat), Kości.
**Do tego:** konta graczy, panel administratora, bonus dzienny, poziomy VIP, ranking, historia gier.

## Jak to działa

- **Strona** (folder `public/`) to zwykłe pliki HTML/JS/CSS hostowane za darmo na **GitHub Pages**.
- **Baza danych** to darmowy projekt **Supabase**. Trzyma konta, salda i historię. Co ważne, **cała logika gier**
  (losowanie, wypłaty, blackjack, crash) działa w bazie jako funkcje SQL (`supabase/schema.sql`).
  Przeglądarka tylko je wywołuje, więc nikt nie podejrzy ani nie zmieni wyniku.
- Losowanie korzysta z kryptograficznego generatora (`gen_random_bytes`).

## Uruchomienie (jednorazowo, ok. 10 minut)

### 1. Baza danych – Supabase
1. Załóż darmowe konto na [supabase.com](https://supabase.com) i kliknij **New project** (dowolna nazwa, region np. Frankfurt).
2. W projekcie otwórz **SQL Editor** → **New query**.
3. Skopiuj **całą** zawartość pliku [`supabase/schema.sql`](supabase/schema.sql), wklej i kliknij **Run**.
   Powinno się pokazać „Success. No rows returned”.
4. Wejdź w **Project Settings → API Keys** (albo **Data API**) i skopiuj:
   - **Project URL**, np. `https://abcdefghijkl.supabase.co`
   - klucz **publishable** (`sb_publishable_…`) albo, w starszych projektach, **anon public** (`eyJ…`).

> ⚠️ Nigdy nie używaj klucza **secret** / **service_role**. Klucz publishable/anon jest publiczny z założenia.

### 2. Połączenie strony z bazą
Na GitHubie otwórz plik [`public/config.js`](public/config.js), kliknij ✏️ (Edit) i wklej obie wartości:

```js
window.DK_CONFIG = {
  supabaseUrl: 'https://abcdefghijkl.supabase.co',
  supabaseKey: 'sb_publishable_xxxxxxxxxxxxxxxx',
};
```

Zapisz przyciskiem **Commit changes** (bezpośrednio do gałęzi `main`).

### 3. Włączenie GitHub Pages
1. W repozytorium: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Kod musi być na gałęzi `main`. Każdy push do `main` automatycznie publikuje stronę
   (zakładka **Actions** → „Publikacja na GitHub Pages”).
3. Strona będzie pod adresem **https://bobotoziomal.github.io/Kasynko/**

### 4. Pierwsze konto = administrator
Wejdź na stronę i **załóż swoje konto jako pierwsze**. Pierwsze konto automatycznie dostaje uprawnienia administratora.
Potem wyślij link znajomym, żeby założyli swoje konta.

Gdybyś chciał nadać admina komuś innemu ręcznie, uruchom w Supabase (SQL Editor):

```sql
update kasyno.users set is_admin = true where username = 'NazwaGracza';
```

## Panel administratora

Zakładka **Panel admina** (widoczna tylko dla adminów):

- **Gracze**: dodawanie, odejmowanie i ustawianie salda z notatką (np. „wpłata 20 zł”), blokowanie kont,
  nadawanie admina, ustawianie nowego hasła, zakładanie kont, historia gier i wpłat każdego gracza.
- **Przegląd**: żetony w obiegu, obrót, wynik kasyna, statystyki każdej gry.
- **Transakcje**: dziennik wszystkich zmian salda.
- **Ustawienia**: żetony na start (domyślnie 100), bonus dzienny (10), min/max stawka (0,50–1000),
  wartość 1 ŻK w zł, otwarta lub zamknięta rejestracja.

## Gry

| Gra | Zasady | Przewaga kasyna |
|---|---|---|
| **Crash** | Mnożnik rośnie od 1,00×. Wypłać przed wybuchem albo ustaw auto-wypłatę. Maks. 1000×. | 1% |
| **Ruletka** | Europejska (jedno zero): numer 35:1, tuzin/kolumna 2:1, kolor/parzystość/połowa 1:1. | 2,7% |
| **Blackjack** | 6 talii, krupier stoi na 17, BJ płaci 3:2, podwojenie, jeden split. | ok. 0,5% przy dobrej grze |
| **Siódemki** | Automat 3-bębnowy, środkowa linia. | ok. 3,4% |
| **Kości** | Wynik 0,00–99,99, obstawiasz „poniżej” lub „powyżej” progu. | 1% |

## Aktualizacje i utrzymanie

- **Aktualizacja bazy**: gdy zmieni się `supabase/schema.sql`, uruchom go ponownie w SQL Editor.
  Dane graczy zostają (plik tworzy tabele tylko, jeśli ich nie ma, i podmienia funkcje).
- **Darmowy Supabase usypia projekt po ok. tygodniu bez aktywności.** Wtedy strona pokaże błąd połączenia.
  Wystarczy wejść na supabase.com i kliknąć **Restore project**. Dane nie giną.
- **Kopia zapasowa**: Supabase → Database → Backups lub eksport tabel ze schematu `kasyno`.

## Testowanie lokalne

Strona to statyczne pliki, więc po uzupełnieniu `public/config.js` wystarczy dowolny serwer plików, np.:

```bash
npx serve public
```
