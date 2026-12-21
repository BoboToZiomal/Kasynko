-- ═══════════════════════════════════════════════════════════════════════════
--  Diabełskie Kasyno – baza danych dla Supabase
--
--  Jak użyć: Supabase → SQL Editor → New query → wklej CAŁY ten plik → Run.
--  Plik można uruchamiać wielokrotnie (np. po aktualizacji) – dane graczy zostają.
--
--  Bezpieczeństwo:
--   • Tabele leżą w schemacie "kasyno", którego API Supabase nie udostępnia.
--   • Przeglądarka może tylko wywoływać funkcje public.dk_* (RPC).
--   • Losowanie (crypto) i rozliczenia odbywają się w bazie – gracz nie ma na nie wpływu.
--   • Kwoty trzymamy w setnych częściach żetonu (1 ŻK = 100).
-- ═══════════════════════════════════════════════════════════════════════════

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists kasyno;
revoke all on schema kasyno from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema kasyno from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on schema kasyno from authenticated'; end if;
end $$;

-- ───────────────────────────── tabele ─────────────────────────────
create table if not exists kasyno.users (
  id            bigint generated always as identity primary key,
  username      text not null,
  pass_hash     text not null,
  is_admin      boolean not null default false,
  is_blocked    boolean not null default false,
  balance       bigint not null default 0 check (balance >= 0),
  wagered       bigint not null default 0,
  won           bigint not null default 0,
  last_bonus    timestamptz,
  last_seen     timestamptz not null default now(),
  failed_logins int not null default 0,
  failed_at     timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists users_username_lower on kasyno.users (lower(username));

create table if not exists kasyno.sessions (
  token      text primary key,
  user_id    bigint not null references kasyno.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on kasyno.sessions(user_id);

create table if not exists kasyno.transactions (
  id            bigint generated always as identity primary key,
  user_id       bigint not null references kasyno.users(id) on delete cascade,
  type          text not null,            -- bet | win | admin | bonus | start
  amount        bigint not null,
  balance_after bigint not null,
  game          text,
  note          text,
  admin_id      bigint,
  created_at    timestamptz not null default now()
);
create index if not exists tx_user on kasyno.transactions(user_id, id desc);

create table if not exists kasyno.bets (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references kasyno.users(id) on delete cascade,
  game       text not null,
  bet        bigint not null,
  payout     bigint not null,
  details    jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists bets_user on kasyno.bets(user_id, id desc);
create index if not exists bets_time on kasyno.bets(created_at);
create index if not exists bets_game on kasyno.bets(game, id desc);

create table if not exists kasyno.bj_games (
  user_id   bigint primary key references kasyno.users(id) on delete cascade,
  shoe      text[] not null,
  dealer    text[] not null,
  h1        text[] not null,
  h2        text[],
  bet1      bigint not null,
  bet2      bigint,
  doubled1  boolean not null default false,
  doubled2  boolean not null default false,
  done1     boolean not null default false,
  done2     boolean not null default false,
  active    int not null default 1,
  phase     text not null,               -- player | done
  result1   text,
  result2   text,
  payout1   bigint,
  payout2   bigint,
  updated_at timestamptz not null default now()
);

-- Baccarat: wspólny but dla wszystkich graczy i rozdania z niego (tablica wyników buta).
create table if not exists kasyno.bac_shoes (
  id         bigint generated always as identity primary key,
  seed       text not null,
  cards      text[] not null,
  pos        int not null,                 -- numer następnej karty (od 1)
  burn       int not null,                 -- ile kart spalono po odkryciu pierwszej
  cut        int not null,                 -- ostatnia pozycja przed kartą odcinającą
  hands      int not null default 0,
  created_at timestamptz not null default now(),
  ended_at   timestamptz,
  end_reason text                          -- cut | time
);
create index if not exists bac_shoes_open on kasyno.bac_shoes(id desc) where ended_at is null;
create table if not exists kasyno.bac_rounds (
  id         bigint generated always as identity primary key,
  shoe_id    bigint not null references kasyno.bac_shoes(id) on delete cascade,
  user_id    bigint references kasyno.users(id) on delete set null,
  player     text[] not null,
  banker     text[] not null,
  pt         int not null,
  bt         int not null,
  winner     text not null,                -- P | B | T
  ppair      boolean not null,
  bpair      boolean not null,
  nat        boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists bac_rounds_shoe on kasyno.bac_rounds(shoe_id, id);

-- Usunięte: stary Crash dla jednego gracza (zastąpiony Crashem na żywo).
drop function if exists kasyno.crash_tick(bigint);
drop table if exists kasyno.crash_games cascade;   -- razem z kasyno.crash_view

create table if not exists kasyno.mines_games (
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  mines       int not null,
  mine_tiles  int[] not null,
  revealed    int[] not null default '{}',
  status      text not null,             -- running | cashed | lost
  payout      bigint not null default 0,
  hit         int,
  updated_at  timestamptz not null default now()
);

-- Zapisane układy żetonów w ruletce (presety gracza).
create table if not exists kasyno.roulette_presets (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  name        text not null,
  bets        jsonb not null,            -- { "straight:17": 100, "split:0-3": 50, "red:": 200 } (setne ŻK)
  created_at  timestamptz not null default now(),
  primary key (user_id, name)
);

-- Nagrody za obejrzenie reklamy z nagrodą (AdSense H5 Games – reklama „za nagrodę”).
create table if not exists kasyno.ad_rewards (
  id          bigserial primary key,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  amount      bigint not null,
  created_at  timestamptz not null default now()
);
create index if not exists ad_rewards_user_idx on kasyno.ad_rewards (user_id, created_at desc);

create table if not exists kasyno.cross_games (
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  difficulty  text not null,
  lanes       int not null,
  crash       int not null,              -- pas, na którym wózek przejeżdża koziołka (lanes + 1 = przejdzie wszystkie)
  step        int not null default 0,    -- liczba przebytych pasów
  status      text not null,             -- running | cashed | lost
  payout      bigint not null default 0,
  fair        jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists kasyno.tower_games (
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  difficulty  text not null,
  cols        int not null,
  traps       int not null,
  layout      jsonb not null,            -- 9 pięter: tablice kolumn z pułapkami
  picks       int[] not null default '{}',
  status      text not null,             -- running | cashed | lost
  payout      bigint not null default 0,
  updated_at  timestamptz not null default now()
);

-- Ochrona przed multikontami: każda rejestracja i logowanie z adresem IP i identyfikatorem urządzenia.
create table if not exists kasyno.access_log (
  id          bigint generated always as identity primary key,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  kind        text not null,             -- register | login
  ip          text,
  device      text,
  created_at  timestamptz not null default now()
);
create index if not exists access_ip on kasyno.access_log(ip, created_at);
create table if not exists kasyno.login_fails (     -- nieudane logowania z jednego adresu IP (blokada na 10 min)
  ip          text primary key,
  fails       int not null default 0,
  at          timestamptz not null default now()
);
create index if not exists access_device on kasyno.access_log(device);
create index if not exists access_user on kasyno.access_log(user_id, id desc);

-- Istniejące konta są zaakceptowane (domyślnie true); nowe dostają wartość zależną od ustawień.
alter table kasyno.users add column if not exists is_approved boolean not null default true;
alter table kasyno.users add column if not exists last_weekly timestamptz;
alter table kasyno.users add column if not exists last_monthly timestamptz;
alter table kasyno.users add column if not exists last_hourly timestamptz;

-- ── Gry wieloosobowe: ruletka na żywo, crash, blackjack przy stole ──
create table if not exists kasyno.lr_rounds (
  round_id    bigint primary key,           -- numer rundy = czas / 35 s
  number      int not null,
  settled     boolean not null default false,
  created_at  timestamptz not null default now()
);
create table if not exists kasyno.lr_bets (
  id          bigint generated always as identity primary key,
  round_id    bigint not null,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  type        text not null,
  value       int,
  numbers     int[],
  amount      bigint not null,
  payout      bigint,
  created_at  timestamptz not null default now()
);
create index if not exists lr_bets_round on kasyno.lr_bets(round_id);
create index if not exists lr_bets_open on kasyno.lr_bets(round_id) where payout is null;

create table if not exists kasyno.cr_rounds (
  id          bigint generated always as identity primary key,
  crash_point numeric(12,2) not null,
  bet_start   timestamptz not null,
  fly_start   timestamptz not null,
  crash_at    timestamptz not null,
  settled     boolean not null default false
);
create table if not exists kasyno.cr_bets (
  round_id    bigint not null references kasyno.cr_rounds(id) on delete cascade,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  auto        numeric(12,2),
  cashout     numeric(12,2),
  payout      bigint not null default 0,
  status      text not null default 'active',   -- active | cashed | lost
  created_at  timestamptz not null default now(),
  primary key (round_id, user_id)
);
create table if not exists kasyno.cr_queue (       -- zakłady na następną rundę
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  auto        numeric(12,2),
  created_at  timestamptz not null default now()
);

-- Diabelska Giełda: rundy jak w Crashu. 10 s zakupów po kursie startowym 100, potem kurs co 0,4 s skacze w górę
-- i w dół, aż w losowej chwili (najpóźniej po 3 min) następuje krach. Akcje, których nikt nie sprzedał, przepadają.
create table if not exists kasyno.sx_rounds (
  id          bigint primary key,
  seed        text not null,
  created_at  timestamptz not null,               -- początek zakupów po kursie startowym
  start_at    timestamptz not null,               -- tick 0 = kurs 100
  crash_at    timestamptz not null,               -- krach (tick crash_tick)
  crash_tick  int not null,
  path        bigint[] not null                   -- kurs względny ×1e8 w tickach 0..crash_tick−1
);
create table if not exists kasyno.sx_hold (       -- akcje gracza w bieżącej rundzie
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  round_id    bigint not null,
  units       double precision not null,          -- wartość w groszach = units · kurs względny / 1e8
  cost        bigint not null,                    -- ile gracz za nie zapłacił
  tok         bigint not null default 0,          -- w tym żetony specjalne
  buys        int not null default 1,
  first_at    timestamptz not null,
  tp          numeric(8,2),                       -- auto-sprzedaż przy zysku ≥ tp %
  sl          numeric(8,2),                       -- auto-sprzedaż przy stracie ≥ sl %
  chk_tick    int not null default 0              -- do którego ticku sprawdzono auto-sprzedaż
);

-- Giełda 24/7: 8 fikcyjnych spółek na 4 rynkach. Kursy bez przerwy w odcinkach po 60 s (150 ticków co 0,4 s),
-- każdy odcinek z własnym ziarnem. Plotki: najpierw wiadomość bez kierunku, po 20–60 s wynik (skok kursu w górę albo w dół).
create table if not exists kasyno.gx_sym (
  sym         text primary key,
  ord         int not null,                         -- kolejność w losowaniu (1–8)
  name        text not null,
  market      text not null,                        -- tech | energy | finance | consumer
  l_init      double precision not null,            -- ln kursu przed pierwszym odcinkiem
  l_ref       double precision not null,            -- poziom odniesienia indeksu WIG-Piekło (= 1000 pkt)
  base        double precision not null default 0,  -- wyświetlany kurs = 100 · e^(ln kursu − base)
  split       int not null default 0
);
insert into kasyno.gx_sym(sym, ord, name, market, l_init, l_ref) values
  ('SMOK', 1, 'Smoczy Tech', 'tech', ln(3.12), ln(3.12)),
  ('LUCY', 2, 'Lucyfer Soft', 'tech', ln(0.87), ln(0.87)),
  ('PIEK', 3, 'Piekielna Energia', 'energy', ln(1.45), ln(1.45)),
  ('SIAR', 4, 'Siarka Mining', 'energy', ln(0.58), ln(0.58)),
  ('CZAR', 5, 'Czarci Bank', 'finance', ln(2.10), ln(2.10)),
  ('DIAB', 6, 'Diabeł S.A.', 'finance', 0, 0),
  ('KOCI', 7, 'Kocioł Food', 'consumer', ln(0.64), ln(0.64)),
  ('OGNI', 8, 'Ognisty Transport', 'consumer', ln(1.20), ln(1.20))
on conflict (sym) do nothing;
create table if not exists kasyno.gx_segs (
  id          bigint primary key,
  seed        text not null,
  start_at    timestamptz not null
);
create table if not exists kasyno.gx_paths (
  seg_id      bigint not null references kasyno.gx_segs(id) on delete cascade,
  sym         text not null,
  l_start     double precision not null,            -- ln kursu na początku odcinka
  lp          double precision[] not null,          -- ln kursu: ticki 0..149 (+ [151] = koniec odcinka), razem ze skokami po plotkach
  primary key (seg_id, sym)
);
create table if not exists kasyno.gx_events (       -- plotka (najwyżej jedna na odcinek; id = numer odcinka)
  id          bigint primary key,
  kind        text not null,                        -- company | market | all
  target      text,                                 -- symbol spółki albo rynek
  syms        text[] not null,
  tpl         int not null,                         -- numer szablonu wiadomości
  size        int not null,                         -- wielkość skoku w %
  up          boolean not null,
  rumor_at    timestamptz not null,
  result_at   timestamptz not null,
  applied_seg bigint                                -- odcinek, w którego kursie jest już skok
);
create index if not exists gx_events_seg on kasyno.gx_events(applied_seg);
create table if not exists kasyno.gx_pos (          -- portfel: najwyżej jedna pozycja na spółkę
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  sym         text not null,
  side        text not null,                        -- long (gra na wzrost) | short (gra na spadek)
  cost        bigint not null,                      -- wkład w groszach
  units       double precision not null,            -- long: wartość = units·e^l·0,995; short: 2·cost − units·e^l·1,005
  tok         bigint not null default 0,
  buys        int not null default 1,
  opened_at   timestamptz not null,
  tp          numeric(8,2),                         -- auto-sprzedaż przy zysku ≥ tp %
  sl          numeric(8,2),                         -- auto-sprzedaż przy stracie ≥ sl %
  chk_at      timestamptz not null,                 -- do którego ticku sprawdzono auto-sprzedaż / likwidację
  primary key (user_id, sym, side)
);

-- Coin Pusher: własny automat gracza dla każdego nominału monety (10 / 100 / 1000 ŻK). Stół pamięta monety i nagrody między wizytami.
create table if not exists kasyno.cp_tables (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  tier        int not null,                        -- nominał monety w ŻK
  coins       int not null default 40,             -- monety na stole (do pokazania)
  items       jsonb not null default '[]',         -- (stary zapis nagród – przenoszony do px/py przez cp_init)
  next_id     int not null default 1,
  drops       bigint not null default 0,
  spent       bigint not null default 0,
  won         bigint not null default 0,
  primary key (user_id, tier)
);
create table if not exists kasyno.cp_jackpot (     -- wspólny jackpot wszystkich automatów
  id          int primary key,
  pool        bigint not null,
  hits        int not null default 0,
  last_user   bigint,
  last_amount bigint,
  last_at     timestamptz
);
insert into kasyno.cp_jackpot(id, pool) values (1, 50000) on conflict do nothing;
alter table kasyno.cp_jackpot add column if not exists start_pool bigint not null default 50000;   -- pula po wygranej (ustawia admin)
alter table kasyno.cp_tables add column if not exists px double precision[];   -- położenia ciał na stole (x: −1…1)
alter table kasyno.cp_tables add column if not exists py double precision[];   -- (y: 0 spychacz … 1,7 krawędź)
alter table kasyno.cp_tables add column if not exists pk int[];                -- 0 moneta, 1 płomień, 2 diament, 3 puchar, 4 czaszka
alter table kasyno.cp_tables add column if not exists pid int[];

create table if not exists kasyno.mbj_table (
  id          int primary key,
  phase       text not null default 'waiting',   -- waiting | betting | playing | results
  round_no    bigint not null default 0,
  shoe        text[] not null default '{}',
  dealer      text[] not null default '{}',
  turn_seat   int,
  deadline    timestamptz,
  updated_at  timestamptz not null default now()
);
insert into kasyno.mbj_table(id) values (1) on conflict do nothing;
create table if not exists kasyno.mbj_seats (
  table_id    int not null references kasyno.mbj_table(id) on delete cascade,
  seat        int not null,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  bet         bigint not null,
  cards       text[] not null default '{}',
  doubled     boolean not null default false,
  done        boolean not null default false,
  result      text,
  payout      bigint,
  primary key (table_id, seat),
  unique (table_id, user_id)
);
-- split w blackjacku przy stole: druga ręka gracza
alter table kasyno.mbj_seats add column if not exists cards2 text[];
alter table kasyno.mbj_seats add column if not exists bet2 bigint;
alter table kasyno.mbj_seats add column if not exists doubled2 boolean not null default false;
alter table kasyno.mbj_seats add column if not exists done2 boolean not null default false;
alter table kasyno.mbj_seats add column if not exists h1_done boolean not null default false;
alter table kasyno.mbj_seats add column if not exists result2 text;
alter table kasyno.mbj_seats add column if not exists payout2 bigint;
alter table kasyno.mbj_seats add column if not exists active_hand int not null default 1;
-- zajęcie miejsca jest osobne od zakładu (bet = null → siedzi bez zakładu)
alter table kasyno.mbj_seats alter column bet drop not null;
alter table kasyno.mbj_seats add column if not exists last_seen timestamptz not null default now();

create table if not exists kasyno.promo_codes (
  code        text primary key,               -- zapisany wielkimi literami
  amount      bigint not null check (amount > 0),
  max_uses    int,                            -- null = bez limitu
  uses        int not null default 0,
  expires_at  timestamptz,                    -- null = bezterminowo
  active      boolean not null default true,
  note        text,
  created_by  bigint,
  created_at  timestamptz not null default now()
);
-- Ukryty kod: miejsce na stronie, gdzie gracze mogą go znaleźć (null = zwykły kod do wpisania).
alter table kasyno.promo_codes add column if not exists hidden_spot text;
create table if not exists kasyno.promo_redemptions (
  code        text not null references kasyno.promo_codes(code) on delete cascade,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  amount      bigint not null,
  created_at  timestamptz not null default now(),
  primary key (code, user_id)
);
create table if not exists kasyno.loans (
  id          bigint generated always as identity primary key,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  status      text not null,          -- pending | offered | active | repaid | rejected | declined | cancelled | forgiven
  requested   bigint,                 -- kwota z wniosku gracza (null = oferta admina)
  amount      bigint not null,        -- kwota kredytu
  rate        numeric not null,       -- oprocentowanie w %, jednorazowo
  days        int not null,           -- okres spłaty
  total_due   bigint not null,        -- do spłaty: kwota + odsetki (+ kara za spóźnienie)
  repaid      bigint not null default 0,
  late        boolean not null default false,
  score_delta int not null default 0, -- punkty zdolności kredytowej z tego kredytu
  limit_at    bigint,                 -- limit gracza w chwili udzielenia (do punktacji)
  note        text,
  admin_note  text,
  decided_by  bigint,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  granted_at  timestamptz,
  due_at      timestamptz,
  closed_at   timestamptz
);
create index if not exists loans_user on kasyno.loans(user_id, id desc);

-- Żetony specjalne: pula od admina ważna tylko w jednej grze. Zakład w tej grze bierze je w pierwszej kolejności,
-- wygrane trafiają na zwykłe saldo. Kolumny tok w zakładach na żywo pamiętają, ile wzięto z puli (do zwrotu przy wycofaniu).
create table if not exists kasyno.game_tokens (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  game        text not null,
  amount      bigint not null default 0 check (amount >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, game)
);
alter table kasyno.lr_bets add column if not exists tok bigint not null default 0;
-- Trwający bonus automatu: darmowe spiny są wylosowane od razu, ale ujawniane i wypłacane po jednym (dk_slot_bonus_next),
-- żeby wynik nie był widoczny (saldo, druga karta) zanim gracz go zobaczy.
-- Uczciwość (provably fair): ziarno serwera gracza (jawny jest tylko jego hash), ziarno gracza i numer zakładu.
create table if not exists kasyno.fair_seeds (
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  server_seed text not null,
  client_seed text not null,
  nonce       bigint not null default 0,
  created_at  timestamptz not null default now()
);
create table if not exists kasyno.fair_revealed (
  id          bigint generated always as identity primary key,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  server_seed text not null,
  server_hash text not null,
  client_seed text not null,
  last_nonce  bigint not null,
  revealed_at timestamptz not null default now()
);
create index if not exists fair_revealed_user on kasyno.fair_revealed(user_id, id desc);
create table if not exists kasyno.notifications (
  id          bigint generated always as identity primary key,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_user on kasyno.notifications(user_id, id desc);
create table if not exists kasyno.chat (
  id          bigint generated always as identity primary key,
  room        text not null,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists chat_room on kasyno.chat(room, id desc);
alter table kasyno.users add column if not exists chat_last timestamptz;
-- Avatar: mały obrazek (data URL, kwadrat 128 px) trzymany osobno, w users tylko jego wersja (0 = brak).
alter table kasyno.users add column if not exists avatar_v bigint not null default 0;
create table if not exists kasyno.avatars (
  user_id     bigint primary key references kasyno.users(id) on delete cascade,
  data        text not null,
  updated_at  timestamptz not null default now()
);
create table if not exists kasyno.user_achievements (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  code        text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);
create table if not exists kasyno.challenge_awards (
  week_start  date not null,
  kind        text not null,
  user_id     bigint references kasyno.users(id) on delete set null,
  value       numeric,
  amount      bigint not null default 0,
  created_at  timestamptz not null default now()
);
-- Nagrody za top 3 (od 3.12.2026): miejsce w kategorii i osobna tabela „tydzień rozliczony”.
-- Rakeback: procent obrotu z zamkniętego tygodnia (pon.–niedz., czas polski), do odebrania w następnym tygodniu.
-- Wiersz powstaje przy pierwszym wejściu gracza po zamknięciu tygodnia (wtedy też powiadomienie).
create table if not exists kasyno.rakeback (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  week_start  timestamptz not null,
  wagered     bigint not null,
  pct         numeric not null,
  amount      bigint not null,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  primary key (user_id, week_start)
);
create index if not exists bets_user_time on kasyno.bets(user_id, created_at);
create table if not exists kasyno.challenge_settled (
  week_start  date not null,
  kind        text not null,
  created_at  timestamptz not null default now(),
  primary key (week_start, kind)
);
alter table kasyno.challenge_awards add column if not exists place int not null default 1;
insert into kasyno.challenge_settled(week_start, kind) select distinct week_start, kind from kasyno.challenge_awards on conflict do nothing;
alter table kasyno.challenge_awards drop constraint if exists challenge_awards_pkey;
delete from kasyno.challenge_awards where user_id is null and amount = 0;
create unique index if not exists challenge_awards_user on kasyno.challenge_awards(week_start, kind, user_id);
create index if not exists fair_revealed_hash on kasyno.fair_revealed(server_hash);
alter table kasyno.lr_rounds add column if not exists seed text;
alter table kasyno.lr_rounds alter column number drop not null;
alter table kasyno.cr_rounds add column if not exists seed text;
alter table kasyno.mbj_table add column if not exists seed text;
alter table kasyno.mbj_table add column if not exists prev_seed text;
alter table kasyno.mbj_table add column if not exists prev_round bigint;
alter table kasyno.bj_games add column if not exists fair jsonb;
alter table kasyno.mines_games add column if not exists fair jsonb;
alter table kasyno.tower_games add column if not exists fair jsonb;
create table if not exists kasyno.slot_bonus (
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  game        text not null,
  bet         bigint not null,
  cost        bigint not null,
  spins       jsonb not null,           -- wszystkie darmowe spiny (z polem cum = łączna wygrana × stawka po tym spinie)
  step        int not null default 0,   -- ile spinów już ujawniono
  credited    bigint not null default 0,
  payout      bigint not null,          -- łączna wypłata całej rundy
  details     jsonb not null,           -- szczegóły do historii gier
  summary     jsonb not null,           -- podsumowanie dla strony po ostatnim spinie
  created_at  timestamptz not null default now(),
  primary key (user_id, game)
);
alter table kasyno.cr_bets add column if not exists tok bigint not null default 0;
alter table kasyno.cr_queue add column if not exists tok bigint not null default 0;
alter table kasyno.mbj_seats add column if not exists bet_tok bigint not null default 0;
-- Kredyty nie wymagają już akceptacji – stare, nierozpatrzone wnioski wycofujemy.
update kasyno.loans set status = 'cancelled', closed_at = now() where status = 'pending';
create unique index if not exists loans_one_open on kasyno.loans(user_id) where status in ('pending', 'offered', 'active');
alter table kasyno.users add column if not exists code_fails int not null default 0;
alter table kasyno.users add column if not exists code_fail_at timestamptz;
alter table kasyno.users add column if not exists prestige int not null default 0;      -- liczba prestiży (odznaka przy nicku)
alter table kasyno.users add column if not exists stats_from timestamptz;                -- reset statystyk przez admina: od tej chwili liczą się statystyki
alter table kasyno.users add column if not exists prestige_at timestamptz;               -- ostatni prestiż: od tej chwili liczą się statystyki

create table if not exists kasyno.settings (
  key   text primary key,
  value jsonb not null
);
-- Wyzwania od 30.11.2026: mnożnik (bez automatów), wygrana, przegrana – nowe nagrody (jednorazowo, potem zmienia je admin).
update kasyno.settings set value = '{"mult":2000,"win":2000,"loss":2000}'::jsonb
where key = 'challengePrizes' and not (value ? 'loss');
update kasyno.settings set value = (
  select jsonb_object_agg(e.key, case when jsonb_typeof(e.value) = 'number'
           then jsonb_build_array(e.value, trim_scale(round((e.value #>> '{}')::numeric / 2, 2)), trim_scale(round((e.value #>> '{}')::numeric / 4, 2))) else e.value end)
  from jsonb_each(value) e)
where key = 'challengePrizes' and exists (select 1 from jsonb_each(value) e where jsonb_typeof(e.value) = 'number');

-- Rakeback od 14.12.2026: 1% zamiast 0,15% (zapisane stare 0,15 podnosimy; inną wartość ustawioną przez admina zostawiamy).
update kasyno.settings set value = '1'::jsonb where key = 'rakebackPct' and value = '0.15'::jsonb;

-- Żeton to żeton: bez przeliczania na złotówki (usunięte 07.12.2026).
delete from kasyno.settings where key = 'chipValuePln';

-- Na wszelki wypadek: włączone RLS bez polityk = brak dostępu przez API.
alter table kasyno.users enable row level security;
alter table kasyno.sessions enable row level security;
alter table kasyno.transactions enable row level security;
alter table kasyno.bets enable row level security;
alter table kasyno.bj_games enable row level security;
alter table kasyno.settings enable row level security;
alter table kasyno.access_log enable row level security;
alter table kasyno.login_fails enable row level security;
alter table kasyno.promo_codes enable row level security;
alter table kasyno.promo_redemptions enable row level security;
alter table kasyno.loans enable row level security;
alter table kasyno.game_tokens enable row level security;
alter table kasyno.slot_bonus enable row level security;
alter table kasyno.fair_seeds enable row level security;
alter table kasyno.fair_revealed enable row level security;
alter table kasyno.notifications enable row level security;
alter table kasyno.chat enable row level security;
alter table kasyno.user_achievements enable row level security;
alter table kasyno.challenge_awards enable row level security;
alter table kasyno.challenge_settled enable row level security;
alter table kasyno.avatars enable row level security;
alter table kasyno.lr_rounds enable row level security;
alter table kasyno.lr_bets enable row level security;
alter table kasyno.cr_rounds enable row level security;
alter table kasyno.cr_bets enable row level security;
alter table kasyno.cr_queue enable row level security;
alter table kasyno.sx_rounds enable row level security;
alter table kasyno.sx_hold enable row level security;
alter table kasyno.gx_sym enable row level security;
alter table kasyno.gx_segs enable row level security;
alter table kasyno.gx_paths enable row level security;
alter table kasyno.gx_events enable row level security;
alter table kasyno.gx_pos enable row level security;
alter table kasyno.cp_tables enable row level security;
alter table kasyno.cp_jackpot enable row level security;
alter table kasyno.mbj_table enable row level security;
alter table kasyno.mbj_seats enable row level security;
alter table kasyno.mines_games enable row level security;
alter table kasyno.tower_games enable row level security;
alter table kasyno.cross_games enable row level security;
alter table kasyno.roulette_presets enable row level security;
alter table kasyno.ad_rewards enable row level security;
alter table kasyno.bac_shoes enable row level security;
alter table kasyno.bac_rounds enable row level security;
alter table kasyno.rakeback enable row level security;

-- Usuwamy stare wersje funkcji API (pozwala bezpiecznie zmieniać ich parametry).
do $$ declare r record; begin
  for r in select p.oid::regprocedure as f from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'dk\_%' loop
    execute 'drop function ' || r.f;
  end loop;
end $$;

-- ───────────────────────────── pomocnicze ─────────────────────────────
create or replace function kasyno.ms(ts timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select (extract(epoch from ts) * 1000)::bigint
$$;

/** Kryptograficznie losowa liczba całkowita z przedziału [0, n). */
/** Losowa liczba 0..n-1. W kontekście uczciwości (kasyno.fair_start) liczby powstają z
    HMAC-SHA256(klucz = ziarno serwera, wiadomość = "ziarno_gracza:nonce:kursor") – pierwsze 4 bajty, big-endian,
    z odrzucaniem wartości ≥ lim (bez przekrzywienia). Dzięki temu po ujawnieniu ziarna każdy wynik da się powtórzyć. */
create or replace function kasyno.rand_int(n int) returns int
language plpgsql volatile set search_path = '' as $$
declare lim bigint; v bigint; b bytea; seed text := current_setting('kasyno.fs', true); k int;
begin
  if n <= 1 then return 0; end if;
  lim := (4294967296 / n) * n;
  loop
    if coalesce(seed, '') <> '' then
      k := coalesce(nullif(current_setting('kasyno.fk', true), ''), '0')::int;
      b := extensions.hmac(current_setting('kasyno.fc', true) || ':' || current_setting('kasyno.fn', true) || ':' || k, seed, 'sha256');
      perform set_config('kasyno.fk', (k + 1)::text, true);
    else
      b := extensions.gen_random_bytes(4);
    end if;
    v := (get_byte(b, 0)::bigint << 24) | (get_byte(b, 1)::bigint << 16) | (get_byte(b, 2)::bigint << 8) | get_byte(b, 3)::bigint;
    exit when v < lim;
  end loop;
  return (v % n)::int;
end $$;

create or replace function kasyno.sha256hex(t text) returns text
language sql immutable set search_path = '' as $$ select encode(extensions.digest(t, 'sha256'), 'hex') $$;
create or replace function kasyno.new_seed() returns text
language sql volatile set search_path = '' as $$ select encode(extensions.gen_random_bytes(32), 'hex') $$;

create or replace function kasyno.fair_start(p_seed text, p_client text, p_nonce bigint) returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('kasyno.fs', p_seed, true);
  perform set_config('kasyno.fc', p_client, true);
  perform set_config('kasyno.fn', p_nonce::text, true);
  perform set_config('kasyno.fk', '0', true);
end $$;
create or replace function kasyno.fair_stop() returns void
language sql set search_path = '' as $$ select set_config('kasyno.fs', '', true) $$;

/** Tasowanie Fishera–Yatesa liczb 0..n-1 (przez rand_int, więc odtwarzalne). */
create or replace function kasyno.shuffle_int(n int) returns int[]
language plpgsql volatile set search_path = '' as $$
declare a int[] := array(select generate_series(0, n - 1)); i int; j int; t int;
begin
  for i in reverse n - 1..1 loop
    j := kasyno.rand_int(i + 1);
    t := a[i + 1]; a[i + 1] := a[j + 1]; a[j + 1] := t;
  end loop;
  return a;
end $$;

/** Zakład w grze solo: kolejny nonce z ziarna gracza; ustawia kontekst losowania. Zwraca dane do historii. */
create or replace function kasyno.fair_user(p_uid bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare f kasyno.fair_seeds; info jsonb;
begin
  insert into kasyno.fair_seeds(user_id, server_seed, client_seed) values (p_uid, kasyno.new_seed(), encode(extensions.gen_random_bytes(6), 'hex'))
  on conflict (user_id) do nothing;
  update kasyno.fair_seeds set nonce = nonce + 1 where user_id = p_uid returning * into f;
  perform kasyno.fair_start(f.server_seed, f.client_seed, f.nonce);
  info := jsonb_build_object('hash', kasyno.sha256hex(f.server_seed), 'client', f.client_seed, 'nonce', f.nonce);
  perform set_config('kasyno.finfo', info::text, true);
  return info;
end $$;

create or replace function kasyno.fail(msg text) returns void
language plpgsql set search_path = '' as $$
begin raise exception using message = msg, errcode = 'P0001'; end $$;

create or replace function kasyno.settings_all() returns jsonb
language sql stable set search_path = '' as $$
  select '{"startBalance":100,"hourlyBonus":50,"dailyBonus":10,"weeklyBonus":50,"monthlyBonus":150,"minBet":0.5,"maxBet":1000,"registrationOpen":true,"gameLimits":{},"requireApproval":true,"maxAccountsPerDevice":1,"maxRegistrationsPerIp":3,"loansEnabled":true,"loanLateFeePct":10,"prestigeCost":100000,"prestigeReward":25000,"achRewardMult":1,"rakebackPct":1,"adsEnabled":false,"adsTest":false,"adsClient":"ca-pub-5399189990508356","adsSlot":"","adsRewardEnabled":false,"adsReward":20,"adsRewardDaily":5,"adsRewardGap":3,"disabledGames":[],"challengePrizes":{"mult":[2000,1000,500],"win":[2000,1000,500],"loss":[2000,1000,500]}}'::jsonb
         || coalesce((select jsonb_object_agg(key, value) from kasyno.settings), '{}'::jsonb)
$$;

create or replace function kasyno.cents(v numeric) returns bigint
language plpgsql immutable set search_path = '' as $$
begin
  if v is null then perform kasyno.fail('Nieprawidłowa kwota'); end if;
  if abs(v) > 1e12 then perform kasyno.fail('Za duża kwota'); end if;
  return round(v * 100)::bigint;
end $$;

-- Gry z osobnymi limitami stawek (klucz → nazwa do komunikatów).
create or replace function kasyno.game_names() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"crash":"Crash","mines":"Miny","tower":"Diabelska Wieża","roulette":"Ruletka","blackjack":"Blackjack","slots":"Siódemki","dice":"Kości","live_roulette":"Ruletka na żywo","live_blackjack":"Blackjack przy stole","plinko":"Plinko","zule":"Łódzka Ustawka","nvp":"Drezdenko kontra Chybice","stock":"Diabelska Giełda","stock24":"Giełda 24/7","coinpush":"Coin Pusher","forge":"Piekielna Kuźnia","drill":"Diabelskie Wiertła","cross":"Piekielna Przeprawa","spin":"Poker Spin","baccarat":"Baccarat","race":"Piekielny Wyścig"}'::jsonb
$$;

/** Przywileje prestiżu: mnożnik wszystkich bonusów (+50% za poziom, maks. ×6)
    i mnożnik maksymalnej stawki (+25% za poziom, maks. ×3). */
create or replace function kasyno.prestige_mult(p int) returns numeric
language sql immutable set search_path = '' as $$
  select least(6, 1 + 0.5 * greatest(coalesce(p, 0), 0))::numeric
$$;

create or replace function kasyno.prestige_bet_mult(p int) returns numeric
language sql immutable set search_path = '' as $$
  select least(3, 1 + 0.25 * greatest(coalesce(p, 0), 0))::numeric
$$;

/** Obowiązujące limity stawki w grze: własne ustawienie gry albo limit globalny. */
create or replace function kasyno.game_limits(p_game text, out min_bet numeric, out max_bet numeric)
language plpgsql stable set search_path = '' as $$
declare s jsonb := kasyno.settings_all(); gl jsonb := s->'gameLimits'->p_game;
begin
  min_bet := coalesce((gl->>'minBet')::numeric, (s->>'minBet')::numeric);
  max_bet := coalesce((gl->>'maxBet')::numeric, (s->>'maxBet')::numeric);
  -- Przywilej prestiżu: wyższa maksymalna stawka zalogowanego gracza (kasyno.auth zapisuje jego prestiż w kasyno.pz).
  max_bet := round(max_bet * kasyno.prestige_bet_mult(coalesce(nullif(current_setting('kasyno.pz', true), '')::int, 0)), 2);
end $$;

drop function if exists kasyno.validate_stake(bigint);
create or replace function kasyno.validate_stake(c bigint, p_game text default null) returns void
language plpgsql stable set search_path = '' as $$
declare lim record; label text := coalesce(' w grze ' || (kasyno.game_names()->>p_game), '');
begin
  select * into lim from kasyno.game_limits(p_game);
  if c is null or c <= 0 then perform kasyno.fail('Stawka musi być większa od zera'); end if;
  if c < round(lim.min_bet * 100) then
    perform kasyno.fail('Minimalna stawka' || label || ' to ' || replace(trim_scale(lim.min_bet)::text, '.', ',') || ' ŻK');
  end if;
  if c > round(lim.max_bet * 100) then
    perform kasyno.fail('Maksymalna stawka' || label || ' to ' || replace(trim_scale(lim.max_bet)::text, '.', ',') || ' ŻK');
  end if;
end $$;

/** Gra wyłączona przez administratora – nie przyjmuje nowych stawek (trwające gry można dokończyć). */
create or replace function kasyno.game_check(p_game text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(kasyno.settings_all()->'disabledGames', '[]'::jsonb) ? p_game then
    perform kasyno.fail('Gra „' || coalesce(kasyno.game_names()->>p_game, p_game) || '” jest chwilowo wyłączona przez administratora');
  end if;
end $$;

create or replace function kasyno.log_tx(p_uid bigint, p_type text, p_amount bigint, p_game text, p_note text, p_admin bigint)
returns bigint language plpgsql set search_path = '' as $$
declare bal bigint;
begin
  select balance into bal from kasyno.users where id = p_uid;
  insert into kasyno.transactions(user_id, type, amount, balance_after, game, note, admin_id)
  values (p_uid, p_type, p_amount, bal, p_game, p_note, p_admin);
  return bal;
end $$;

drop function if exists kasyno.take_bet(bigint, bigint, text);
/** Pobiera stawkę: najpierw z żetonów specjalnych tej gry, resztę ze zwykłego salda. Zwraca, ile wzięto z żetonów specjalnych. */
create or replace function kasyno.take_bet(p_uid bigint, c bigint, p_game text) returns bigint
language plpgsql set search_path = '' as $$
declare tk bigint; used bigint := 0; cash bigint;
begin
  perform kasyno.game_check(p_game);
  if not coalesce((select is_approved from kasyno.users where id = p_uid), false) then
    perform kasyno.fail('Twoje konto czeka na akceptację administratora');
  end if;
  select amount into tk from kasyno.game_tokens where user_id = p_uid and game = p_game for update;
  used := least(coalesce(tk, 0), c);
  if used > 0 then
    update kasyno.game_tokens set amount = amount - used, updated_at = now() where user_id = p_uid and game = p_game;
  end if;
  cash := c - used;
  update kasyno.users set balance = balance - cash, wagered = wagered + c where id = p_uid and balance >= cash;
  if not found then perform kasyno.fail('Masz za mało żetonów'); end if;
  perform kasyno.log_tx(p_uid, 'bet', -cash, p_game,
    case when used > 0 then 'Żetony specjalne: ' || trim_scale(round(used / 100.0, 2)) || ' ŻK' end, null);
  return used;
end $$;

create or replace function kasyno.pay_win(p_uid bigint, c bigint, p_game text) returns void
language plpgsql set search_path = '' as $$
begin
  if c is null or c <= 0 then return; end if;
  update kasyno.users set balance = balance + c, won = won + c where id = p_uid;
  perform kasyno.log_tx(p_uid, 'win', c, p_game, null, null);
end $$;

drop function if exists kasyno.record_bet(bigint, text, bigint, bigint, jsonb);
create or replace function kasyno.record_bet(p_uid bigint, p_game text, p_bet bigint, p_payout bigint, p_details jsonb) returns void
language plpgsql set search_path = '' as $$
declare d jsonb := coalesce(p_details, '{}'); fi text := nullif(current_setting('kasyno.finfo', true), '');
begin
  if fi is not null and not (d ? 'fair') then d := d || jsonb_build_object('fair', fi::jsonb); end if;
  perform set_config('kasyno.finfo', '', true);
  insert into kasyno.bets(user_id, game, bet, payout, details) values (p_uid, p_game, p_bet, p_payout, d);
  perform kasyno.ach_on_bet(p_uid, p_game, p_bet, p_payout, d);
end $$;

create or replace function kasyno.adjust(p_uid bigint, c bigint, p_type text, p_note text, p_admin bigint) returns void
language plpgsql set search_path = '' as $$
begin
  update kasyno.users set balance = balance + c where id = p_uid and balance + c >= 0;
  if not found then perform kasyno.fail('Saldo nie może spaść poniżej zera'); end if;
  perform kasyno.log_tx(p_uid, p_type, c, null, p_note, p_admin);
end $$;

-- Poziomy VIP: próg łącznego obrotu (ŻK) i mnożnik bonusów dziennego/tygodniowego/miesięcznego.
create or replace function kasyno.vip_levels() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"name":"Grzesznik","from":0,"bonus":1},
           {"name":"Diablik","from":10000,"bonus":1.5},
           {"name":"Czart","from":50000,"bonus":2},
           {"name":"Bies","from":100000,"bonus":3},
           {"name":"Demon","from":250000,"bonus":5},
           {"name":"Lucyfer","from":500000,"bonus":8},
           {"name":"Władca Piekieł","from":1000000,"bonus":12}]'::jsonb
$$;

create or replace function kasyno.vip(p_wagered bigint) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  lv jsonb := kasyno.vip_levels();
  n int := jsonb_array_length(lv);
  w numeric := p_wagered / 100.0;
  i int := 0; cur jsonb; nxt jsonb; f0 numeric; f1 numeric;
begin
  while i + 1 < n and w >= (lv -> (i + 1) ->> 'from')::numeric loop i := i + 1; end loop;
  cur := lv -> i;
  nxt := lv -> (i + 1);
  f0 := (cur ->> 'from')::numeric;
  f1 := (nxt ->> 'from')::numeric;
  return jsonb_build_object(
    'level', cur ->> 'name',
    'index', i,
    'bonusMult', (cur ->> 'bonus')::numeric,
    'next', nxt ->> 'name',
    'nextFrom', f1,
    'nextBonusMult', (nxt ->> 'bonus')::numeric,
    'progress', case when nxt is null then 100 else round(least(100, (w - f0) / (f1 - f0) * 100), 2) end);
end $$;

create or replace function kasyno.bonus_period(p_kind text) returns interval
language sql immutable set search_path = '' as $$
  select case p_kind when 'hourly' then interval '1 hour' when 'daily' then interval '24 hours' when 'weekly' then interval '7 days' when 'monthly' then interval '30 days' end
$$;

/** Kwota bonusu (w setnych ŻK): kwota bazowa z ustawień × mnożnik poziomu VIP (bonus godzinny – bez mnożnika VIP)
    × mnożnik prestiżu (działa na wszystkie bonusy, także godzinny). */
drop function if exists kasyno.bonus_amount(text, bigint);
create or replace function kasyno.bonus_amount(p_kind text, p_wagered bigint, p_prestige int default 0) returns bigint
language sql stable set search_path = '' as $$
  select round(coalesce((kasyno.settings_all() ->> (p_kind || 'Bonus'))::numeric, 0)
               * case when p_kind = 'hourly' then 1 else (kasyno.vip(p_wagered) ->> 'bonusMult')::numeric end
               * kasyno.prestige_mult(p_prestige) * 100)::bigint
$$;

create or replace function kasyno.bonus_json(u kasyno.users) returns jsonb
language plpgsql stable set search_path = '' as $$
declare r jsonb := '{}'; k text; amt bigint; last timestamptz;
begin
  foreach k in array array['hourly', 'daily', 'weekly', 'monthly'] loop
    amt := kasyno.bonus_amount(k, u.wagered, u.prestige);
    last := case k when 'hourly' then u.last_hourly when 'daily' then u.last_bonus when 'weekly' then u.last_weekly else u.last_monthly end;
    r := r || jsonb_build_object(k, jsonb_build_object(
      'amount', amt,
      'availableAt', case when amt > 0 then coalesce(kasyno.ms(last + kasyno.bonus_period(k)), 0) end));
  end loop;
  return r;
end $$;

/** Reklamy z nagrodą: ile jeszcze dziś (ostatnie 24 h) i kiedy następna. null = wyłączone. */
create or replace function kasyno.ad_status(p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare s jsonb := kasyno.settings_all(); daily int; gap int; cnt int; last timestamptz;
begin
  if not (coalesce((s->>'adsEnabled')::boolean, false) and coalesce((s->>'adsRewardEnabled')::boolean, false)
          and coalesce(s->>'adsClient', '') <> '' and coalesce((s->>'adsReward')::numeric, 0) > 0) then
    return null;
  end if;
  daily := coalesce((s->>'adsRewardDaily')::int, 5);
  gap := coalesce((s->>'adsRewardGap')::int, 3);
  select count(*), max(created_at) into cnt, last from kasyno.ad_rewards where user_id = p_uid and created_at > now() - interval '24 hours';
  return jsonb_build_object(
    'amount', round((s->>'adsReward')::numeric * 100)::bigint,
    'daily', daily,
    'left', greatest(0, daily - cnt),
    -- gdy limit wyczerpany: następna, gdy najstarsza z ostatnich 24 h „wygaśnie”
    'nextAt', case
      when cnt >= daily then kasyno.ms((select created_at from kasyno.ad_rewards where user_id = p_uid and created_at > now() - interval '24 hours'
                                         order by created_at desc offset greatest(daily - 1, 0) limit 1) + interval '24 hours')
      when last is not null and last + make_interval(mins => gap) > now() then kasyno.ms(last + make_interval(mins => gap))
      else 0 end);
end $$;

create or replace function kasyno.user_json(p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare u kasyno.users; s jsonb := kasyno.settings_all();
begin
  select * into u from kasyno.users where id = p_uid;
  return jsonb_build_object(
    'id', u.id, 'username', u.username, 'av', u.avatar_v, 'balance', u.balance, 'isAdmin', u.is_admin, 'approved', u.is_approved,
    'wagered', u.wagered, 'won', u.won, 'createdAt', kasyno.ms(u.created_at),
    'vip', kasyno.vip(u.wagered),
    'prestige', u.prestige, 'prestigeAt', kasyno.ms(u.prestige_at), 'statsFrom', kasyno.ms(greatest(u.prestige_at, u.stats_from)),
    'prestigeMult', kasyno.prestige_mult(u.prestige), 'prestigeBetMult', kasyno.prestige_bet_mult(u.prestige),
    'ads', kasyno.ad_status(u.id),
    'bonus', kasyno.bonus_json(u) -> 'daily',
    'bonuses', kasyno.bonus_json(u),
    'loan', kasyno.loan_brief(u.id),
    'tokens', coalesce((select jsonb_object_agg(t.game, t.amount) from kasyno.game_tokens t where t.user_id = u.id and t.amount > 0), '{}'::jsonb),
    'unread', (select count(*) from kasyno.notifications n where n.user_id = u.id and n.read_at is null),
    'ach', jsonb_build_object('n', (select count(*) from kasyno.user_achievements a where a.user_id = u.id),
                              'claim', (select count(*) from kasyno.user_achievements a where a.user_id = u.id and a.claimed_at is null)),
    'badge', u.badge);
end $$;

/** Sprawdza token sesji i zwraca gracza. */
create or replace function kasyno.auth(p_token text) returns kasyno.users
language plpgsql set search_path = '' as $$
declare u kasyno.users;
begin
  -- Blokujemy wiersz gracza NA POCZĄTKU każdego zapytania. Dzięki temu zapytania jednego gracza
  -- (np. sprawdzanie Crasha i jednoczesna wypłata) wykonują się po kolei i zawsze blokują tabele
  -- w tej samej kolejności – bez zakleszczeń (deadlock).
  select usr.* into u from kasyno.sessions s join kasyno.users usr on usr.id = s.user_id
  where s.token = p_token and s.expires_at > now() and not usr.is_blocked
  for no key update of usr;
  if not found then
    raise exception using message = 'Zaloguj się, aby kontynuować', errcode = 'PT401';
  end if;
  if u.last_seen < now() - interval '30 seconds' then
    update kasyno.users set last_seen = now() where id = u.id;
  end if;
  perform set_config('kasyno.pz', u.prestige::text, true);
  return u;
end $$;

create or replace function kasyno.auth_admin(p_token text) returns kasyno.users
language plpgsql set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  if not u.is_admin then raise exception using message = 'Brak uprawnień administratora', errcode = 'PT403'; end if;
  return u;
end $$;

/** Zalogowany i zaakceptowany gracz (null dla gościa) – tylko taki widzi nicki, ranking, profile i czat. */
create or replace function kasyno.viewer(p_token text) returns bigint
language sql stable set search_path = '' as $$
  select s.user_id from kasyno.sessions s join kasyno.users u on u.id = s.user_id
  where s.token = p_token and s.expires_at > now() and not u.is_blocked and u.is_approved
$$;

/** Nick innego gracza: gość (albo konto bez akceptacji) widzi tylko „Gracz”. */
create or replace function kasyno.nick(p_uid bigint, p_name text) returns text
language sql stable set search_path = '' as $$
  select case when exists (select 1 from kasyno.users where id = p_uid and is_approved and not is_blocked) then p_name else 'Gracz' end
$$;

create or replace function kasyno.check_username(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare u text := btrim(coalesce(p, ''));
begin
  if u !~ '^[A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-]{3,20}$' then
    perform kasyno.fail('Nazwa użytkownika: 3–20 znaków (litery, cyfry, _ . -)');
  end if;
  return u;
end $$;

create or replace function kasyno.check_password(p text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or length(p) < 8 then perform kasyno.fail('Hasło musi mieć co najmniej 8 znaków'); end if;
  if length(p) > 200 then perform kasyno.fail('Hasło jest za długie'); end if;
  return p;
end $$;

create or replace function kasyno.hash_password(p text) returns text
language sql volatile set search_path = '' as $$
  select extensions.crypt(p, extensions.gen_salt('bf', 8))
$$;

drop function if exists kasyno.create_user(text, text, boolean);
create or replace function kasyno.create_user(p_username text, p_password text, p_admin boolean, p_approved boolean default true) returns bigint
language plpgsql set search_path = '' as $$
declare uname text := kasyno.check_username(p_username); pw text := kasyno.check_password(p_password);
        first boolean; uid bigint; start bigint;
begin
  perform pg_advisory_xact_lock(424242);
  if exists (select 1 from kasyno.users where lower(username) = lower(uname)) then
    perform kasyno.fail('Taka nazwa użytkownika jest już zajęta');
  end if;
  first := not exists (select 1 from kasyno.users);
  insert into kasyno.users(username, pass_hash, is_admin, is_approved)
  values (uname, kasyno.hash_password(pw), p_admin or first, p_approved or p_admin or first)
  returning id into uid;
  if p_approved or p_admin or first then perform kasyno.grant_start(uid); end if;
  return uid;
end $$;

/** Żetony powitalne – tylko raz na konto. */
create or replace function kasyno.grant_start(p_uid bigint) returns void
language plpgsql set search_path = '' as $$
declare start bigint := round((kasyno.settings_all()->>'startBalance')::numeric * 100);
begin
  if start > 0 and not exists (select 1 from kasyno.transactions where user_id = p_uid and type = 'start') then
    perform kasyno.adjust(p_uid, start, 'start', 'Żetony powitalne', null);
  end if;
end $$;

/** Adres IP gracza z nagłówków zapytania (Supabase/PostgREST udostępnia je w request.headers). */
create or replace function kasyno.client_ip() returns text
language plpgsql stable set search_path = '' as $$
declare h jsonb; ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    h := null;
  end;
  if h is null then return null; end if;
  ip := coalesce(nullif(btrim(h->>'cf-connecting-ip'), ''),
                 nullif(btrim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''),
                 nullif(btrim(h->>'x-real-ip'), ''));
  return left(ip, 64);
end $$;

create or replace function kasyno.clean_device(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9_-]', '', 'g'), 64), '')
$$;

create or replace function kasyno.log_access(p_uid bigint, p_kind text, p_device text) returns void
language sql set search_path = '' as $$
  insert into kasyno.access_log(user_id, kind, ip, device) values (p_uid, p_kind, kasyno.client_ip(), kasyno.clean_device(p_device));
$$;

create or replace function kasyno.new_session(p_uid bigint) returns text
language plpgsql set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from kasyno.sessions where expires_at < now();
  insert into kasyno.sessions(token, user_id, expires_at) values (t, p_uid, now() + interval '30 days');
  return t;
end $$;

-- ═══════════════════════════ API: konto ═══════════════════════════
create or replace function public.dk_register(p_token text default null, p_username text default null, p_password text default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint; s jsonb := kasyno.settings_all(); dev text := kasyno.clean_device(p_device);
        v_ip text := kasyno.client_ip(); first boolean; lim int;
begin
  perform pg_advisory_xact_lock(424242);             -- rejestracje po kolei (limity bez wyścigów)
  first := not exists (select 1 from kasyno.users);
  if not first then
    if not (s->>'registrationOpen')::boolean then
      perform kasyno.fail('Rejestracja jest wyłączona przez administratora');
    end if;
    lim := coalesce((s->>'maxAccountsPerDevice')::int, 0);
    if dev is not null and lim > 0
       and (select count(distinct al.user_id) from kasyno.access_log al where al.device = dev) >= lim then
      perform kasyno.fail('Na tym urządzeniu jest już konto w kasynie. Zaloguj się na nie – jeśli to pomyłka, napisz do administratora.');
    end if;
    lim := coalesce((s->>'maxRegistrationsPerIp')::int, 0);
    if v_ip is not null and lim > 0
       and (select count(*) from kasyno.access_log al where al.ip = v_ip and al.kind = 'register'
            and al.created_at > now() - interval '24 hours') >= lim then
      perform kasyno.fail('Z tej sieci założono dziś już za dużo kont. Spróbuj jutro albo napisz do administratora.');
    end if;
  end if;
  uid := kasyno.create_user(p_username, p_password, false, first or not coalesce((s->>'requireApproval')::boolean, false));
  perform kasyno.log_access(uid, 'register', dev);
  return jsonb_build_object('token', kasyno.new_session(uid), 'user', kasyno.user_json(uid));
end $$;

-- Błędne logowanie zwraca {error} zamiast wyjątku, żeby licznik prób się zapisał.
-- Blokada: 10 błędów w 10 min z jednego adresu IP. Samo konto blokuje się dopiero po 50 błędach
-- (z wielu adresów naraz) – dzięki temu nikt nie zablokuje znajomemu konta, wpisując złe hasło.
create or replace function kasyno.login_fail(p_key text) returns void
language sql set search_path = '' as $$
  insert into kasyno.login_fails(ip, fails, at) values (p_key, 1, now())
  on conflict (ip) do update set fails = case when kasyno.login_fails.at > now() - interval '10 minutes' then kasyno.login_fails.fails + 1 else 1 end, at = now();
$$;

create or replace function public.dk_login(p_token text default null, p_username text default null, p_password text default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; uname text := lower(btrim(coalesce(p_username, ''))); key text := coalesce(kasyno.client_ip(), 'konto:' || uname);
begin
  if exists (select 1 from kasyno.login_fails f where f.ip = key and f.fails >= 10 and f.at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'Za dużo nieudanych prób logowania. Spróbuj za kilka minut.');
  end if;
  delete from kasyno.login_fails where at < now() - interval '1 day';
  select * into u from kasyno.users where lower(username) = uname;
  if not found then
    perform kasyno.login_fail(key);
    perform pg_sleep(0.3);
    return jsonb_build_object('error', 'Nieprawidłowa nazwa użytkownika lub hasło');
  end if;
  if u.failed_logins >= 50 and u.failed_at > now() - interval '10 minutes' then
    return jsonb_build_object('error', 'Za dużo nieudanych prób logowania na to konto. Spróbuj za kilka minut.');
  end if;
  if u.pass_hash <> extensions.crypt(coalesce(p_password, ''), u.pass_hash) then
    update kasyno.users set
      failed_logins = case when failed_at > now() - interval '10 minutes' then failed_logins + 1 else 1 end,
      failed_at = now()
    where id = u.id;
    perform kasyno.login_fail(key);
    return jsonb_build_object('error', 'Nieprawidłowa nazwa użytkownika lub hasło');
  end if;
  if u.is_blocked then return jsonb_build_object('error', 'To konto zostało zablokowane przez administratora'); end if;
  update kasyno.users set failed_logins = 0, last_seen = now() where id = u.id;
  delete from kasyno.login_fails where ip = key;
  perform kasyno.log_access(u.id, 'login', p_device);
  return jsonb_build_object('token', kasyno.new_session(u.id), 'user', kasyno.user_json(u.id));
end $$;

create or replace function public.dk_logout(p_token text default null)
returns jsonb language sql security definer set search_path = '' as $$
  delete from kasyno.sessions where token = p_token;
  select '{"ok":true}'::jsonb;
$$;

create or replace function public.dk_me(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint;
begin
  select s.user_id into uid from kasyno.sessions s join kasyno.users u on u.id = s.user_id
  where s.token = p_token and s.expires_at > now() and not u.is_blocked;
  if uid is null then return jsonb_build_object('user', null); end if;
  perform kasyno.challenge_settle();
  perform kasyno.rakeback_close(uid);
  update kasyno.users set last_seen = now() where id = uid;
  return jsonb_build_object('user', kasyno.user_json(uid));
end $$;

create or replace function public.dk_change_password(p_token text default null, p_old text default null, p_new text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  if u.pass_hash <> extensions.crypt(coalesce(p_old, ''), u.pass_hash) then perform kasyno.fail('Obecne hasło jest nieprawidłowe'); end if;
  update kasyno.users set pass_hash = kasyno.hash_password(kasyno.check_password(p_new)) where id = u.id;
  delete from kasyno.sessions where user_id = u.id and token <> p_token;
  return '{"ok":true}';
end $$;

create or replace function public.dk_claim_bonus(p_token text default null, p_kind text default 'daily')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); amt bigint; per interval; v jsonb;
        label text := case p_kind when 'hourly' then 'Bonus godzinny' when 'daily' then 'Bonus dzienny' when 'weekly' then 'Bonus tygodniowy' when 'monthly' then 'Bonus miesięczny' end;
begin
  if label is null then perform kasyno.fail('Nieznany bonus'); end if;
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  amt := kasyno.bonus_amount(p_kind, u.wagered, u.prestige);
  if amt <= 0 then perform kasyno.fail(label || ' jest wyłączony'); end if;
  per := kasyno.bonus_period(p_kind);
  if p_kind = 'hourly' then
    update kasyno.users set last_hourly = now() where id = u.id and (last_hourly is null or last_hourly <= now() - per);
  elsif p_kind = 'daily' then
    update kasyno.users set last_bonus = now() where id = u.id and (last_bonus is null or last_bonus <= now() - per);
  elsif p_kind = 'weekly' then
    update kasyno.users set last_weekly = now() where id = u.id and (last_weekly is null or last_weekly <= now() - per);
  else
    update kasyno.users set last_monthly = now() where id = u.id and (last_monthly is null or last_monthly <= now() - per);
  end if;
  if not found then
    perform kasyno.fail(case p_kind when 'hourly' then 'Bonus godzinny już odebrany – wróć za godzinę!' when 'daily' then 'Bonus dzienny już odebrany – wróć jutro!'
                                    when 'weekly' then 'Bonus tygodniowy już odebrany – wróć za tydzień!'
                                    else 'Bonus miesięczny już odebrany – wróć za miesiąc!' end);
  end if;
  v := kasyno.vip(u.wagered);
  perform kasyno.adjust(u.id, amt, 'bonus', case when p_kind = 'hourly' then label else label || ' · VIP ' || (v ->> 'level') || ' ×' || replace(trim_scale((v ->> 'bonusMult')::numeric)::text, '.', ',') end
    || case when u.prestige > 0 then ' · Prestiż ' || u.prestige || ' ×' || replace(trim_scale(kasyno.prestige_mult(u.prestige))::text, '.', ',') else '' end, null);
  return jsonb_build_object('amount', amt, 'kind', p_kind, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ API: dane publiczne ═══════════════════════════
create or replace function public.dk_config(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s jsonb := kasyno.settings_all();
begin
  return jsonb_build_object(
    'minBet', s->'minBet', 'maxBet', s->'maxBet',
    'registrationOpen', s->'registrationOpen', 'hourlyBonus', s->'hourlyBonus', 'dailyBonus', s->'dailyBonus',
    'weeklyBonus', s->'weeklyBonus', 'monthlyBonus', s->'monthlyBonus', 'prestigeCost', s->'prestigeCost', 'prestigeReward', s->'prestigeReward', 'achRewardMult', s->'achRewardMult',
    'rakebackPct', s->'rakebackPct', 'rakebackRates', kasyno.rakeback_rates(),
    'ads', case when coalesce((s->>'adsEnabled')::boolean, false) and coalesce(s->>'adsClient', '') <> '' then jsonb_build_object(
      'client', s->>'adsClient', 'slot', nullif(s->>'adsSlot', ''), 'test', coalesce((s->>'adsTest')::boolean, false),
      'reward', coalesce((s->>'adsRewardEnabled')::boolean, false) and coalesce((s->>'adsReward')::numeric, 0) > 0) end,
    'gameLimits', (select jsonb_object_agg(g, jsonb_build_object('minBet', l.min_bet, 'maxBet', l.max_bet))
                   from jsonb_object_keys(kasyno.game_names()) g, lateral kasyno.game_limits(g) l),
    'vipLevels', kasyno.vip_levels(),
    'disabledGames', coalesce(s->'disabledGames', '[]'::jsonb),
    'plinkoTables', kasyno.plinko_tables(),
    'slotsPaytable', '[{"combo":["seven","seven","seven"],"multiplier":1000},{"combo":["diamond","diamond","diamond"],"multiplier":250},{"combo":["star","star","star"],"multiplier":100},{"combo":["bell","bell","bell"],"multiplier":50},{"combo":["grape","grape","grape"],"multiplier":20},{"combo":["lemon","lemon","lemon"],"multiplier":15},{"combo":["cherry","cherry","cherry"],"multiplier":10},{"combo":["cherry","cherry","any"],"multiplier":1.2}]'::jsonb);
end $$;

create or replace function public.dk_lobby(p_token text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'online', (select count(*) from kasyno.users where last_seen > now() - interval '5 minutes'),
    'perGame', coalesce((select jsonb_object_agg(game, jsonb_build_object('players', players, 'rounds', rounds))
                         from (select game, count(distinct user_id) players, count(*) rounds from kasyno.bets
                               where created_at > now() - interval '24 hours' group by game) g), '{}'::jsonb),
    'wins', coalesce((select jsonb_agg(w) from (
               select b.id, u.username, b.game, b.bet, b.payout, kasyno.ms(b.created_at) created_at
               from kasyno.bets b join kasyno.users u on u.id = b.user_id
               where b.payout > b.bet and kasyno.viewer(p_token) is not null order by b.id desc limit 20) w), '[]'::jsonb),
    'lastNumbers', coalesce((select jsonb_agg((details->>'number')::int) from (
               select details from kasyno.bets where game = 'roulette' order by id desc limit 15) r), '[]'::jsonb),
    'lastCrashes', coalesce((select jsonb_agg(c.crash_point order by c.id desc) from (
               select id, crash_point from kasyno.cr_rounds where settled order by id desc limit 15) c), '[]'::jsonb))
$$;

create or replace function public.dk_leaderboard(p_token text default null)
returns jsonb language sql security definer set search_path = '' as $$
  -- biggestWins i topMultipliers: od każdego gracza tylko jego najlepszy wynik, żeby jedna osoba nie zajęła całej listy
  select jsonb_build_object(
    'locked', kasyno.viewer(p_token) is null,
    'richest', coalesce((select jsonb_agg(r) from (
        select username, avatar_v av, balance, wagered from kasyno.users where not is_blocked and is_approved
          and kasyno.viewer(p_token) is not null order by balance desc limit 20) r), '[]'::jsonb),
    'biggestWins', coalesce((select jsonb_agg(r) from (
        select username, av, game, bet, payout, created_at from (
          select distinct on (b.user_id) b.id, u.username, u.avatar_v av, b.game, b.bet, b.payout, kasyno.ms(b.created_at) created_at
          from kasyno.bets b join kasyno.users u on u.id = b.user_id
          where b.payout > b.bet and b.created_at >= coalesce(u.stats_from, '-infinity') and kasyno.viewer(p_token) is not null
          order by b.user_id, b.payout - b.bet desc, b.id) t
        order by payout - bet desc, id limit 20) r), '[]'::jsonb),
    'topMultipliers', coalesce((select jsonb_agg(r) from (
        select username, av, game, bet, payout, created_at from (
          select distinct on (b.user_id) b.id, u.username, u.avatar_v av, b.game, b.bet, b.payout, kasyno.ms(b.created_at) created_at
          from kasyno.bets b join kasyno.users u on u.id = b.user_id
          where b.payout > b.bet and b.created_at >= coalesce(u.stats_from, '-infinity') and kasyno.viewer(p_token) is not null
          order by b.user_id, b.payout::numeric / b.bet desc, b.id) t
        order by payout::numeric / bet desc, id limit 20) r), '[]'::jsonb))
$$;

create or replace function public.dk_history(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  return jsonb_build_object(
    'bets', coalesce((select jsonb_agg(r) from (
        select id, game, bet, payout, details, kasyno.ms(created_at) created_at from kasyno.bets
        where user_id = u.id order by id desc limit 100) r), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(r) from (
        select id, type, amount, balance_after, game, note, kasyno.ms(created_at) created_at from kasyno.transactions
        where user_id = u.id and type not in ('bet', 'win') order by id desc limit 50) r), '[]'::jsonb));
end $$;

-- ═══════════════════════════ GRA: ruletka ═══════════════════════════
/** Czy zestaw liczb to poprawny zakład wewnętrzny na stole (split, street, corner, linia, z zerem). */
create or replace function kasyno.roulette_inside_ok(t text, p_nums int[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare nums int[]; n int; a int;
begin
  n := cardinality(p_nums);
  if n is null or n = 0 then return false; end if;
  if (select count(distinct x) from unnest(p_nums) x) <> n then return false; end if;
  if exists (select 1 from unnest(p_nums) x where x is null or x < 0 or x > 36) then return false; end if;
  nums := array(select x from unnest(p_nums) x order by x);
  a := nums[1];
  case t
    when 'split' then   -- 2 sąsiednie liczby (17:1)
      return n = 2 and (
        (a = 0 and nums[2] between 1 and 3)
        or (a >= 1 and nums[2] = a + 3)
        or (a >= 1 and nums[2] = a + 1 and a % 3 <> 0));
    when 'street' then  -- 3 liczby w kolumnie stołu (11:1)
      return n = 3 and a >= 1 and a % 3 = 1 and nums = array[a, a + 1, a + 2];
    when 'trio' then    -- 0-1-2 lub 0-2-3 (11:1)
      return nums = array[0, 1, 2] or nums = array[0, 2, 3];
    when 'corner' then  -- 4 liczby w rogu (8:1)
      return n = 4 and a >= 1 and a % 3 <> 0 and a <= 32 and nums = array[a, a + 1, a + 3, a + 4];
    when 'basket' then  -- 0-1-2-3 (8:1)
      return nums = array[0, 1, 2, 3];
    when 'line' then    -- 6 liczb, dwa sąsiednie streety (5:1)
      return n = 6 and a >= 1 and a % 3 = 1 and a <= 31 and nums = array[a, a + 1, a + 2, a + 3, a + 4, a + 5];
    else
      return false;
  end case;
end $$;

create or replace function public.dk_roulette_spin(p_token text default null, p_bets jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  reds int[] := array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
  b jsonb; t text; v int; nums int[]; a bigint; total bigint := 0; payout bigint := 0;
  norm jsonb := '[]'; n int; col text; won boolean; mult int;
begin
  if p_bets is null or jsonb_typeof(p_bets) <> 'array' or jsonb_array_length(p_bets) = 0 then
    perform kasyno.fail('Postaw przynajmniej jeden zakład');
  end if;
  if jsonb_array_length(p_bets) > 300 then perform kasyno.fail('Za dużo zakładów naraz'); end if;
  for b in select * from jsonb_array_elements(p_bets) loop
    t := b->>'type';
    if t is null or t not in ('straight','split','street','trio','corner','basket','line',
                              'red','black','odd','even','low','high','dozen','column') then
      perform kasyno.fail('Nieznany typ zakładu');
    end if;
    v := null; nums := null;
    if t = 'straight' then
      v := (b->>'value')::int;
      if v is null or v < 0 or v > 36 then perform kasyno.fail('Nieprawidłowy numer'); end if;
      nums := array[v];
    elsif t in ('dozen', 'column') then
      v := (b->>'value')::int;
      if v is null or v not in (1, 2, 3) then perform kasyno.fail('Nieprawidłowy zakład'); end if;
    elsif t in ('split','street','trio','corner','basket','line') then
      if jsonb_typeof(b->'numbers') is distinct from 'array' then perform kasyno.fail('Nieprawidłowy zakład'); end if;
      nums := array(select x::int from jsonb_array_elements_text(b->'numbers') x order by x::int);
      if not kasyno.roulette_inside_ok(t, nums) then perform kasyno.fail('Nieprawidłowe pola zakładu'); end if;
    end if;
    a := kasyno.cents((b->>'amount')::numeric);
    if a <= 0 then perform kasyno.fail('Kwota zakładu musi być dodatnia'); end if;
    norm := norm || jsonb_build_array(jsonb_build_object('type', t, 'value', v, 'numbers', to_jsonb(nums), 'amount', a));
    total := total + a;
  end loop;

  perform kasyno.validate_stake(total, 'roulette');
  perform kasyno.take_bet(u.id, total, 'roulette');
  perform kasyno.fair_user(u.id);

  n := kasyno.rand_int(37);
  col := case when n = 0 then 'green' when n = any(reds) then 'red' else 'black' end;
  for b in select * from jsonb_array_elements(norm) loop
    t := b->>'type'; v := (b->>'value')::int; a := (b->>'amount')::bigint;
    nums := case when jsonb_typeof(b->'numbers') = 'array'
                 then array(select x::int from jsonb_array_elements_text(b->'numbers') x) end;
    won := case t
      when 'red' then col = 'red'
      when 'black' then col = 'black'
      when 'odd' then n > 0 and n % 2 = 1
      when 'even' then n > 0 and n % 2 = 0
      when 'low' then n between 1 and 18
      when 'high' then n between 19 and 36
      when 'dozen' then n > 0 and (n - 1) / 12 + 1 = v
      when 'column' then n > 0 and (n - 1) % 3 + 1 = v
      else n = any(nums)                               -- straight i zakłady wewnętrzne
    end;
    -- Łączny zwrot (ze stawką): wewnętrzne 36 / liczba pól, tuzin/kolumna 3, proste 2.
    mult := case
      when nums is not null then 36 / cardinality(nums)
      when t in ('dozen', 'column') then 3
      else 2 end;
    if won then payout := payout + a * mult; end if;
  end loop;

  perform kasyno.pay_win(u.id, payout, 'roulette');
  perform kasyno.record_bet(u.id, 'roulette', total, payout, jsonb_build_object('number', n, 'color', col, 'bets', norm));
  return jsonb_build_object('number', n, 'color', col, 'payout', payout, 'bet', total, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ GRA: kości ═══════════════════════════
create or replace function public.dk_dice_roll(p_token text default null, p_amount numeric default null, p_target numeric default null, p_mode text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  t numeric := round(p_target, 2);
  winning int; chance numeric; mult numeric; roll numeric; won boolean; payout bigint;
begin
  perform kasyno.validate_stake(bet, 'dice');
  if t is null or t < 2 or t > 98 then perform kasyno.fail('Próg musi być w zakresie 2–98'); end if;
  if p_mode is null or p_mode not in ('under', 'over') then perform kasyno.fail('Wybierz: poniżej lub powyżej'); end if;
  winning := case when p_mode = 'under' then round(t * 100) else 9999 - round(t * 100) end;
  chance := winning / 100.0;
  mult := floor(99 / chance * 10000) / 10000;

  perform kasyno.take_bet(u.id, bet, 'dice');
  perform kasyno.fair_user(u.id);
  roll := kasyno.rand_int(10000) / 100.0;
  won := case when p_mode = 'under' then roll < t else roll > t end;
  payout := case when won then floor(bet * mult) else 0 end;
  perform kasyno.pay_win(u.id, payout, 'dice');
  perform kasyno.record_bet(u.id, 'dice', bet, payout,
    jsonb_build_object('roll', roll, 'target', t, 'mode', p_mode, 'multiplier', mult));
  return jsonb_build_object('roll', roll, 'target', t, 'mode', p_mode, 'chance', chance, 'multiplier', mult,
    'won', won, 'payout', payout, 'bet', bet, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ RULETKA: presety gracza ═══════════════════════════
-- Gracz zapisuje układ żetonów pod nazwą (do 12 presetów) i stawia go potem jednym kliknięciem –
-- w zwykłej ruletce i w ruletce na żywo. Tu tylko przechowywanie; same zakłady sprawdza gra przy obstawianiu.
create or replace function kasyno.rpreset_list(p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'bets', bets,
           'total', (select sum(v::bigint) from jsonb_each_text(bets) e(k, v))) order by created_at), '[]'::jsonb)
  from kasyno.roulette_presets where user_id = p_uid
$$;

create or replace function public.dk_rpreset_list(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  return jsonb_build_object('presets', kasyno.rpreset_list(u.id));
end $$;

create or replace function public.dk_rpreset_save(p_token text default null, p_name text default null, p_bets jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
        e record; n int := 0; clean jsonb := '{}';
begin
  if char_length(nm) < 1 or char_length(nm) > 24 then perform kasyno.fail('Nazwa presetu: od 1 do 24 znaków'); end if;
  if p_bets is null or jsonb_typeof(p_bets) <> 'object' then perform kasyno.fail('Najpierw postaw żetony na stole'); end if;
  for e in select key, value from jsonb_each(p_bets) loop
    n := n + 1;
    if n > 160 then perform kasyno.fail('Za dużo pól w presecie'); end if;
    if e.key !~ '^(straight:([0-9]|[12][0-9]|3[0-6])|(split|street|trio|corner|basket|line):[0-9]{1,2}(-[0-9]{1,2}){1,5}|(column|dozen):[123]|(red|black|odd|even|low|high):)$' then
      perform kasyno.fail('Nieprawidłowe pole w presecie');
    end if;
    if jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric <> floor((e.value #>> '{}')::numeric)
       or (e.value #>> '{}')::numeric <= 0 or (e.value #>> '{}')::numeric > 100000000 then
      perform kasyno.fail('Nieprawidłowa kwota w presecie');
    end if;
    clean := clean || jsonb_build_object(e.key, (e.value #>> '{}')::bigint);
  end loop;
  if n = 0 then perform kasyno.fail('Najpierw postaw żetony na stole'); end if;
  if not exists (select 1 from kasyno.roulette_presets where user_id = u.id and name = nm)
     and (select count(*) from kasyno.roulette_presets where user_id = u.id) >= 12 then
    perform kasyno.fail('Możesz mieć najwyżej 12 presetów – usuń któryś');
  end if;
  insert into kasyno.roulette_presets(user_id, name, bets) values (u.id, nm, clean)
  on conflict (user_id, name) do update set bets = excluded.bets;
  return jsonb_build_object('presets', kasyno.rpreset_list(u.id));
end $$;

create or replace function public.dk_rpreset_delete(p_token text default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  delete from kasyno.roulette_presets where user_id = u.id and name = p_name;
  return jsonb_build_object('presets', kasyno.rpreset_list(u.id));
end $$;

-- ═══════════════════════════ GRA: Piekielna Przeprawa (RTP 99%) ═══════════════════════════
-- Koziołek przechodzi przez pasy piekielnej ulicy. Na pasie i wózek przejeżdża go z szansą p_i = (p0 + (i − 1)·dp) / 1000
-- (każdy kolejny pas groźniejszy). Gracz po każdym pasie może wypłacić: mnożnik po k pasach = ⌊0,99 / Π(1 − p_i) · 100⌋ / 100.
-- Poziomy: easy 20 pasów (4% + 1%/pas) · medium 20 (12% + 1,5%) · hard 16 (20% + 2%) · expert 12 (30% + 3%).
-- Cały przebieg losujemy przy starcie: dla każdego pasu rand_int(1000) < p_i → wózek (liczy się pierwszy taki pas).
create or replace function kasyno.cross_cfg(p_diff text, out lanes int, out p0 int, out dp int)
language plpgsql immutable set search_path = '' as $$
begin
  case p_diff
    when 'easy' then lanes := 20; p0 := 40; dp := 10;
    when 'medium' then lanes := 20; p0 := 120; dp := 15;
    when 'hard' then lanes := 16; p0 := 200; dp := 20;
    when 'expert' then lanes := 12; p0 := 300; dp := 30;
    else lanes := null;
  end case;
end $$;

create or replace function kasyno.cross_mults(p_diff text) returns numeric[]
language plpgsql immutable set search_path = '' as $$
declare c record; sv numeric := 1; out numeric[] := '{}'; i int;
begin
  select * into c from kasyno.cross_cfg(p_diff);
  for i in 1..c.lanes loop
    sv := sv * (1000 - (c.p0 + (i - 1) * c.dp)) / 1000;
    out := out || round(floor(0.99 / sv * 100) / 100, 2);
  end loop;
  return out;
end $$;

create or replace function kasyno.cross_view(g kasyno.cross_games, p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare m numeric[];
begin
  if g.user_id is null then return jsonb_build_object('game', null, 'user', kasyno.user_json(p_uid)); end if;
  m := kasyno.cross_mults(g.difficulty);
  return jsonb_build_object(
    'game', jsonb_build_object(
      'status', g.status, 'bet', g.bet, 'difficulty', g.difficulty, 'lanes', g.lanes, 'step', g.step,
      'multiplier', case when g.step > 0 then m[g.step] else 1 end,
      'multipliers', to_jsonb(m), 'payout', g.payout,
      'crash', case when g.status <> 'running' and g.crash <= g.lanes then g.crash end),
    'user', kasyno.user_json(p_uid));
end $$;

create or replace function kasyno.cross_finish(g kasyno.cross_games) returns kasyno.cross_games
language plpgsql set search_path = '' as $$
declare x numeric := 0;
begin
  if g.status = 'cashed' then
    x := (kasyno.cross_mults(g.difficulty))[g.step];
    g.payout := floor(g.bet * x);
    perform kasyno.pay_win(g.user_id, g.payout, 'cross');
  else
    g.payout := 0;
  end if;
  update kasyno.cross_games set status = g.status, step = g.step, payout = g.payout, updated_at = now() where user_id = g.user_id;
  perform kasyno.record_bet(g.user_id, 'cross', g.bet, g.payout, jsonb_build_object(
    'fair', g.fair, 'difficulty', g.difficulty, 'lanes', g.lanes, 'step', g.step,
    'crash', case when g.crash <= g.lanes then g.crash end, 'multiplier', x));
  return g;
end $$;

create or replace function public.dk_cross_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.cross_games;
begin
  select * into g from kasyno.cross_games where user_id = u.id;
  return kasyno.cross_view(g, u.id);
end $$;

create or replace function public.dk_cross_start(p_token text default null, p_amount numeric default null, p_difficulty text default 'medium')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); bet bigint := kasyno.cents(p_amount); g kasyno.cross_games;
        c record; cr int; i int; fair jsonb;
begin
  perform kasyno.validate_stake(bet, 'cross');
  select * into c from kasyno.cross_cfg(p_difficulty);
  if c.lanes is null then perform kasyno.fail('Nieznany poziom trudności'); end if;
  select * into g from kasyno.cross_games where user_id = u.id for update;
  if found and g.status = 'running' then perform kasyno.fail('Najpierw dokończ obecną przeprawę'); end if;
  perform kasyno.take_bet(u.id, bet, 'cross');
  fair := kasyno.fair_user(u.id);
  perform set_config('kasyno.finfo', '', true);
  cr := c.lanes + 1;
  for i in 1..c.lanes loop          -- zawsze tyle losowań, ile pasów (łatwiej sprawdzić w Uczciwości)
    if kasyno.rand_int(1000) < c.p0 + (i - 1) * c.dp and cr > c.lanes then cr := i; end if;
  end loop;
  perform kasyno.fair_stop();
  delete from kasyno.cross_games where user_id = u.id;
  insert into kasyno.cross_games(user_id, bet, difficulty, lanes, crash, step, status, fair)
  values (u.id, bet, p_difficulty, c.lanes, cr, 0, 'running', fair)
  returning * into g;
  return kasyno.cross_view(g, u.id);
end $$;

create or replace function public.dk_cross_step(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.cross_games;
begin
  select * into g from kasyno.cross_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej przeprawy – kliknij „Graj”'); end if;
  g.step := g.step + 1;
  if g.step = g.crash then
    g.status := 'lost';
    g := kasyno.cross_finish(g);
  elsif g.step = g.lanes then
    g.status := 'cashed';                            -- druga strona ulicy
    g := kasyno.cross_finish(g);
  else
    update kasyno.cross_games set step = g.step, updated_at = now() where user_id = u.id;
  end if;
  return kasyno.cross_view(g, u.id);
end $$;

create or replace function public.dk_cross_cashout(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.cross_games;
begin
  select * into g from kasyno.cross_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej przeprawy'); end if;
  if g.step = 0 then perform kasyno.fail('Przejdź przynajmniej jeden pas, zanim wypłacisz'); end if;
  g.status := 'cashed';
  g := kasyno.cross_finish(g);
  return kasyno.cross_view(g, u.id);
end $$;

-- ═══════════════════════════ GRA: Diabelskie Wiertła (RTP 99%) ═══════════════════════════
-- Trzy wiertła wiercą jednocześnie; każde zatrzymuje się na losowym mnożniku (jak w Crashu: ⌊99 / (1 − r)⌋ / 100, min. 1×,
-- r = 0…999 999 / 1 000 000, maks. 1000×). Gracz wybiera jedno wiertło i mnożnik docelowy – wygrywa cel × stawka,
-- jeśli jego wiertło dowierci się co najmniej do celu. Szansa wygranej = 99% / cel.
create or replace function public.dk_drill(p_token text default null, p_amount numeric default null, p_target numeric default null, p_pick int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  t numeric := round(p_target, 2);
  res numeric[] := '{}'; r int; i int; won boolean; payout bigint;
begin
  perform kasyno.validate_stake(bet, 'drill');
  if t is null or t < 1.01 or t > 1000 then perform kasyno.fail('Mnożnik docelowy: od 1,01 do 1000'); end if;
  if p_pick is null or p_pick not between 0 and 2 then perform kasyno.fail('Wybierz wiertło'); end if;
  perform kasyno.take_bet(u.id, bet, 'drill');
  perform kasyno.fair_user(u.id);
  for i in 1..3 loop
    r := kasyno.rand_int(1000000);
    res := res || least(1000, greatest(1, (99000000 / (1000000 - r)::bigint) / 100.0));
  end loop;
  won := res[p_pick + 1] >= t;
  payout := case when won then floor(bet * t) else 0 end;
  perform kasyno.pay_win(u.id, payout, 'drill');
  perform kasyno.record_bet(u.id, 'drill', bet, payout,
    jsonb_build_object('target', t, 'pick', p_pick, 'results', to_jsonb(res), 'result', res[p_pick + 1], 'multiplier', t));
  return jsonb_build_object('results', to_jsonb(res), 'target', t, 'pick', p_pick, 'won', won, 'payout', payout, 'bet', bet,
    'chance', round(99 / t, 4), 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ GRA: Plinko (RTP ≈ 98–99%) ═══════════════════════════
/** Mnożniki przegródek: ryzyko → liczba rzędów → tablica (od lewej do prawej). */
create or replace function kasyno.plinko_tables() returns jsonb
language sql immutable set search_path = '' as $$ select '{"low":{"8":[5.6,2.0,1.1,1.0,0.5,1.0,1.1,2.0,5.6],"9":[6.3,3.4,1.9,1.0,0.5,0.5,1.0,1.9,3.4,6.3],"10":[7.2,2.8,1.4,1.1,1.0,0.5,1.0,1.1,1.4,2.8,7.2],"11":[8.1,4.4,2.6,1.5,1.0,0.5,0.5,1.0,1.5,2.6,4.4,8.1],"12":[9.2,3.8,2.0,1.2,1.1,1.0,0.5,1.0,1.1,1.2,2.0,3.8,9.2],"13":[10,5.8,3.3,2.1,1.3,1.0,0.5,0.5,1.0,1.3,2.1,3.3,5.8,10],"14":[12,5.0,2.6,1.6,1.3,1.0,1.0,0.5,1.0,1.0,1.3,1.6,2.6,5.0,12],"15":[13,7.4,4.3,2.7,1.8,1.2,1.0,0.5,0.5,1.0,1.2,1.8,2.7,4.3,7.4,13],"16":[15,6.7,3.5,2.1,1.5,1.2,1.0,1.0,0.5,1.0,1.0,1.2,1.5,2.1,3.5,6.7,15]},"medium":{"8":[13,4.4,1.2,0.6,0.3,0.6,1.2,4.4,13],"9":[17,6.9,1.3,0.9,0.4,0.4,0.9,1.3,6.9,17],"10":[22,6.7,2.4,1.2,0.6,0.3,0.6,1.2,2.4,6.7,22],"11":[29,14,5.3,1.2,0.6,0.3,0.3,0.6,1.2,5.3,14,29],"12":[38,12,3.8,1.7,1.2,0.6,0.3,0.6,1.2,1.7,3.8,12,38],"13":[50,20,7.7,3.0,1.2,0.7,0.3,0.3,0.7,1.2,3.0,7.7,20,50],"14":[65,17,5.9,2.7,1.5,1.2,0.6,0.3,0.6,1.2,1.5,2.7,5.9,17,65],"15":[85,34,14,5.7,2.4,1.1,0.6,0.3,0.3,0.6,1.1,2.4,5.7,14,34,85],"16":[111,29,9.8,4.0,2.1,1.4,1.2,0.6,0.3,0.6,1.2,1.4,2.1,4.0,9.8,29,111]},"high":{"8":[29,2.9,1.6,0.4,0.2,0.4,1.6,2.9,29],"9":[44,9.5,1.8,0.4,0.2,0.2,0.4,1.8,9.5,44],"10":[68,18,1.6,0.5,0.4,0.3,0.4,0.5,1.6,18,68],"11":[105,18,3.9,1.6,0.4,0.2,0.2,0.4,1.6,3.9,18,105],"12":[160,35,7.4,1.7,0.5,0.3,0.2,0.3,0.5,1.7,7.4,35,160],"13":[246,35,7.5,2.6,1.6,0.4,0.2,0.2,0.4,1.6,2.6,7.5,35,246],"14":[377,77,17,4.5,1.4,0.4,0.3,0.2,0.3,0.4,1.4,4.5,17,77,377],"15":[579,76,15,4.5,2.0,1.6,0.4,0.2,0.2,0.4,1.6,2.0,4.5,15,76,579],"16":[888,147,30,7.9,2.8,1.8,0.4,0.3,0.2,0.3,0.4,1.8,2.8,7.9,30,147,888]},"expert":{"8":[66,2.8,0.5,0.3,0.2,0.3,0.5,2.8,66],"9":[118,2.0,0.8,0.6,0.3,0.3,0.6,0.8,2.0,118],"10":[209,8.9,2.6,0.3,0.2,0.1,0.2,0.3,2.6,8.9,209],"11":[373,31,2.5,0.3,0.2,0.1,0.1,0.2,0.3,2.5,31,373],"12":[663,62,2.5,0.4,0.3,0.2,0.1,0.2,0.3,0.4,2.5,62,663],"13":[1181,62,7.2,2.7,0.4,0.2,0.1,0.1,0.2,0.4,2.7,7.2,62,1181],"14":[2103,157,15,2.5,0.3,0.2,0.2,0.1,0.2,0.2,0.3,2.5,15,157,2103],"15":[3744,172,18,4.2,2.5,0.3,0.2,0.1,0.1,0.2,0.3,2.5,4.2,18,172,3744],"16":[6666,363,34,5.9,2.9,0.4,0.3,0.2,0.1,0.2,0.3,0.4,2.9,5.9,34,363,6666]}}'::jsonb $$;

/** Kulka spada przez p_rows rzędów kołków; w każdym rzędzie losowo w lewo (0) lub w prawo (1). */
create or replace function public.dk_plinko_drop(p_token text default null, p_amount numeric default null,
  p_risk text default null, p_rows int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  path int[] := '{}'; slot int := 0; d int; i int; mult numeric; payout bigint;
begin
  perform kasyno.validate_stake(bet, 'plinko');
  if p_risk is null or p_risk not in ('low', 'medium', 'high', 'expert') then perform kasyno.fail('Wybierz poziom ryzyka'); end if;
  if p_rows is null or p_rows < 8 or p_rows > 16 then perform kasyno.fail('Liczba rzędów: od 8 do 16'); end if;
  perform kasyno.take_bet(u.id, bet, 'plinko');
  perform kasyno.fair_user(u.id);
  for i in 1..p_rows loop
    d := kasyno.rand_int(2);
    path := path || d;
    slot := slot + d;
  end loop;
  mult := (kasyno.plinko_tables()->p_risk->(p_rows::text)->>slot)::numeric;
  payout := floor(bet * mult);
  perform kasyno.pay_win(u.id, payout, 'plinko');
  perform kasyno.record_bet(u.id, 'plinko', bet, payout,
    jsonb_build_object('risk', p_risk, 'rows', p_rows, 'slot', slot, 'multiplier', mult));
  return jsonb_build_object('path', to_jsonb(path), 'slot', slot, 'multiplier', mult, 'payout', payout, 'bet', bet,
    'risk', p_risk, 'rows', p_rows, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ AUTOMATY: bonus ujawniany spin po spinie ═══════════════════════════
create or replace function kasyno.slot_no_pending(p_uid bigint, p_game text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if exists (select 1 from kasyno.slot_bonus where user_id = p_uid and game = p_game) then
    perform kasyno.fail('Najpierw dokończ trwający bonus');
  end if;
end $$;

/** Rozliczenie rundy automatu. Bez darmowych spinów – wypłata od razu. Z darmowymi spinami – wypłata tylko spinu
    bazowego, a reszta czeka w kasyno.slot_bonus i jest ujawniana po jednym spinie (dk_slot_bonus_next). */
create or replace function kasyno.slot_settle(p_uid bigint, p_game text, p_bet bigint, p_cost bigint, p_basex numeric,
  p_fs jsonb, p_payout bigint, p_details jsonb, p_summary jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare basepay bigint := least(floor(p_bet * p_basex)::bigint, p_payout); fi text := nullif(current_setting('kasyno.finfo', true), '');
begin
  perform kasyno.fair_stop();
  if fi is not null then p_details := p_details || jsonb_build_object('fair', fi::jsonb); perform set_config('kasyno.finfo', '', true); end if;
  if jsonb_array_length(p_fs) = 0 then
    perform kasyno.pay_win(p_uid, p_payout, p_game);
    perform kasyno.record_bet(p_uid, p_game, p_cost, p_payout, p_details);
    return p_summary || jsonb_build_object('free', '[]'::jsonb, 'pending', false, 'user', kasyno.user_json(p_uid));
  end if;
  perform kasyno.pay_win(p_uid, basepay, p_game);
  insert into kasyno.slot_bonus(user_id, game, bet, cost, spins, credited, payout, details, summary)
  values (p_uid, p_game, p_bet, p_cost, p_fs, basepay, p_payout, p_details, p_summary);
  -- wynik całego bonusu zostaje na serwerze; strona dostaje tylko spin bazowy
  return (p_summary - 'freeX' - 'totalX' - 'capped' - 'payout')
    || jsonb_build_object('free', '[]'::jsonb, 'pending', true, 'payout', basepay, 'user', kasyno.user_json(p_uid));
end $$;

/** Ujawnia i wypłaca kolejny darmowy spin trwającego bonusu. */
create or replace function public.dk_slot_bonus_next(p_token text default null, p_game text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); b kasyno.slot_bonus; sp jsonb; done boolean; target bigint; add bigint;
begin
  select * into b from kasyno.slot_bonus where user_id = u.id and game = p_game for update;
  if not found then perform kasyno.fail('Nie masz trwającego bonusu'); end if;
  sp := b.spins->b.step;
  done := b.step + 1 >= jsonb_array_length(b.spins);
  target := case when done then b.payout else least(b.payout, floor(b.bet * (sp->>'cum')::numeric)::bigint) end;
  add := greatest(0, target - b.credited);
  perform kasyno.pay_win(u.id, add, b.game);
  if done then
    perform kasyno.record_bet(u.id, b.game, b.cost, b.payout, b.details);
    delete from kasyno.slot_bonus where user_id = u.id and game = p_game;
  else
    update kasyno.slot_bonus set step = step + 1, credited = greatest(credited, target) where user_id = u.id and game = p_game;
  end if;
  return jsonb_build_object('spin', sp, 'step', b.step + 1, 'done', done, 'added', add,
    'final', case when done then b.summary end, 'user', kasyno.user_json(u.id));
end $$;

/** Trwający bonus (do wznowienia po odświeżeniu strony): ustawienia i ostatni ujawniony spin. */
create or replace function public.dk_slot_bonus_state(p_token text default null, p_game text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); b kasyno.slot_bonus;
begin
  select * into b from kasyno.slot_bonus where user_id = u.id and game = p_game;
  if not found then return jsonb_build_object('pending', false); end if;
  return jsonb_build_object('pending', true, 'bet', b.bet, 'cost', b.cost, 'buy', (b.summary->>'buy')::boolean,
    'side', b.summary->>'side', 'fsStart', b.summary->'fsStart', 'step', b.step,
    'last', case when b.step > 0 then b.spins->(b.step - 1) end);
end $$;

-- ═══════════════════════════ GRA: Łódzka Ustawka (automat 6×5, RTP ≈ 96%) ═══════════════════════════
-- Wygrana za 8+ takich samych symboli w dowolnym miejscu. Wygrane symbole znikają, reszta opada, nowe spadają z góry
-- (kaskada), dopóki są wygrane. Symbole „BUM” (mnożniki 2–500×) mnożą wygraną całej kaskady.
-- 4+ symbole USTAWKA = 15 darmowych spinów; w nich mnożniki sumują się na cały bonus, 3+ USTAWKA = +5 spinów.
-- Bonus można kupić za 100× stawki. Maksymalna wygrana: 5000× stawki.

/** Tabela wypłat (× stawka) dla 8–9, 10–11 i 12+ symboli. */
create or replace function kasyno.zl_pay() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"h1":[15,35,70],"h2":[3.5,14,35],"h3":[3,7,22],"h4":[2.2,3.6,14],"h5":[1.4,2.4,10],
           "l1":[1.2,1.8,7],"l2":[0.7,1.4,6],"l3":[0.6,1.2,5],"l4":[0.35,1,3]}'::jsonb
$$;

/** Losuje symbol na jedno pole (wagi ×100). fs = darmowe spiny: częstsze i większe mnożniki. */
create or replace function kasyno.zl_cell(fs boolean) returns text
language plpgsql volatile set search_path = '' as $$
declare
  syms text[] := array['h1','h2','h3','h4','h5','l1','l2','l3','l4','S','M'];
  w int[] := array[400,600,700,800,900,1000,1100,1200,1300, case when fs then 125 else 147 end, case when fs then 550 else 70 end];
  mv int[] := array[2,3,4,5,6,8,10,12,15,20,25,50,100,250,500];
  mw int[] := case when fs then array[23000,17000,12500,10000,9000,7800,5000,3400,2400,1600,1200,500,180,50,15]
                           else array[20000,15000,12000,10000,7000,5000,4000,2500,1500,1000,700,300,120,30,10] end;
  r int; i int; j int; t int := 0; tm int := 0;
begin
  for i in 1..11 loop t := t + w[i]; end loop;
  r := kasyno.rand_int(t);
  for i in 1..11 loop
    if r < w[i] then
      if syms[i] <> 'M' then return syms[i]; end if;
      for j in 1..15 loop tm := tm + mw[j]; end loop;
      r := kasyno.rand_int(tm);
      for j in 1..15 loop
        if r < mw[j] then return 'M' || mv[j]; end if;
        r := r - mw[j];
      end loop;
      return 'M2';
    end if;
    r := r - w[i];
  end loop;
  return 'l4';
end $$;

/** Jeden spin z kaskadami. Siatka: 30 pól, kolumnami (indeks = kolumna*5 + wiersz, wiersz 0 = góra).
    Zwraca: grid (start), steps [{wins:[{s,n,x}], removed:[indeksy], grid}], x (wygrana × stawka przed mnożnikiem),
    mult (suma mnożników na końcu), sc (liczba USTAWKA na końcu). */
create or replace function kasyno.zl_spin(fs boolean) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  pay jsonb := kasyno.zl_pay();
  g text[]; ng text[]; col text[]; start text[]; steps jsonb := '[]'; wins jsonb; rem int[]; winsyms text[];
  s text; n int; x numeric := 0; sx numeric; i int; c int; r int; mult int := 0; sc int := 0;
begin
  g := array(select kasyno.zl_cell(fs) from generate_series(1, 30));
  start := g;
  loop
    wins := '[]'; winsyms := '{}';
    for s, n in select v, count(*) from unnest(g) v where pay ? v group by v loop
      if n >= 8 then
        sx := (pay->s->>(case when n >= 12 then 2 when n >= 10 then 1 else 0 end))::numeric;
        x := x + sx;
        winsyms := winsyms || s;
        wins := wins || jsonb_build_object('s', s, 'n', n, 'x', sx);
      end if;
    end loop;
    exit when cardinality(winsyms) = 0;
    rem := array(select i0 - 1 from generate_subscripts(g, 1) i0 where g[i0] = any(winsyms));
    ng := '{}';
    for c in 0..5 loop
      col := '{}';
      for r in 0..4 loop
        if not (g[c * 5 + r + 1] = any(winsyms)) then col := col || g[c * 5 + r + 1]; end if;
      end loop;
      while cardinality(col) < 5 loop col := kasyno.zl_cell(fs) || col; end loop;
      ng := ng || col;
    end loop;
    g := ng;
    steps := steps || jsonb_build_object('wins', wins, 'removed', to_jsonb(rem), 'grid', to_jsonb(g));
  end loop;
  for i in 1..30 loop
    if g[i] = 'S' then sc := sc + 1; elsif left(g[i], 1) = 'M' then mult := mult + substr(g[i], 2)::int; end if;
  end loop;
  return jsonb_build_object('grid', to_jsonb(start), 'steps', steps, 'x', x, 'mult', mult, 'sc', sc);
end $$;

create or replace function public.dk_zule_spin(p_token text default null, p_amount numeric default null, p_buy boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  buy boolean := coalesce(p_buy, false);
  cost bigint; base jsonb; sp jsonb; fs jsonb := '[]'; tot numeric := 0; bx numeric := 0; scx numeric := 0;
  left_ int := 0; tm int := 0; spinx numeric; fsx numeric := 0; capped boolean := false; payout bigint; nfs int := 0;
  cap constant numeric := 5000;
begin
  perform kasyno.slot_no_pending(u.id, 'zule');
  perform kasyno.validate_stake(bet, 'zule');
  cost := case when buy then bet * 100 else bet end;
  perform kasyno.take_bet(u.id, cost, 'zule');
  perform kasyno.fair_user(u.id);
  if not buy then
    base := kasyno.zl_spin(false);
    if (base->>'x')::numeric > 0 then bx := (base->>'x')::numeric * greatest((base->>'mult')::int, 1); end if;
    scx := case when (base->>'sc')::int >= 6 then 100 when (base->>'sc')::int = 5 then 5 when (base->>'sc')::int = 4 then 3 else 0 end;
    tot := bx + scx;
    if (base->>'sc')::int >= 4 then left_ := 15; end if;
  else
    left_ := 15;
  end if;
  while left_ > 0 and tot < cap loop
    left_ := left_ - 1; nfs := nfs + 1;
    sp := kasyno.zl_spin(true);
    spinx := 0;
    if (sp->>'x')::numeric > 0 then
      tm := tm + (sp->>'mult')::int;
      spinx := (sp->>'x')::numeric * greatest(tm, 1);
    end if;
    if (sp->>'sc')::int >= 3 then left_ := left_ + 5; end if;
    fsx := fsx + spinx; tot := tot + spinx;
    fs := fs || (sp || jsonb_build_object('tm', tm, 'spinX', spinx, 'left', left_, 'retrig', (sp->>'sc')::int >= 3, 'cum', least(tot, cap)));
  end loop;
  if tot >= cap then tot := cap; capped := true; end if;
  payout := floor(bet * tot);
  return kasyno.slot_settle(u.id, 'zule', bet, cost, least(bx + scx, cap), fs, payout,
    jsonb_build_object('buy', buy, 'x', tot, 'freeSpins', nfs, 'fsMult', tm, 'capped', capped),
    jsonb_build_object('bet', bet, 'cost', cost, 'buy', buy, 'base', base, 'baseX', bx, 'scatterX', scx, 'fsStart', 15,
      'freeX', fsx, 'totalX', tot, 'capped', capped, 'payout', payout));
end $$;

-- ═══════════════════════════ GRA: Piekielna Kuźnia (automat 6×5, skupiska, RTP ≈ 96%) ═══════════════════════════
-- Wygrywa skupisko 5+ takich samych symboli stykających się bokami. Wygrane symbole znikają, reszta opada, nowe spadają
-- z góry (kaskada). Pole, na którym coś wybuchło, się ROZGRZEWA; każdy kolejny wybuch na rozgrzanym polu daje mnożnik
-- ×2, potem ×4, ×8 … aż do ×128. Wygrana skupiska × suma mnożników na jego polach.
-- ZŁOTE MONETY (0,2–50× stawki) wypłaca MŁOT – na koniec spinu każdy młot zbiera wszystkie monety (× mnożnik pola pod monetą).
-- PIECZĘCIE: 3 = Żar (10 darmowych spinów, rozgrzane pola zostają do końca bonusu), 4 = Płomień (wszystkie pola od razu
-- rozgrzane), 5+ = Inferno (wszystkie pola od razu ×2). W bonusie 3+ pieczęcie = +5 spinów. Maks. wygrana 10 000×.

/** Tabela wypłat (× stawka) za skupiska 5, 6, 7, 8–9, 10–12 i 13+ symboli. */
create or replace function kasyno.kz_pay() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"h1":[4,6,10,20,60,200],"h2":[2.5,4,6,12,32,100],"h3":[1.6,3,4,8,20,60],
           "l1":[0.8,1.2,2,4,10,32],"l2":[0.6,1,1.6,3.2,8,25],"l3":[0.5,0.8,1.2,2.5,6,16],"l4":[0.4,0.7,1,2,5,12]}'::jsonb
$$;

/** Ceny kupna bonusu (× stawka): Żar (3 pieczęcie) i Inferno (5 pieczęci). */
create or replace function kasyno.kz_buy_price(p_tier int) returns int
language sql immutable set search_path = '' as $$
  select case p_tier when 1 then 64 when 3 then 330 end
$$;

/** Symbol na jedno pole. 'C' + wartość w dziesiątych stawki = moneta (np. C5 = 0,5×), 'H' = młot, 'S' = pieczęć. */
create or replace function kasyno.kz_cell(fs boolean) returns text
language plpgsql volatile set search_path = '' as $$
declare
  syms text[] := array['h1','h2','h3','l1','l2','l3','l4','S','C','H'];
  w int[] := case when fs then array[20,25,30,230,250,270,290,9,50,18] else array[40,50,60,180,200,220,240,11,15,4] end;
  cv int[] := array[2,5,10,20,50,100,250,500];
  cw int[] := array[400,300,150,80,40,20,8,2];
  r int; i int; j int; t int := 0;
begin
  for i in 1..10 loop t := t + w[i]; end loop;
  r := kasyno.rand_int(t);
  for i in 1..10 loop
    if r < w[i] then
      if syms[i] <> 'C' then return syms[i]; end if;
      r := kasyno.rand_int(1000);
      for j in 1..8 loop
        if r < cw[j] then return 'C' || cv[j]; end if;
        r := r - cw[j];
      end loop;
    end if;
    r := r - w[i];
  end loop;
  return 'l4';
end $$;

/** Skupiska 5+ (pola stykające się bokami). Siatka kolumnami: indeks = kolumna*5 + wiersz (0 = góra). */
create or replace function kasyno.kz_clusters(g text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  pay jsonb := kasyno.kz_pay(); seen boolean[] := array_fill(false, array[30]); out jsonb := '[]';
  i int; c int; k int; s text; st int[]; cells int[]; nb int[];
begin
  for i in 0..29 loop
    continue when seen[i + 1] or not (pay ? g[i + 1]);
    s := g[i + 1]; st := array[i]; cells := '{}'; seen[i + 1] := true;
    while cardinality(st) > 0 loop
      c := st[cardinality(st)]; st := st[1:cardinality(st) - 1];
      cells := cells || c;
      nb := '{}';
      if c % 5 > 0 then nb := nb || (c - 1); end if;
      if c % 5 < 4 then nb := nb || (c + 1); end if;
      if c >= 5 then nb := nb || (c - 5); end if;
      if c < 25 then nb := nb || (c + 5); end if;
      foreach k in array nb loop
        if not seen[k + 1] and g[k + 1] = s then seen[k + 1] := true; st := st || k; end if;
      end loop;
    end loop;
    if cardinality(cells) >= 5 then
      out := out || jsonb_build_object('s', s, 'cells', (select jsonb_agg(x order by x) from unnest(cells) x));
    end if;
  end loop;
  return out;
end $$;

/** Jeden spin z kaskadami. p_m: mnożniki pól na starcie (0 zimne, 1 rozgrzane, 2–128).
    Zwraca grid (start), mStart, steps [{wins:[{s,n,cells,mult,x}], removed, grid, m}], x (skupiska), coins (suma monet
    z mnożnikami pól), ham (młoty), coinX (wypłata monet), sc (pieczęcie), m (mnożniki na koniec). */
create or replace function kasyno.kz_spin(fs boolean, p_m int[]) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  pay jsonb := kasyno.kz_pay(); m int[] := p_m; g text[]; start text[]; ng text[]; col text[];
  steps jsonb := '[]'; wins jsonb; cl jsonb; c jsonb; rem boolean[]; remi int[];
  n int; mult int; sx numeric; x numeric := 0; i int; r int; k int; sc int := 0; ham int := 0; coins numeric := 0;
begin
  g := array(select kasyno.kz_cell(fs) from generate_series(1, 30));
  start := g;
  loop
    cl := kasyno.kz_clusters(g);
    exit when jsonb_array_length(cl) = 0;
    wins := '[]'; rem := array_fill(false, array[30]);
    for c in select * from jsonb_array_elements(cl) loop
      n := jsonb_array_length(c->'cells');
      select coalesce(sum(m[v::int + 1]) filter (where m[v::int + 1] >= 2), 0) into mult from jsonb_array_elements_text(c->'cells') v;
      sx := (pay->(c->>'s')->>(case when n >= 13 then 5 when n >= 10 then 4 when n >= 8 then 3 else n - 5 end))::numeric * greatest(mult, 1);
      x := x + sx;
      wins := wins || jsonb_build_object('s', c->>'s', 'n', n, 'cells', c->'cells', 'mult', mult, 'x', sx);
      for k in select v::int from jsonb_array_elements_text(c->'cells') v loop rem[k + 1] := true; end loop;
    end loop;
    remi := '{}';
    for i in 1..30 loop
      if rem[i] then
        remi := remi || (i - 1);
        m[i] := case when m[i] = 0 then 1 when m[i] = 1 then 2 else least(m[i] * 2, 128) end;
      end if;
    end loop;
    ng := '{}';
    for k in 0..5 loop
      col := '{}';
      for r in 0..4 loop
        if not rem[k * 5 + r + 1] then col := col || g[k * 5 + r + 1]; end if;
      end loop;
      while cardinality(col) < 5 loop col := kasyno.kz_cell(fs) || col; end loop;
      ng := ng || col;
    end loop;
    g := ng;
    steps := steps || jsonb_build_object('wins', wins, 'removed', to_jsonb(remi), 'grid', to_jsonb(g), 'm', to_jsonb(m));
  end loop;
  for i in 1..30 loop
    if g[i] = 'S' then sc := sc + 1;
    elsif g[i] = 'H' then ham := ham + 1;
    elsif left(g[i], 1) = 'C' then coins := coins + substr(g[i], 2)::numeric / 10 * (case when m[i] >= 2 then m[i] else 1 end);
    end if;
  end loop;
  return jsonb_build_object('grid', to_jsonb(start), 'mStart', to_jsonb(p_m), 'steps', steps, 'x', x, 'coins', coins, 'ham', ham,
    'coinX', case when ham > 0 then coins * ham else 0 end, 'sc', sc, 'm', to_jsonb(m));
end $$;

/** Spin (p_buy: null = zwykły, 'zar' = kupiony Żar, 'inferno' = kupione Inferno). */
create or replace function public.dk_forge_spin(p_token text default null, p_amount numeric default null, p_buy text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  buy text := nullif(btrim(coalesce(p_buy, '')), '');
  tier int := 0; cost bigint; base jsonb; sp jsonb; fs jsonb := '[]'; m int[];
  tot numeric := 0; bx numeric := 0; left_ int := 0; spinx numeric; fsx numeric := 0; capped boolean := false; payout bigint; nfs int := 0;
  cap constant numeric := 10000;
begin
  if buy is not null and buy not in ('zar', 'inferno') then perform kasyno.fail('Nieznany bonus'); end if;
  perform kasyno.slot_no_pending(u.id, 'forge');
  perform kasyno.validate_stake(bet, 'forge');
  cost := case buy when 'zar' then bet * kasyno.kz_buy_price(1) when 'inferno' then bet * kasyno.kz_buy_price(3) else bet end;
  perform kasyno.take_bet(u.id, cost, 'forge');
  perform kasyno.fair_user(u.id);
  if buy is null then
    base := kasyno.kz_spin(false, array_fill(0, array[30]));
    bx := (base->>'x')::numeric + (base->>'coinX')::numeric;
    tot := bx;
    tier := case when (base->>'sc')::int >= 5 then 3 when (base->>'sc')::int = 4 then 2 when (base->>'sc')::int = 3 then 1 else 0 end;
  else
    tier := case buy when 'zar' then 1 else 3 end;
  end if;
  if tier > 0 then
    left_ := 10;
    m := array_fill(case tier when 3 then 2 when 2 then 1 else 0 end, array[30]);
  end if;
  while left_ > 0 and tot < cap loop
    left_ := left_ - 1; nfs := nfs + 1;
    sp := kasyno.kz_spin(true, m);
    m := array(select jsonb_array_elements_text(sp->'m')::int);
    spinx := (sp->>'x')::numeric + (sp->>'coinX')::numeric;
    if (sp->>'sc')::int >= 3 then left_ := left_ + 5; end if;
    fsx := fsx + spinx; tot := tot + spinx;
    fs := fs || (sp || jsonb_build_object('spinX', spinx, 'left', left_, 'retrig', (sp->>'sc')::int >= 3, 'cum', least(tot, cap)));
  end loop;
  if tot >= cap then tot := cap; capped := true; end if;
  payout := floor(bet * tot);
  return kasyno.slot_settle(u.id, 'forge', bet, cost, least(bx, cap), fs, payout,
    jsonb_build_object('buy', buy, 'tier', tier, 'x', tot, 'freeSpins', nfs, 'capped', capped),
    jsonb_build_object('bet', bet, 'cost', cost, 'buy', buy is not null, 'side', tier::text, 'tier', tier, 'base', base, 'baseX', bx, 'fsStart', 10,
      'freeX', fsx, 'totalX', tot, 'capped', capped, 'payout', payout));
end $$;

-- ═══════════════════════════ GRA: Drezdenko kontra Chybice (automat 5×5, 15 linii, RTP ≈ 96%) ═══════════════════════════
-- Bitka żuli. Na bębnach 2–4 może wypaść BĘBEN ŻULA (Mietek z Drezdenka albo Rysiek z Chybic) – cały bęben jest dziki
-- i ma mnożnik. Mnożniki bębnów na jednej linii się MNOŻĄ. Gdy w spinie są bębny obu żuli, jest WALKA: zwycięzca zabiera
-- wszystkie mnożniki (iloczyn trafia na jego pierwszy bęben), bębny przegranego zostają dzikie z ×1.
-- Zawodnik wybranej strony wygrywa w 60% walk.
-- Strony: DREZDENKO – częstsze bębny, mnożniki ×2–×3 (w bonusie ×2–×5); CHYBICE – rzadsze, ×2–×5 (w bonusie ×2–×10),
-- w bonusie bębny zostają do końca.
-- 3+ znaki BITKA = 10 darmowych spinów (+5 za kolejne 3+). Kupno bonusu: 30× stawki. Maks. wygrana 10 000×.
-- Zmienność obniżona (2026-12): częstsze wygrane z linii, bonus co ~180 spinów za ~30×; zwrot ≈ 96% na obu stronach.

/** Wypłaty (× stawka całkowita) za 3, 4 i 5 symboli na linii. */
create or replace function kasyno.nv_pay() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"h1":[4.5,10,20],"h2":[3,7.5,15],"h3":[2.4,5,10],"h4":[1.7,3.8,7.5],
           "l1":[1,2,4],"l2":[0.75,1.7,3.5],"l3":[0.6,1.4,3],"l4":[0.45,1.1,2.5]}'::jsonb
$$;

/** 15 linii: wiersz (0–4) na każdym z 5 bębnów. */
create or replace function kasyno.nv_lines() returns int[]
language sql immutable set search_path = '' as $$
  select array[[2,2,2,2,2],[1,1,1,1,1],[3,3,3,3,3],[0,0,0,0,0],[4,4,4,4,4],[0,1,2,3,4],[4,3,2,1,0],[1,2,3,2,1],
               [3,2,1,2,3],[2,1,0,1,2],[2,3,4,3,2],[1,2,1,2,1],[3,2,3,2,3],[0,0,2,4,4],[4,4,2,0,0]]
$$;

drop function if exists kasyno.nv_cell(int, boolean, text);
/** Zwykły symbol na pole (wagi ×100). */
create or replace function kasyno.nv_cell() returns text
language plpgsql volatile set search_path = '' as $$
declare
  syms text[] := array['h1','h2','h3','h4','l1','l2','l3','l4','S'];
  w int[] := array[250,350,500,650,950,1250,1550,1850,110];
  r int := kasyno.rand_int(7460); i int;
begin
  for i in 1..9 loop
    if r < w[i] then return syms[i]; end if;
    r := r - w[i];
  end loop;
  return 'l4';
end $$;

/** Czy na bębnie wypada żul: null albo 'D'/'C' + mnożnik (np. 'D3'). Szanse ×10000 zależą od strony gracza. */
create or replace function kasyno.nv_hero(fs boolean, side text) returns text
language plpgsql volatile set search_path = '' as $$
declare p int; mv int[]; mw int[]; t int := 0; r int; i int;
begin
  p := case when side = 'drezdenko' then (case when fs then 672 else 243 end) else (case when fs then 99 else 197 end) end;
  if kasyno.rand_int(10000) >= p then return null; end if;
  if side = 'drezdenko' then
    if fs then mv := array[2,3,4,5]; mw := array[40,30,20,10];
    else mv := array[2,3]; mw := array[70,30]; end if;
  else
    if fs then mv := array[2,3,4,5,10]; mw := array[38,28,17,11,6];
    else mv := array[2,3,5]; mw := array[55,30,15]; end if;
  end if;
  for i in 1..cardinality(mw) loop t := t + mw[i]; end loop;
  r := kasyno.rand_int(t);
  for i in 1..cardinality(mw) loop
    if r < mw[i] then return (case when kasyno.rand_int(2) = 0 then 'D' else 'C' end) || mv[i]; end if;
    r := r - mw[i];
  end loop;
  return 'D2';
end $$;

drop function if exists kasyno.nv_spin(boolean, text, text[]);
/** Jeden spin. Siatka 25 pól: indeks = bęben*5 + wiersz; pola bębna żula = 'W'.
    sticky – bębny żuli z poprzednich spinów (Chybice w bonusie), tablica 5 elementów. */
create or replace function kasyno.nv_spin(fs boolean, side text, sticky text[] default null) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  pay jsonb := kasyno.nv_pay(); lines int[] := kasyno.nv_lines();
  heroes text[] := array[null, null, null, null, null]::text[]; fin int[] := array[1,1,1,1,1];
  g text[] := '{}'; reel int; row_ int; li int; s0 text; s text; n int; m int; x numeric := 0; lx numeric;
  wins jsonb := '[]'; cells int[]; sc int := 0; hj jsonb := '[]'; battle jsonb := null;
  hasD boolean := false; hasC boolean := false; mine text; winner text; total int := 1; wreel int;
begin
  for reel in 0..4 loop
    if reel between 1 and 3 then
      if sticky is not null and sticky[reel + 1] is not null then heroes[reel + 1] := sticky[reel + 1];
      else heroes[reel + 1] := kasyno.nv_hero(fs, side); end if;
    end if;
    for row_ in 0..4 loop
      g := g || case when heroes[reel + 1] is not null then 'W' else kasyno.nv_cell() end;
    end loop;
    if heroes[reel + 1] is not null then
      fin[reel + 1] := substr(heroes[reel + 1], 2)::int;
      total := total * fin[reel + 1];
      if left(heroes[reel + 1], 1) = 'D' then hasD := true; else hasC := true; end if;
      hj := hj || jsonb_build_object('reel', reel, 'who', left(heroes[reel + 1], 1), 'mult', fin[reel + 1]);
    end if;
  end loop;
  -- walka mnożników
  if hasD and hasC then
    mine := case when side = 'drezdenko' then 'D' else 'C' end;
    winner := case when kasyno.rand_int(100) < 60 then mine else (case when mine = 'D' then 'C' else 'D' end) end;
    for reel in 1..3 loop
      if heroes[reel + 1] is not null then
        if wreel is null and left(heroes[reel + 1], 1) = winner then wreel := reel; end if;
        fin[reel + 1] := 1;
      end if;
    end loop;
    fin[wreel + 1] := total;
    battle := jsonb_build_object('winner', winner, 'total', total, 'reel', wreel);
  end if;
  for li in 1..15 loop
    s0 := g[lines[li][1] + 1];
    continue when not (pay ? s0);
    n := 1; m := 1; cells := array[lines[li][1]];
    for reel in 1..4 loop
      s := g[reel * 5 + lines[li][reel + 1] + 1];
      if s = s0 then n := n + 1;
      elsif s = 'W' then n := n + 1; m := m * fin[reel + 1];
      else exit; end if;
      cells := cells || (reel * 5 + lines[li][reel + 1]);
    end loop;
    if n >= 3 then
      lx := (pay->s0->>(n - 3))::numeric * m;
      x := x + lx;
      wins := wins || jsonb_build_object('line', li, 's', s0, 'n', n, 'mult', case when m > 1 then m else 0 end, 'x', lx, 'cells', to_jsonb(cells));
    end if;
  end loop;
  for li in 1..25 loop if g[li] = 'S' then sc := sc + 1; end if; end loop;
  return jsonb_build_object('grid', to_jsonb(g), 'heroes', hj, 'battle', battle, 'final', to_jsonb(fin),
    'stickyOut', to_jsonb(heroes), 'wins', wins, 'x', x, 'sc', sc);
end $$;

create or replace function public.dk_nvp_spin(p_token text default null, p_amount numeric default null,
  p_side text default 'drezdenko', p_buy boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  buy boolean := coalesce(p_buy, false);
  side text := p_side;
  cost bigint; base jsonb; sp jsonb; fs jsonb := '[]'; tot numeric := 0; bx numeric := 0; scx numeric := 0; fsx numeric := 0;
  left_ int := 0; nfs int := 0; sticky text[]; i int; capped boolean := false; payout bigint; nsc int; nbattles int := 0;
  cap constant numeric := 10000;
begin
  if side is null or side not in ('drezdenko', 'chybice') then perform kasyno.fail('Wybierz stronę: Drezdenko albo Chybice'); end if;
  perform kasyno.slot_no_pending(u.id, 'nvp');
  perform kasyno.validate_stake(bet, 'nvp');
  cost := case when buy then bet * 30 else bet end;
  perform kasyno.take_bet(u.id, cost, 'nvp');
  perform kasyno.fair_user(u.id);
  if not buy then
    base := kasyno.nv_spin(false, side);
    bx := (base->>'x')::numeric;
    nsc := (base->>'sc')::int;
    scx := case when nsc >= 5 then 20 when nsc = 4 then 5 when nsc = 3 then 2 else 0 end;
    tot := bx + scx;
    if base->'battle' <> 'null'::jsonb then nbattles := 1; end if;
    if nsc >= 3 then left_ := 10; end if;
  else
    left_ := 10;
  end if;
  if left_ > 0 and side = 'chybice' then sticky := array[null, null, null, null, null]::text[]; end if;
  while left_ > 0 and tot < cap loop
    left_ := left_ - 1; nfs := nfs + 1;
    sp := kasyno.nv_spin(true, side, sticky);
    if sticky is not null then
      for i in 1..5 loop
        if sp->'stickyOut'->>(i - 1) is not null then sticky[i] := sp->'stickyOut'->>(i - 1); end if;
      end loop;
    end if;
    if sp->'battle' <> 'null'::jsonb then nbattles := nbattles + 1; end if;
    if (sp->>'sc')::int >= 3 then left_ := left_ + 5; end if;
    fsx := fsx + (sp->>'x')::numeric; tot := tot + (sp->>'x')::numeric;
    fs := fs || (sp || jsonb_build_object('left', left_, 'retrig', (sp->>'sc')::int >= 3, 'sumX', fsx, 'cum', least(tot, cap)));
  end loop;
  if tot >= cap then tot := cap; capped := true; end if;
  payout := floor(bet * tot);
  return kasyno.slot_settle(u.id, 'nvp', bet, cost, least(bx + scx, cap), fs, payout,
    jsonb_build_object('side', side, 'buy', buy, 'price', case when buy then 30 else 1 end, 'x', tot, 'freeSpins', nfs,
      'battles', nbattles, 'capped', capped),
    jsonb_build_object('side', side, 'bet', bet, 'cost', cost, 'buy', buy, 'base', base, 'baseX', bx, 'scatterX', scx, 'fsStart', 10,
      'freeX', fsx, 'totalX', tot, 'capped', capped, 'payout', payout));
end $$;

-- ═══════════════════════════ GRA: automat (RTP ≈ 96,6%) ═══════════════════════════
create or replace function kasyno.slot_symbol() returns text
language plpgsql volatile set search_path = '' as $$
declare
  names text[] := array['cherry','lemon','grape','bell','star','diamond','seven'];
  weights int[] := array[8, 7, 6, 4, 3, 2, 1];
  r int := kasyno.rand_int(31); i int;
begin
  for i in 1..7 loop
    if r < weights[i] then return names[i]; end if;
    r := r - weights[i];
  end loop;
  return 'cherry';
end $$;

create or replace function public.dk_slots_spin(p_token text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  grid jsonb := '[]'; line text[] := '{}'; reel jsonb; i int; mid text;
  mult numeric := 0; payout bigint;
begin
  perform kasyno.validate_stake(bet, 'slots');
  perform kasyno.take_bet(u.id, bet, 'slots');
  perform kasyno.fair_user(u.id);
  for i in 1..3 loop
    mid := kasyno.slot_symbol();
    reel := jsonb_build_array(kasyno.slot_symbol(), mid, kasyno.slot_symbol());
    grid := grid || jsonb_build_array(reel);
    line := line || mid;
  end loop;
  if line[1] = line[2] and line[2] = line[3] then
    mult := case line[1] when 'cherry' then 10 when 'lemon' then 15 when 'grape' then 20 when 'bell' then 50
                         when 'star' then 100 when 'diamond' then 250 when 'seven' then 1000 end;
  elsif (select count(*) from unnest(line) s where s = 'cherry') = 2 then
    mult := 1.2;
  end if;
  payout := floor(bet * mult);
  perform kasyno.pay_win(u.id, payout, 'slots');
  perform kasyno.record_bet(u.id, 'slots', bet, payout, jsonb_build_object('line', to_jsonb(line), 'multiplier', mult));
  return jsonb_build_object('grid', grid, 'line', to_jsonb(line), 'multiplier', mult, 'payout', payout,
    'won', payout > 0, 'bet', bet, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ GRA: blackjack ═══════════════════════════
-- 6 talii, krupier stoi na 17, BJ płaci 3:2, double na 2 kartach, jeden split.
create or replace function kasyno.bj_card_value(c text) returns int
language sql immutable set search_path = '' as $$
  select case left(c, length(c) - 1) when 'A' then 11 when 'J' then 10 when 'Q' then 10 when 'K' then 10
              else left(c, length(c) - 1)::int end
$$;

create or replace function kasyno.bj_total(cards text[], out total int, out soft boolean)
language plpgsql immutable set search_path = '' as $$
declare c text; aces int := 0;
begin
  total := 0;
  foreach c in array coalesce(cards, '{}'::text[]) loop
    total := total + kasyno.bj_card_value(c);
    if left(c, 1) = 'A' then aces := aces + 1; end if;
  end loop;
  while total > 21 and aces > 0 loop total := total - 10; aces := aces - 1; end loop;
  soft := aces > 0;
end $$;

create or replace function kasyno.bj_is_bj(cards text[]) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(cards) = 2 and (kasyno.bj_total(cards)).total = 21
$$;

/** But 6 talii: karty w stałej kolejności (talia, kolor S H D C, figura A 2 … K), potem tasowanie shuffle_int.
    Karty dobiera się od końca tablicy. */
create or replace function kasyno.bj_shoe() returns text[]
language plpgsql volatile set search_path = '' as $$
declare base text[]; perm int[] := kasyno.shuffle_int(312);
begin
  base := array(select r || su from generate_series(1, 6) d,
                  unnest(array['S','H','D','C']) with ordinality su_(su, so),
                  unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) with ordinality r_(r, ro)
                order by d, so, ro);
  return array(select base[perm[i] + 1] from generate_series(1, 312) i);
end $$;

create or replace function kasyno.bj_actions(g kasyno.bj_games) returns text[]
language plpgsql immutable set search_path = '' as $$
declare hand text[]; acts text[] := array['hit', 'stand'];
begin
  if g.phase <> 'player' then return '{}'; end if;
  hand := case when g.active = 1 then g.h1 else g.h2 end;
  if cardinality(hand) = 2 then acts := acts || 'double'::text; end if;
  if g.h2 is null and cardinality(hand) = 2 and kasyno.bj_card_value(hand[1]) = kasyno.bj_card_value(hand[2]) then
    acts := acts || 'split'::text;
  end if;
  return acts;
end $$;

create or replace function kasyno.bj_finish(p_g kasyno.bj_games, dealer_plays boolean) returns kasyno.bj_games
language plpgsql volatile set search_path = '' as $$
declare g kasyno.bj_games := p_g; dt int; dbj boolean; i int; hand text[]; bet bigint; pt int; pbj boolean; res text; win bigint;
begin
  if dealer_plays then
    while (kasyno.bj_total(g.dealer)).total < 17 loop
      g.dealer := g.dealer || g.shoe[cardinality(g.shoe)];
      g.shoe := trim_array(g.shoe, 1);
    end loop;
  end if;
  dt := (kasyno.bj_total(g.dealer)).total;
  dbj := kasyno.bj_is_bj(g.dealer);
  for i in 1..(case when g.h2 is null then 1 else 2 end) loop
    hand := case when i = 1 then g.h1 else g.h2 end;
    bet := case when i = 1 then g.bet1 else g.bet2 end;
    pt := (kasyno.bj_total(hand)).total;
    pbj := g.h2 is null and kasyno.bj_is_bj(hand);
    win := 0;
    if pbj and dbj then res := 'push'; win := bet;
    elsif pbj then res := 'blackjack'; win := floor(bet * 2.5);
    elsif dbj then res := 'lose';
    elsif pt > 21 then res := 'bust';
    elsif dt > 21 or pt > dt then res := 'win'; win := bet * 2;
    elsif pt = dt then res := 'push'; win := bet;
    else res := 'lose';
    end if;
    if i = 1 then g.result1 := res; g.payout1 := win; g.done1 := true;
    else g.result2 := res; g.payout2 := win; g.done2 := true; end if;
  end loop;
  g.phase := 'done';
  return g;
end $$;

create or replace function kasyno.bj_settle(g kasyno.bj_games) returns void
language plpgsql set search_path = '' as $$
declare payout bigint := coalesce(g.payout1, 0) + coalesce(g.payout2, 0);
        total bigint := g.bet1 + coalesce(g.bet2, 0);
begin
  perform kasyno.pay_win(g.user_id, payout, 'blackjack');
  perform kasyno.record_bet(g.user_id, 'blackjack', total, payout, jsonb_build_object(
    'fair', g.fair, 'dealer', to_jsonb(g.dealer),
    'hands', jsonb_build_array(jsonb_build_object('cards', to_jsonb(g.h1), 'bet', g.bet1, 'result', g.result1))
             || case when g.h2 is not null then jsonb_build_array(jsonb_build_object('cards', to_jsonb(g.h2), 'bet', g.bet2, 'result', g.result2)) else '[]'::jsonb end));
end $$;

create or replace function kasyno.bj_save(g kasyno.bj_games) returns void
language plpgsql set search_path = '' as $$
begin
  g.updated_at := now();
  delete from kasyno.bj_games where user_id = g.user_id;
  insert into kasyno.bj_games values (g.*);
end $$;

create or replace function kasyno.bj_hand_json(cards text[], bet bigint, doubled boolean, result text, payout bigint) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('cards', to_jsonb(cards), 'total', (kasyno.bj_total(cards)).total,
    'soft', (kasyno.bj_total(cards)).soft, 'bet', bet, 'doubled', doubled, 'result', result, 'payout', coalesce(payout, 0))
$$;

create or replace function kasyno.bj_view(g kasyno.bj_games) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare hidden boolean;
begin
  if g.user_id is null then return null; end if;
  hidden := g.phase = 'player';
  return jsonb_build_object(
    'phase', g.phase,
    'active', g.active - 1,
    'dealer', jsonb_build_object(
      'cards', case when hidden then jsonb_build_array(g.dealer[1], '??') else to_jsonb(g.dealer) end,
      'total', case when hidden then (kasyno.bj_total(g.dealer[1:1])).total else (kasyno.bj_total(g.dealer)).total end),
    'hands', jsonb_build_array(kasyno.bj_hand_json(g.h1, g.bet1, g.doubled1, g.result1, g.payout1))
             || case when g.h2 is not null then jsonb_build_array(kasyno.bj_hand_json(g.h2, g.bet2, g.doubled2, g.result2, g.payout2)) else '[]'::jsonb end,
    'actions', to_jsonb(kasyno.bj_actions(g)),
    'payout', coalesce(g.payout1, 0) + coalesce(g.payout2, 0),
    'totalBet', g.bet1 + coalesce(g.bet2, 0));
end $$;

create or replace function public.dk_bj_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.bj_games;
begin
  select * into g from kasyno.bj_games where user_id = u.id;
  return jsonb_build_object('game', case when found then kasyno.bj_view(g) end);
end $$;

create or replace function public.dk_bj_deal(p_token text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); bet bigint := kasyno.cents(p_amount); g kasyno.bj_games; i int;
begin
  perform kasyno.validate_stake(bet, 'blackjack');
  select * into g from kasyno.bj_games where user_id = u.id for update;
  if found and g.phase = 'player' then perform kasyno.fail('Najpierw dokończ obecne rozdanie'); end if;
  perform kasyno.take_bet(u.id, bet, 'blackjack');

  g := null;
  g.fair := kasyno.fair_user(u.id);
  perform set_config('kasyno.finfo', '', true);
  g.user_id := u.id; g.shoe := kasyno.bj_shoe(); g.dealer := '{}'; g.h1 := '{}'; g.h2 := null;
  perform kasyno.fair_stop();
  g.bet1 := bet; g.bet2 := null; g.doubled1 := false; g.doubled2 := false; g.done1 := false; g.done2 := false;
  g.active := 1; g.phase := 'player';
  for i in 1..2 loop
    g.h1 := g.h1 || g.shoe[cardinality(g.shoe)]; g.shoe := trim_array(g.shoe, 1);
    g.dealer := g.dealer || g.shoe[cardinality(g.shoe)]; g.shoe := trim_array(g.shoe, 1);
  end loop;
  if kasyno.bj_is_bj(g.h1) or kasyno.bj_is_bj(g.dealer) then
    g := kasyno.bj_finish(g, false);
    perform kasyno.bj_settle(g);
  end if;
  perform kasyno.bj_save(g);
  return jsonb_build_object('game', kasyno.bj_view(g), 'user', kasyno.user_json(u.id));
end $$;

create or replace function public.dk_bj_action(p_token text default null, p_action text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.bj_games; card text; alive boolean;
begin
  select * into g from kasyno.bj_games where user_id = u.id for update;
  if not found or g.phase <> 'player' then perform kasyno.fail('Nie masz aktywnego rozdania'); end if;
  if p_action is null or not (p_action = any(kasyno.bj_actions(g))) then perform kasyno.fail('Ta akcja nie jest teraz dostępna'); end if;

  if p_action = 'split' then
    perform kasyno.take_bet(u.id, g.bet1, 'blackjack');
    g.h2 := g.h1[2:2]; g.h1 := g.h1[1:1]; g.bet2 := g.bet1;
    g.h1 := g.h1 || g.shoe[cardinality(g.shoe)]; g.shoe := trim_array(g.shoe, 1);
    g.h2 := g.h2 || g.shoe[cardinality(g.shoe)]; g.shoe := trim_array(g.shoe, 1);
    if (kasyno.bj_total(g.h1)).total = 21 then g.done1 := true; end if;
    if (kasyno.bj_total(g.h2)).total = 21 then g.done2 := true; end if;
  else
    if p_action = 'double' then
      perform kasyno.take_bet(u.id, case when g.active = 1 then g.bet1 else g.bet2 end, 'blackjack');
    end if;
    if p_action in ('hit', 'double') then
      card := g.shoe[cardinality(g.shoe)]; g.shoe := trim_array(g.shoe, 1);
    end if;
    if g.active = 1 then
      if card is not null then g.h1 := g.h1 || card; end if;
      if p_action = 'double' then g.bet1 := g.bet1 * 2; g.doubled1 := true; end if;
      if p_action in ('stand', 'double') or (kasyno.bj_total(g.h1)).total >= 21 then g.done1 := true; end if;
    else
      if card is not null then g.h2 := g.h2 || card; end if;
      if p_action = 'double' then g.bet2 := g.bet2 * 2; g.doubled2 := true; end if;
      if p_action in ('stand', 'double') or (kasyno.bj_total(g.h2)).total >= 21 then g.done2 := true; end if;
    end if;
  end if;

  if g.active = 1 and g.done1 and g.h2 is not null and not g.done2 then g.active := 2; end if;
  if g.done1 and (g.h2 is null or g.done2) then
    alive := (kasyno.bj_total(g.h1)).total <= 21 or (g.h2 is not null and (kasyno.bj_total(g.h2)).total <= 21);
    g := kasyno.bj_finish(g, alive);
    perform kasyno.bj_settle(g);
  end if;
  perform kasyno.bj_save(g);
  return jsonb_build_object('game', kasyno.bj_view(g), 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ GRA: crash ═══════════════════════════
-- Mnożnik rośnie wykładniczo od 1,00×: m(t) = e^(0,00006·ms).
-- Punkt wybuchu losowany z przewagą kasyna 1%: P(wybuch ≥ x) = 0,99 / x. Maks. 1000×.
create or replace function kasyno.crash_mult(p_ms numeric) returns numeric
language sql immutable set search_path = '' as $$
  select floor(100 * exp(0.00006 * greatest(p_ms, 0))) / 100
$$;

-- ═══════════════════════════ GRA: miny ═══════════════════════════
-- Plansza 5×5 (pola 0–24), gracz wybiera liczbę min 1–24. Miny losowane przy starcie gry.
-- Mnożnik po k bezpiecznych polach: 0,99 × C(25,k) / C(25−m,k)  (przewaga kasyna 1%).
create or replace function kasyno.mines_mult(p_mines int, p_k int) returns numeric
language plpgsql immutable set search_path = '' as $$
declare r numeric := 0.99; i int;
begin
  if p_k <= 0 then return 1; end if;
  for i in 0..p_k - 1 loop
    r := r * (25 - i)::numeric / (25 - p_mines - i);
  end loop;
  return round(floor(r * 100) / 100, 2);
end $$;

create or replace function kasyno.mines_view(g kasyno.mines_games, p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare k int;
begin
  if g.user_id is null then return jsonb_build_object('game', null, 'user', kasyno.user_json(p_uid)); end if;
  k := cardinality(g.revealed) - (case when g.status = 'lost' then 1 else 0 end);
  return jsonb_build_object(
    'game', jsonb_build_object(
      'status', g.status,
      'bet', g.bet,
      'mines', g.mines,
      'revealed', to_jsonb(g.revealed),
      'safe', k,
      'multiplier', kasyno.mines_mult(g.mines, k),
      'nextMultiplier', case when k < 25 - g.mines then kasyno.mines_mult(g.mines, k + 1) end,
      'maxMultiplier', kasyno.mines_mult(g.mines, 25 - g.mines),
      'payout', g.payout,
      'mineTiles', case when g.status <> 'running' then to_jsonb(g.mine_tiles) end,
      'hit', g.hit),
    'user', kasyno.user_json(p_uid));
end $$;

create or replace function kasyno.mines_finish(g kasyno.mines_games) returns kasyno.mines_games
language plpgsql set search_path = '' as $$
declare k int := cardinality(g.revealed) - (case when g.status = 'lost' then 1 else 0 end);
begin
  if g.status = 'cashed' then
    g.payout := floor(g.bet * kasyno.mines_mult(g.mines, k));
    perform kasyno.pay_win(g.user_id, g.payout, 'mines');
  else
    g.payout := 0;
  end if;
  g.updated_at := now();
  update kasyno.mines_games set status = g.status, payout = g.payout, revealed = g.revealed, hit = g.hit, updated_at = g.updated_at
  where user_id = g.user_id;
  perform kasyno.record_bet(g.user_id, 'mines', g.bet, g.payout, jsonb_build_object(
    'fair', g.fair, 'mines', g.mines, 'safe', k, 'multiplier', case when g.status = 'cashed' then kasyno.mines_mult(g.mines, k) else 0 end,
    'revealed', to_jsonb(g.revealed), 'mineTiles', to_jsonb(g.mine_tiles), 'hit', g.hit));
  return g;
end $$;

create or replace function public.dk_mines_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.mines_games;
begin
  select * into g from kasyno.mines_games where user_id = u.id;
  return kasyno.mines_view(g, u.id);
end $$;

create or replace function public.dk_mines_start(p_token text default null, p_amount numeric default null, p_mines int default 3)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); bet bigint := kasyno.cents(p_amount); g kasyno.mines_games; fair jsonb;
begin
  perform kasyno.validate_stake(bet, 'mines');
  if p_mines is null or p_mines < 1 or p_mines > 24 then perform kasyno.fail('Liczba min musi być od 1 do 24'); end if;
  select * into g from kasyno.mines_games where user_id = u.id for update;
  if found and g.status = 'running' then perform kasyno.fail('Najpierw zakończ obecną grę'); end if;
  perform kasyno.take_bet(u.id, bet, 'mines');
  delete from kasyno.mines_games where user_id = u.id;
  fair := kasyno.fair_user(u.id);
  perform set_config('kasyno.finfo', '', true);
  -- miny: pierwsze p_mines pól z potasowanych 0..24
  insert into kasyno.mines_games(user_id, bet, mines, mine_tiles, revealed, status, fair)
  values (u.id, bet, p_mines,
          (select array_agg(t order by t) from unnest((kasyno.shuffle_int(25))[1:p_mines]) t),
          '{}', 'running', fair)
  returning * into g;
  perform kasyno.fair_stop();
  return kasyno.mines_view(g, u.id);
end $$;

create or replace function public.dk_mines_reveal(p_token text default null, p_tile int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.mines_games;
begin
  select * into g from kasyno.mines_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej gry – kliknij „Graj”'); end if;
  if p_tile is null or p_tile < 0 or p_tile > 24 then perform kasyno.fail('Nieprawidłowe pole'); end if;
  if p_tile = any(g.revealed) then return kasyno.mines_view(g, u.id); end if;
  g.revealed := g.revealed || p_tile;
  if p_tile = any(g.mine_tiles) then
    g.status := 'lost'; g.hit := p_tile;
    g := kasyno.mines_finish(g);
  elsif cardinality(g.revealed) = 25 - g.mines then
    g.status := 'cashed';                         -- odkryte wszystkie bezpieczne pola
    g := kasyno.mines_finish(g);
  else
    update kasyno.mines_games set revealed = g.revealed, updated_at = now() where user_id = u.id;
  end if;
  return kasyno.mines_view(g, u.id);
end $$;

create or replace function public.dk_mines_cashout(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.mines_games;
begin
  select * into g from kasyno.mines_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej gry'); end if;
  if cardinality(g.revealed) = 0 then perform kasyno.fail('Odkryj przynajmniej jedno pole, zanim wypłacisz'); end if;
  g.status := 'cashed';
  g := kasyno.mines_finish(g);
  return kasyno.mines_view(g, u.id);
end $$;

-- ═══════════════════════════ GRA: Diabelska Wieża ═══════════════════════════
-- 9 pięter; na każdym piętrze gracz wybiera jedno pole. Poziomy trudności:
--   easy: 4 pola / 1 pułapka · medium: 3/1 · hard: 2/1 · expert: 3/2 · master: 4/3
-- Mnożnik po r piętrach: 0,99 × (pola / bezpieczne)^r  (przewaga kasyna 1%).
create or replace function kasyno.tower_cfg(p_diff text, out cols int, out traps int)
language plpgsql immutable set search_path = '' as $$
begin
  case p_diff
    when 'easy' then cols := 4; traps := 1;
    when 'medium' then cols := 3; traps := 1;
    when 'hard' then cols := 2; traps := 1;
    when 'expert' then cols := 3; traps := 2;
    when 'master' then cols := 4; traps := 3;
    else cols := null; traps := null;
  end case;
end $$;

create or replace function kasyno.tower_mult(p_cols int, p_traps int, p_rows int) returns numeric
language plpgsql immutable set search_path = '' as $$
declare r numeric := 0.99; i int;
begin
  if p_rows <= 0 then return 1; end if;
  for i in 1..p_rows loop r := r * p_cols::numeric / (p_cols - p_traps); end loop;
  return round(floor(r * 100) / 100, 2);
end $$;

create or replace function kasyno.tower_view(g kasyno.tower_games, p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare k int; mults jsonb := '[]'; i int;
begin
  if g.user_id is null then return jsonb_build_object('game', null, 'user', kasyno.user_json(p_uid)); end if;
  k := cardinality(g.picks) - (case when g.status = 'lost' then 1 else 0 end);
  for i in 1..9 loop mults := mults || to_jsonb(kasyno.tower_mult(g.cols, g.traps, i)); end loop;
  return jsonb_build_object(
    'game', jsonb_build_object(
      'status', g.status,
      'bet', g.bet,
      'difficulty', g.difficulty,
      'cols', g.cols,
      'traps', g.traps,
      'rows', 9,
      'picks', to_jsonb(g.picks),
      'level', k,
      'multiplier', kasyno.tower_mult(g.cols, g.traps, k),
      'multipliers', mults,
      'payout', g.payout,
      'layout', case when g.status <> 'running' then g.layout end),
    'user', kasyno.user_json(p_uid));
end $$;

create or replace function kasyno.tower_finish(g kasyno.tower_games) returns kasyno.tower_games
language plpgsql set search_path = '' as $$
declare k int := cardinality(g.picks) - (case when g.status = 'lost' then 1 else 0 end);
begin
  if g.status = 'cashed' then
    g.payout := floor(g.bet * kasyno.tower_mult(g.cols, g.traps, k));
    perform kasyno.pay_win(g.user_id, g.payout, 'tower');
  else
    g.payout := 0;
  end if;
  update kasyno.tower_games set status = g.status, payout = g.payout, picks = g.picks, updated_at = now()
  where user_id = g.user_id;
  perform kasyno.record_bet(g.user_id, 'tower', g.bet, g.payout, jsonb_build_object(
    'fair', g.fair, 'difficulty', g.difficulty, 'level', k,
    'multiplier', case when g.status = 'cashed' then kasyno.tower_mult(g.cols, g.traps, k) else 0 end,
    'picks', to_jsonb(g.picks), 'layout', g.layout));
  return g;
end $$;

create or replace function public.dk_tower_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.tower_games;
begin
  select * into g from kasyno.tower_games where user_id = u.id;
  return kasyno.tower_view(g, u.id);
end $$;

create or replace function public.dk_tower_start(p_token text default null, p_amount numeric default null, p_difficulty text default 'medium')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); bet bigint := kasyno.cents(p_amount); g kasyno.tower_games;
        c int; t int; lay jsonb := '[]'; i int; fair jsonb;
begin
  perform kasyno.validate_stake(bet, 'tower');
  select cols, traps into c, t from kasyno.tower_cfg(p_difficulty);
  if c is null then perform kasyno.fail('Nieznany poziom trudności'); end if;
  select * into g from kasyno.tower_games where user_id = u.id for update;
  if found and g.status = 'running' then perform kasyno.fail('Najpierw zakończ obecną wspinaczkę'); end if;
  perform kasyno.take_bet(u.id, bet, 'tower');
  fair := kasyno.fair_user(u.id);
  perform set_config('kasyno.finfo', '', true);
  -- pułapki na piętrze: pierwsze t pól z potasowanych 0..cols-1 (piętra od dołu)
  for i in 1..9 loop
    lay := lay || jsonb_build_array((select jsonb_agg(x order by x) from unnest((kasyno.shuffle_int(c))[1:t]) x));
  end loop;
  perform kasyno.fair_stop();
  delete from kasyno.tower_games where user_id = u.id;
  insert into kasyno.tower_games(user_id, bet, difficulty, cols, traps, layout, picks, status, fair)
  values (u.id, bet, p_difficulty, c, t, lay, '{}', 'running', fair)
  returning * into g;
  return kasyno.tower_view(g, u.id);
end $$;

create or replace function public.dk_tower_pick(p_token text default null, p_col int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.tower_games; row_i int;
begin
  select * into g from kasyno.tower_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej gry – kliknij „Graj”'); end if;
  if p_col is null or p_col < 0 or p_col >= g.cols then perform kasyno.fail('Nieprawidłowe pole'); end if;
  row_i := cardinality(g.picks);                    -- piętro liczone od 0
  g.picks := g.picks || p_col;
  if (g.layout -> row_i) @> to_jsonb(p_col) then
    g.status := 'lost';
    g := kasyno.tower_finish(g);
  elsif cardinality(g.picks) = 9 then
    g.status := 'cashed';                           -- szczyt wieży
    g := kasyno.tower_finish(g);
  else
    update kasyno.tower_games set picks = g.picks, updated_at = now() where user_id = u.id;
  end if;
  return kasyno.tower_view(g, u.id);
end $$;

create or replace function public.dk_tower_cashout(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); g kasyno.tower_games;
begin
  select * into g from kasyno.tower_games where user_id = u.id for update;
  if not found or g.status <> 'running' then perform kasyno.fail('Nie masz trwającej gry'); end if;
  if cardinality(g.picks) = 0 then perform kasyno.fail('Wejdź przynajmniej na pierwsze piętro, zanim wypłacisz'); end if;
  g.status := 'cashed';
  g := kasyno.tower_finish(g);
  return kasyno.tower_view(g, u.id);
end $$;

-- ═══════════════════════════ GRY WIELOOSOBOWE ═══════════════════════════
-- Strona nie ma własnego serwera, więc rundy liczymy według zegara bazy, a rozliczamy je
-- „leniwie” – przy każdym zapytaniu dowolnego gracza. Wszystkie zapytania gier wieloosobowych
-- przechodzą przez jedną blokadę (mp_lock), więc rozliczenia nie dublują się i nie zakleszczają.

create or replace function kasyno.mp_lock() returns void
language sql set search_path = '' as $$ select pg_advisory_xact_lock(777001) $$;

create or replace function kasyno.now_ms() returns bigint
language sql stable set search_path = '' as $$ select kasyno.ms(now()) $$;

/** Id gracza z tokenu bez blokowania wiersza (do podglądu stołu). */
create or replace function kasyno.session_uid(p_token text) returns bigint
language sql stable set search_path = '' as $$
  select s.user_id from kasyno.sessions s join kasyno.users u on u.id = s.user_id
  where s.token = p_token and s.expires_at > now() and not u.is_blocked
$$;

/** Zwrot postawionych żetonów (np. wycofanie zakładu przed startem rundy). */
drop function if exists kasyno.refund(bigint, bigint, text);
/** p_tok – ile z tej stawki pochodziło z żetonów specjalnych (wraca do puli gry, nie na saldo). */
create or replace function kasyno.refund(p_uid bigint, c bigint, p_game text, p_tok bigint default 0) returns void
language plpgsql set search_path = '' as $$
declare tok bigint := least(greatest(coalesce(p_tok, 0), 0), coalesce(c, 0));
begin
  if c is null or c <= 0 then return; end if;
  if tok > 0 then
    insert into kasyno.game_tokens(user_id, game, amount) values (p_uid, p_game, tok)
    on conflict (user_id, game) do update set amount = kasyno.game_tokens.amount + excluded.amount, updated_at = now();
  end if;
  update kasyno.users set balance = balance + (c - tok), wagered = greatest(0, wagered - c) where id = p_uid;
  perform kasyno.log_tx(p_uid, 'refund', c - tok, p_game,
    'Wycofany zakład' || case when tok > 0 then ' (żetony specjalne wróciły do puli: ' || trim_scale(round(tok / 100.0, 2)) || ' ŻK)' else '' end, null);
end $$;

-- ─────────────── Ruletka: wspólne funkcje zakładów ───────────────
create or replace function kasyno.rl_win(t text, v int, nums int[], n int) returns boolean
language sql immutable set search_path = '' as $$
  select case t
    when 'red' then n > 0 and n = any(array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36])
    when 'black' then n > 0 and not (n = any(array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]))
    when 'odd' then n > 0 and n % 2 = 1
    when 'even' then n > 0 and n % 2 = 0
    when 'low' then n between 1 and 18
    when 'high' then n between 19 and 36
    when 'dozen' then n > 0 and (n - 1) / 12 + 1 = v
    when 'column' then n > 0 and (n - 1) % 3 + 1 = v
    else n = any(nums) end
$$;

create or replace function kasyno.rl_mult(t text, nums int[]) returns int
language sql immutable set search_path = '' as $$
  select case when nums is not null then 36 / cardinality(nums) when t in ('dozen', 'column') then 3 else 2 end
$$;

/** Sprawdza listę zakładów z przeglądarki. Zwraca {bets: [...], total} (kwoty w setnych ŻK). */
create or replace function kasyno.rl_parse(p_bets jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare b jsonb; t text; v int; nums int[]; a bigint; total bigint := 0; norm jsonb := '[]';
begin
  if p_bets is null or jsonb_typeof(p_bets) <> 'array' or jsonb_array_length(p_bets) = 0 then
    perform kasyno.fail('Postaw przynajmniej jeden zakład');
  end if;
  if jsonb_array_length(p_bets) > 300 then perform kasyno.fail('Za dużo zakładów naraz'); end if;
  for b in select * from jsonb_array_elements(p_bets) loop
    t := b->>'type';
    if t is null or t not in ('straight','split','street','trio','corner','basket','line',
                              'red','black','odd','even','low','high','dozen','column') then
      perform kasyno.fail('Nieznany typ zakładu');
    end if;
    v := null; nums := null;
    if t = 'straight' then
      v := (b->>'value')::int;
      if v is null or v < 0 or v > 36 then perform kasyno.fail('Nieprawidłowy numer'); end if;
      nums := array[v];
    elsif t in ('dozen', 'column') then
      v := (b->>'value')::int;
      if v is null or v not in (1, 2, 3) then perform kasyno.fail('Nieprawidłowy zakład'); end if;
    elsif t in ('split','street','trio','corner','basket','line') then
      if jsonb_typeof(b->'numbers') is distinct from 'array' then perform kasyno.fail('Nieprawidłowy zakład'); end if;
      nums := array(select x::int from jsonb_array_elements_text(b->'numbers') x order by x::int);
      if not kasyno.roulette_inside_ok(t, nums) then perform kasyno.fail('Nieprawidłowe pola zakładu'); end if;
    end if;
    a := kasyno.cents((b->>'amount')::numeric);
    if a <= 0 then perform kasyno.fail('Kwota zakładu musi być dodatnia'); end if;
    norm := norm || jsonb_build_array(jsonb_build_object('type', t, 'value', v, 'numbers', to_jsonb(nums), 'amount', a));
    total := total + a;
  end loop;
  return jsonb_build_object('bets', norm, 'total', total);
end $$;

-- ─────────────── Ruletka na żywo ───────────────
-- Runda co 35 s: 0–22 s zakłady, 22–30 s kręcenie (wynik znany od 22 s), 30–35 s wyniki.
create or replace function kasyno.lr_phase(p_now bigint, out round_id bigint, out phase text, out start_ms bigint)
language plpgsql immutable set search_path = '' as $$
declare off bigint;
begin
  round_id := p_now / 35000;
  start_ms := round_id * 35000;
  off := p_now - start_ms;
  phase := case when off < 22000 then 'betting' when off < 30000 then 'spinning' else 'results' end;
end $$;

/** Wylosowany numer rundy (losowany raz, przy pierwszym zapytaniu po zamknięciu zakładów). */
/** Ziarno rundy ruletki na żywo (tworzone przy pierwszym zapytaniu w rundzie; hash jest jawny od początku zakładów). */
create or replace function kasyno.lr_seed(p_round bigint) returns text
language plpgsql set search_path = '' as $$
declare sd text;
begin
  select seed into sd from kasyno.lr_rounds where round_id = p_round;
  if sd is null then
    sd := kasyno.new_seed();
    insert into kasyno.lr_rounds(round_id, seed) values (p_round, sd)
    on conflict (round_id) do update set seed = coalesce(kasyno.lr_rounds.seed, excluded.seed)
    returning seed into sd;
  end if;
  return sd;
end $$;

/** Numer rundy: z ziarna rundy (ziarno gracza = "live_roulette", nonce = numer rundy). */
create or replace function kasyno.lr_number(p_round bigint) returns int
language plpgsql set search_path = '' as $$
declare n int; sd text;
begin
  select number into n from kasyno.lr_rounds where round_id = p_round;
  if n is null then
    sd := kasyno.lr_seed(p_round);
    perform kasyno.fair_start(sd, 'live_roulette', p_round);
    n := kasyno.rand_int(37);
    perform kasyno.fair_stop();
    update kasyno.lr_rounds set number = n where round_id = p_round;
  end if;
  return n;
end $$;

create or replace function kasyno.lr_settle() returns void
language plpgsql set search_path = '' as $$
declare cur record; r bigint; n int; col text; p record;
begin
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  for r in select distinct b.round_id from kasyno.lr_bets b
           where b.payout is null and (b.round_id < cur.round_id or (b.round_id = cur.round_id and cur.phase = 'results'))
           order by 1 loop
    n := kasyno.lr_number(r);
    col := case when n = 0 then 'green' when kasyno.rl_win('red', null, null, n) then 'red' else 'black' end;
    update kasyno.lr_bets b set payout = case when kasyno.rl_win(b.type, b.value, b.numbers, n)
                                              then b.amount * kasyno.rl_mult(b.type, b.numbers) else 0 end
    where b.round_id = r and b.payout is null;
    for p in select b.user_id, sum(b.amount)::bigint bet, sum(b.payout)::bigint payout,
                    jsonb_agg(jsonb_build_object('type', b.type, 'value', b.value, 'numbers', to_jsonb(b.numbers), 'amount', b.amount)) bets
             from kasyno.lr_bets b where b.round_id = r group by b.user_id order by b.user_id loop
      perform kasyno.pay_win(p.user_id, p.payout, 'live_roulette');
      perform kasyno.record_bet(p.user_id, 'live_roulette', p.bet, p.payout,
        jsonb_build_object('number', n, 'color', col, 'round', r, 'bets', p.bets,
          'fair', (select jsonb_build_object('seed', seed, 'hash', kasyno.sha256hex(seed), 'client', 'live_roulette', 'nonce', r)
                   from kasyno.lr_rounds where round_id = r)));
    end loop;
    update kasyno.lr_rounds set settled = true where round_id = r;
  end loop;
end $$;

create or replace function kasyno.lr_results(p_round bigint, p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select case when lr.round_id is null then null else jsonb_build_object(
    'round', p_round, 'number', lr.number,
    'players', coalesce((select jsonb_agg(x order by x.payout desc, x.bet desc) from (
        select kasyno.nick(p_uid, u.username) username, (b.user_id = p_uid) mine, sum(b.amount)::bigint bet, coalesce(sum(b.payout), 0)::bigint payout
        from kasyno.lr_bets b join kasyno.users u on u.id = b.user_id
        where b.round_id = p_round group by u.username, b.user_id) x), '[]'::jsonb)) end
  from (select 1) one left join kasyno.lr_rounds lr on lr.round_id = p_round
$$;

create or replace function public.dk_lr_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; uid bigint; n int; nowms bigint;
begin
  perform kasyno.mp_lock();
  perform kasyno.lr_settle();
  nowms := kasyno.now_ms();
  select * into cur from kasyno.lr_phase(nowms);
  uid := kasyno.session_uid(p_token);
  if cur.phase <> 'betting' then n := kasyno.lr_number(cur.round_id); end if;
  return jsonb_build_object(
    'now', nowms, 'roundId', cur.round_id, 'phase', cur.phase, 'roundStart', cur.start_ms,
    'fair', jsonb_build_object('round', cur.round_id, 'hash', kasyno.sha256hex(kasyno.lr_seed(cur.round_id)),
      'prev', (select jsonb_build_object('round', round_id, 'seed', seed, 'hash', kasyno.sha256hex(seed), 'number', number)
               from kasyno.lr_rounds where round_id = cur.round_id - 1 and seed is not null and number is not null)),
    'betMs', 22000, 'spinMs', 8000, 'cycleMs', 35000,
    'number', n,
    'bets', coalesce((select jsonb_agg(x) from (
        select kasyno.nick(uid, u.username) username, (b.user_id = uid) mine, b.type, b.value, b.numbers, sum(b.amount)::bigint amount
        from kasyno.lr_bets b join kasyno.users u on u.id = b.user_id
        where b.round_id = cur.round_id group by u.username, b.user_id, b.type, b.value, b.numbers) x), '[]'::jsonb),
    'players', (select count(distinct user_id) from kasyno.lr_bets where round_id = cur.round_id),
    'results', case when cur.phase = 'results' then kasyno.lr_results(cur.round_id, uid) end,
    'lastResults', kasyno.lr_results(cur.round_id - 1, uid),
    'history', coalesce((select jsonb_agg(h.number order by h.round_id desc) from (
        select round_id, number from kasyno.lr_rounds
        where number is not null   -- rundy, w których nikt nie był przy stole, nie mają wylosowanego numeru
          and (round_id < cur.round_id or (round_id = cur.round_id and cur.phase = 'results'))
        order by round_id desc limit 15) h), '[]'::jsonb),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

create or replace function public.dk_lr_bet(p_token text default null, p_bets jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; parsed jsonb; total bigint; existing bigint; lim record; used bigint;
begin
  perform kasyno.mp_lock();
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  if cur.phase <> 'betting' or kasyno.now_ms() - cur.start_ms > 21700 then
    perform kasyno.fail('Zakłady na tę rundę są już zamknięte – poczekaj na następną');
  end if;
  u := kasyno.auth(p_token);
  parsed := kasyno.rl_parse(p_bets);
  total := (parsed->>'total')::bigint;
  existing := coalesce((select sum(amount) from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id), 0);
  select * into lim from kasyno.game_limits('live_roulette');
  if existing + total > round(lim.max_bet * 100) then
    perform kasyno.fail('Maksymalna łączna stawka w rundzie to ' || replace(trim_scale(lim.max_bet)::text, '.', ',') || ' ŻK');
  end if;
  if existing + total < round(lim.min_bet * 100) then
    perform kasyno.fail('Minimalna łączna stawka w rundzie to ' || replace(trim_scale(lim.min_bet)::text, '.', ',') || ' ŻK');
  end if;
  used := kasyno.take_bet(u.id, total, 'live_roulette');
  insert into kasyno.lr_bets(round_id, user_id, type, value, numbers, amount)
  select cur.round_id, u.id, x->>'type', (x->>'value')::int,
         case when jsonb_typeof(x->'numbers') = 'array' then array(select y::int from jsonb_array_elements_text(x->'numbers') y) end,
         (x->>'amount')::bigint
  from jsonb_array_elements(parsed->'bets') x;
  if used > 0 then
    update kasyno.lr_bets set tok = tok + used
    where id = (select max(b.id) from kasyno.lr_bets b where b.round_id = cur.round_id and b.user_id = u.id);
  end if;
  return public.dk_lr_state(p_token);
end $$;

create or replace function public.dk_lr_clear(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; s bigint; tk bigint;
begin
  perform kasyno.mp_lock();
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  if cur.phase <> 'betting' then perform kasyno.fail('Zakłady są już zamknięte – nie można ich wycofać'); end if;
  u := kasyno.auth(p_token);
  select coalesce(sum(amount), 0), coalesce(sum(tok), 0) into s, tk
  from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id;
  delete from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id;
  perform kasyno.refund(u.id, s, 'live_roulette', tk);
  return public.dk_lr_state(p_token);
end $$;

/** Zdjęcie żetonu z jednego pola (prawy przycisk): zmniejsza zakład gracza na tym polu o podaną kwotę i ją zwraca.
    Najpierw oddajemy żetony specjalne (żeby nie dało się zamienić ich na zwykłe przez zdejmowanie żetonów). */
create or replace function public.dk_lr_remove(p_token text default null, p_bet jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; b jsonb; want bigint; have bigint; left_ bigint; rest bigint; tk bigint; tkleft bigint;
        r record; take bigint; lim record;
begin
  perform kasyno.mp_lock();
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  if cur.phase <> 'betting' then perform kasyno.fail('Zakłady są już zamknięte – nie można zdjąć żetonu'); end if;
  u := kasyno.auth(p_token);
  b := kasyno.rl_parse(jsonb_build_array(p_bet))->'bets'->0;
  want := (b->>'amount')::bigint;
  select coalesce(sum(amount), 0) into have from kasyno.lr_bets
  where round_id = cur.round_id and user_id = u.id and type = b->>'type'
    and value is not distinct from (b->>'value')::int
    and numbers is not distinct from (case when jsonb_typeof(b->'numbers') = 'array' then array(select x::int from jsonb_array_elements_text(b->'numbers') x) end);
  if have <= 0 then perform kasyno.fail('Nie masz żetonów na tym polu'); end if;
  want := least(want, have);
  rest := coalesce((select sum(amount) from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id), 0) - want;
  select * into lim from kasyno.game_limits('live_roulette');
  if rest > 0 and rest < round(lim.min_bet * 100) then
    perform kasyno.fail('Minimalna łączna stawka w rundzie to ' || replace(trim_scale(lim.min_bet)::text, '.', ',') || ' ŻK – użyj „Wycofaj moje”, aby zdjąć wszystko');
  end if;
  -- żetony specjalne tej rundy: zbieramy je z wierszy (wrócą pierwsze), resztę odłożymy potem na najnowszy wiersz
  tkleft := coalesce((select sum(tok) from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id), 0);
  update kasyno.lr_bets set tok = 0 where round_id = cur.round_id and user_id = u.id and tok > 0;
  tk := least(want, tkleft);
  -- zdejmujemy od najnowszych żetonów na tym polu
  left_ := want;
  for r in select id, amount from kasyno.lr_bets
           where round_id = cur.round_id and user_id = u.id and type = b->>'type'
             and value is not distinct from (b->>'value')::int
             and numbers is not distinct from (case when jsonb_typeof(b->'numbers') = 'array' then array(select x::int from jsonb_array_elements_text(b->'numbers') x) end)
           order by id desc loop
    exit when left_ <= 0;
    take := least(r.amount, left_);
    if take = r.amount then delete from kasyno.lr_bets where id = r.id;
    else update kasyno.lr_bets set amount = amount - take where id = r.id; end if;
    left_ := left_ - take;
  end loop;
  if tkleft - tk > 0 then
    update kasyno.lr_bets set tok = tkleft - tk
    where id = (select max(id) from kasyno.lr_bets where round_id = cur.round_id and user_id = u.id);
  end if;
  perform kasyno.refund(u.id, want, 'live_roulette', tk);
  return public.dk_lr_state(p_token);
end $$;

-- ─────────────── Crash (wieloosobowy) ───────────────
-- Runda: 7 s zakładów → lot (mnożnik e^(0,00006·ms)) → wybuch → 4 s przerwy → następna runda.
create or replace function kasyno.cr_finish_bet(r kasyno.cr_rounds, p_uid bigint, p_status text, p_cashout numeric) returns void
language plpgsql set search_path = '' as $$
declare b kasyno.cr_bets; pay bigint;
begin
  select * into b from kasyno.cr_bets where round_id = r.id and user_id = p_uid;
  pay := case when p_status = 'cashed' then floor(b.bet * p_cashout) else 0 end;
  update kasyno.cr_bets set status = p_status, cashout = p_cashout, payout = pay where round_id = r.id and user_id = p_uid;
  perform kasyno.pay_win(p_uid, pay, 'crash');
  perform kasyno.record_bet(p_uid, 'crash', b.bet, pay,
    jsonb_build_object('crash', r.crash_point, 'cashout', p_cashout, 'auto', b.auto, 'round', r.id,
      'fair', case when r.seed is not null then jsonb_build_object('seed', r.seed, 'hash', kasyno.sha256hex(r.seed), 'client', 'crash', 'nonce', r.id) end));
end $$;

create or replace function kasyno.cr_tick() returns kasyno.cr_rounds
language plpgsql set search_path = '' as $$
declare r kasyno.cr_rounds; has boolean; t timestamptz := now(); b record; cp numeric; rnd numeric; sd text; nid bigint;
begin
  select * into r from kasyno.cr_rounds order by id desc limit 1;
  has := found;
  if has and t >= r.fly_start then
    -- auto-wypłaty, które już nastąpiły
    for b in select user_id, auto from kasyno.cr_bets
             where round_id = r.id and status = 'active' and auto is not null and auto <= r.crash_point
               and r.fly_start + (ln(auto) / 0.00006) * interval '1 millisecond' <= t
             order by user_id loop
      perform kasyno.cr_finish_bet(r, b.user_id, 'cashed', b.auto);
    end loop;
    if t >= r.crash_at and not r.settled then
      for b in select user_id from kasyno.cr_bets where round_id = r.id and status = 'active' order by user_id loop
        perform kasyno.cr_finish_bet(r, b.user_id, 'lost', null);
      end loop;
      update kasyno.cr_rounds set settled = true where id = r.id;
      r.settled := true;
    end if;
  end if;
  if not has or t >= r.crash_at + interval '4 seconds' then
    -- punkt wybuchu z ziarna rundy (ziarno gracza = "crash", nonce = numer rundy)
    sd := kasyno.new_seed();
    nid := coalesce((select max(id) from kasyno.cr_rounds), 0) + 1;
    perform kasyno.fair_start(sd, 'crash', nid);
    rnd := kasyno.rand_int(1000000) / 1000000.0;
    perform kasyno.fair_stop();
    cp := least(1000, greatest(1, floor(99 / (1 - rnd)) / 100));
    insert into kasyno.cr_rounds(id, crash_point, bet_start, fly_start, crash_at, seed)
    overriding system value
    values (nid, cp, t, t + interval '7 seconds', t + interval '7 seconds' + (ln(cp) / 0.00006) * interval '1 millisecond', sd)
    returning * into r;
    -- zakłady z kolejki przechodzą do nowej rundy (WHERE jest wymagane przez Supabase – safeupdate)
    with moved as (delete from kasyno.cr_queue q where q.user_id is not null returning q.user_id, q.bet, q.auto, q.tok)
    insert into kasyno.cr_bets(round_id, user_id, bet, auto, tok)
    select r.id, m.user_id, m.bet, m.auto, m.tok from moved m;
  end if;
  return r;
end $$;

create or replace function kasyno.cr_players(p_round bigint, p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.payout desc, x.bet desc), '[]'::jsonb) from (
    select kasyno.nick(p_uid, u.username) username, (b.user_id = p_uid) mine, b.bet, b.status, b.cashout, b.payout,
           case when b.user_id = p_uid then b.auto end auto
    from kasyno.cr_bets b join kasyno.users u on u.id = b.user_id where b.round_id = p_round) x
$$;

create or replace function public.dk_cr_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r kasyno.cr_rounds; uid bigint; ph text; prev bigint; nowms bigint := kasyno.now_ms();
begin
  perform kasyno.mp_lock();
  r := kasyno.cr_tick();
  uid := kasyno.session_uid(p_token);
  ph := case when now() < r.fly_start then 'betting' when now() < r.crash_at then 'flying' else 'crashed' end;
  select max(id) into prev from kasyno.cr_rounds where id < r.id;
  return jsonb_build_object(
    'now', nowms,
    'round', jsonb_build_object(
      'id', r.id, 'phase', ph,
      'betStart', kasyno.ms(r.bet_start), 'flyStart', kasyno.ms(r.fly_start),
      'nextAt', case when ph = 'crashed' then kasyno.ms(r.crash_at + interval '4 seconds') end,
      'crashPoint', case when ph = 'crashed' then r.crash_point end),
    'players', kasyno.cr_players(r.id, uid),
    'fair', jsonb_build_object('round', r.id, 'hash', kasyno.sha256hex(coalesce(r.seed, '')),
      'seed', case when ph = 'crashed' then r.seed end,
      'prev', (select jsonb_build_object('round', id, 'seed', seed, 'hash', kasyno.sha256hex(seed), 'crashPoint', crash_point)
               from kasyno.cr_rounds where id = prev and seed is not null)),
    'queued', case when uid is not null then (select jsonb_build_object('bet', q.bet, 'auto', q.auto) from kasyno.cr_queue q where q.user_id = uid) end,
    'lastResults', case when prev is not null then jsonb_build_object(
        'crashPoint', (select crash_point from kasyno.cr_rounds where id = prev), 'players', kasyno.cr_players(prev, uid)) end,
    'history', coalesce((select jsonb_agg(h.crash_point order by h.id desc) from (
        select id, crash_point from kasyno.cr_rounds where settled order by id desc limit 15) h), '[]'::jsonb),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

create or replace function public.dk_cr_bet(p_token text default null, p_amount numeric default null, p_auto numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r kasyno.cr_rounds; u kasyno.users; bet bigint := kasyno.cents(p_amount); used bigint;
begin
  perform kasyno.mp_lock();
  r := kasyno.cr_tick();
  u := kasyno.auth(p_token);
  perform kasyno.validate_stake(bet, 'crash');
  if p_auto is not null and (p_auto < 1.01 or p_auto > 1000) then
    perform kasyno.fail('Auto-wypłata musi być w zakresie 1,01–1000');
  end if;
  if now() < r.fly_start then
    if exists (select 1 from kasyno.cr_bets where round_id = r.id and user_id = u.id) then
      perform kasyno.fail('Już grasz w tej rundzie');
    end if;
    used := kasyno.take_bet(u.id, bet, 'crash');
    insert into kasyno.cr_bets(round_id, user_id, bet, auto, tok) values (r.id, u.id, bet, round(p_auto, 2), used);
  else
    -- runda w toku: zakład na następną rundę
    if exists (select 1 from kasyno.cr_queue where user_id = u.id) then
      perform kasyno.fail('Masz już zakład na następną rundę');
    end if;
    used := kasyno.take_bet(u.id, bet, 'crash');
    insert into kasyno.cr_queue(user_id, bet, auto, tok) values (u.id, bet, round(p_auto, 2), used);
  end if;
  return public.dk_cr_state(p_token);
end $$;

create or replace function public.dk_cr_cashout(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r kasyno.cr_rounds; u kasyno.users; b kasyno.cr_bets; cur numeric;
begin
  perform kasyno.mp_lock();
  r := kasyno.cr_tick();
  u := kasyno.auth(p_token);
  select * into b from kasyno.cr_bets where round_id = r.id and user_id = u.id;
  if not found or b.status <> 'active' then perform kasyno.fail('Nie masz aktywnego zakładu w tej rundzie'); end if;
  if now() < r.fly_start then perform kasyno.fail('Runda jeszcze się nie zaczęła'); end if;
  if now() >= r.crash_at then perform kasyno.fail('Za późno – wybuchło!'); end if;
  cur := kasyno.crash_mult(extract(epoch from now() - r.fly_start) * 1000);
  perform kasyno.cr_finish_bet(r, u.id, 'cashed', cur);
  return public.dk_cr_state(p_token);
end $$;

create or replace function public.dk_cr_cancel(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r kasyno.cr_rounds; u kasyno.users; amt bigint; tk bigint;
begin
  perform kasyno.mp_lock();
  r := kasyno.cr_tick();
  u := kasyno.auth(p_token);
  delete from kasyno.cr_queue where user_id = u.id returning bet, tok into amt, tk;
  if amt is null and now() < r.fly_start then
    delete from kasyno.cr_bets where round_id = r.id and user_id = u.id and status = 'active' returning bet, tok into amt, tk;
  end if;
  if amt is null then perform kasyno.fail('Nie masz zakładu, który można wycofać'); end if;
  perform kasyno.refund(u.id, amt, 'crash', tk);
  return public.dk_cr_state(p_token);
end $$;

-- ─────────────── Diabelska Giełda ───────────────
-- Kurs zmienia się co 0,4 s: kurs := kurs · (1 + 0,008·s), s ∈ [−1; 1] (co 10. tick średnio skok ×3).
-- Ruchy w górę i w dół są jednakowo prawdopodobne i równe co do wielkości, więc nie da się przewidzieć kierunku.
-- Kupno po kursie +0,5%, sprzedaż po kursie −0,5% (spread) – to jedyna przewaga kasyna (1% na transakcji).
-- Gdy nikt nie patrzy dłużej niż minutę, giełda „stoi” (kurs bez zmian) i rusza od nowa przy pierwszym wejściu.

-- Wersja z rundami i krachem (3.12.2026) – zwrot postawionych stawek i usunięcie starych tabel.
do $$ declare b record; begin
  if to_regclass('kasyno.st_bets') is not null then
    for b in execute 'select user_id, bet, tok from kasyno.st_bets where status = ''active'' union all select user_id, bet, tok from kasyno.st_queue' loop
      perform kasyno.refund(b.user_id, b.bet, 'stock', b.tok);
    end loop;
  end if;
end $$;
drop function if exists kasyno.st_tick();
drop function if exists kasyno.st_players(bigint, bigint);
drop function if exists kasyno.st_gen(text, bigint);
do $$ begin
  if to_regclass('kasyno.st_rounds') is not null then
    execute 'drop function if exists kasyno.st_finish_bet(kasyno.st_rounds, bigint, text, int, numeric)';
    execute 'drop function if exists kasyno.st_last(kasyno.st_rounds)';
  end if;
end $$;
drop table if exists kasyno.st_bets;
drop table if exists kasyno.st_queue;
drop table if exists kasyno.st_rounds;

-- Giełda v2 (ciągły kurs) → v3 (rundy z krachem): otwarte pozycje wracają do graczy po cenie zakupu.
do $$ begin
  if to_regclass('kasyno.sx_pos') is not null then
    execute 'select kasyno.refund(user_id, amount, ''stock'', tok) from kasyno.sx_pos';
    execute 'drop function if exists kasyno.sx_close(kasyno.sx_pos, double precision, timestamptz, text)';
    execute 'drop table kasyno.sx_pos';
  end if;
end $$;
drop function if exists kasyno.sx_auto();
drop function if exists kasyno.sx_now();
drop function if exists kasyno.sx_value(bigint, double precision, double precision);
drop function if exists kasyno.sx_ticks(timestamptz, timestamptz);
drop function if exists kasyno.sx_cur();
drop function if exists kasyno.sx_gen(text, bigint);
drop table if exists kasyno.sx_segs;
drop table if exists kasyno.sx_market;

/** Runda giełdy z ziarna (odtwarzalna na stronie Uczciwość).
    Najpierw liczba r (0…10⁹−1), potem dla każdego ticku i = 1, 2, …: h = 0,002 + 0,00001827·(2i−1), G = G·(1+h) (×1e8).
    Krach w pierwszym ticku, w którym G·(r+1) > 10¹⁷ (najpóźniej tick 450 = 3 min) – ryzyko krachu rośnie z czasem rundy.
    Kurs bez trendu: kurs = kurs·(1 + 25·s/10⁶), s = los(2001) − 1000, a co 10. raz (los(10) = 0) ×3 – w górę i w dół po równo. */
create or replace function kasyno.sx_gen(p_seed text, p_nonce bigint, out path bigint[], out crash_tick int)
language plpgsql volatile set search_path = '' as $$
declare r numeric; g numeric := 100000000; p numeric := 100000000; i int; a int; j int; sd int; h numeric;
begin
  perform kasyno.fair_start(p_seed, 'stock', p_nonce);
  r := kasyno.rand_int(1000000000);
  path := array[p::bigint];
  for i in 1..450 loop
    h := 200000 + 1827 * (2 * i - 1);
    g := div(g * (100000000 + h), 100000000);
    if i = 450 or g * (r + 1) > 100000000000000000 then crash_tick := i; exit; end if;
    a := kasyno.rand_int(2001);
    j := kasyno.rand_int(10);
    sd := a - 1000;
    if j = 0 then sd := sd * 3; end if;
    p := div(p * (1000000 + 25 * sd), 1000000);
    path := path || p::bigint;
  end loop;
  perform kasyno.fair_stop();
end $$;

/** Ile gracz dostanie za akcje przy danym kursie (prowizja 1% przy sprzedaży). */
create or replace function kasyno.sx_val(p_units double precision, p_price bigint) returns bigint
language sql immutable set search_path = '' as $$ select floor(p_units * p_price / 100000000 * 0.99)::bigint $$;

/** Numer bieżącego ticku rundy (−1 = jeszcze zakupy przed startem). */
create or replace function kasyno.sx_tick(r kasyno.sx_rounds) returns int
language sql stable set search_path = '' as $$
  select case when now() < r.start_at then -1
              else least(r.crash_tick - 1, floor(extract(epoch from now() - r.start_at) * 1000 / 400)::int) end
$$;

/** Sprzedaż części (0 < p_part ≤ 1) akcji po kursie z ticku p_tick. */
create or replace function kasyno.sx_sell_at(h kasyno.sx_hold, r kasyno.sx_rounds, p_tick int, p_part numeric, p_auto text) returns jsonb
language plpgsql set search_path = '' as $$
declare pr bigint := r.path[p_tick + 1]; full_ boolean := p_part >= 1 or round(h.cost * p_part) >= h.cost or round(h.cost * p_part) < 1;
        u double precision; c bigint; pay bigint;
begin
  u := case when full_ then h.units else h.units * p_part end;
  c := case when full_ then h.cost else round(h.cost * p_part)::bigint end;
  pay := kasyno.sx_val(u, pr);
  if full_ then delete from kasyno.sx_hold where user_id = h.user_id;
  else update kasyno.sx_hold set units = units - u, cost = cost - c, tok = greatest(0, tok - c) where user_id = h.user_id; end if;
  perform kasyno.pay_win(h.user_id, pay, 'stock');
  perform kasyno.record_bet(h.user_id, 'stock', c, pay, jsonb_build_object('round', r.id,
    'buy', round((100 * h.cost / h.units)::numeric, 2), 'sell', round(pr / 1000000.0, 2), 'sec', round(p_tick * 0.4, 1),
    'part', case when full_ then 1 else round(p_part, 2) end, 'auto', p_auto,
    'fair', jsonb_build_object('round', r.id, 'hash', kasyno.sha256hex(r.seed))));
  return jsonb_build_object('amount', c, 'payout', pay, 'full', full_);
end $$;

/** Porządki przed każdą akcją: auto-sprzedaże w tickach, które już minęły, rozliczenie rund po krachu,
    w razie potrzeby nowa runda. Zwraca bieżącą rundę. */
create or replace function kasyno.sx_sync() returns kasyno.sx_rounds
language plpgsql set search_path = '' as $$
declare h kasyno.sx_hold; r kasyno.sx_rounds; k int; last int; v bigint; hit boolean; t timestamptz := date_trunc('milliseconds', now());
        c timestamptz; sd text; g record; nid bigint;
begin
  for h in select * from kasyno.sx_hold where tp is not null or sl is not null order by user_id loop
    select * into r from kasyno.sx_rounds where id = h.round_id;
    last := kasyno.sx_tick(r);
    hit := false;
    for k in h.chk_tick + 1 .. last loop
      v := kasyno.sx_val(h.units, r.path[k + 1]);
      if (h.tp is not null and v >= h.cost * (1 + h.tp / 100)) or (h.sl is not null and v <= h.cost * (1 - h.sl / 100)) then
        perform kasyno.sx_sell_at(h, r, k, 1, case when v >= h.cost then 'tp' else 'sl' end);
        perform kasyno.notify(h.user_id, 'stock', 'Giełda: auto-sprzedaż',
          'Sprzedaliśmy Twoje akcje za ' || trim_scale(round(v / 100.0, 2)) || ' ŻK (kurs ' || trim_scale(round(r.path[k + 1] / 1000000.0, 2)) || ').', '#/stock');
        hit := true;
        exit;
      end if;
    end loop;
    if not hit and last > h.chk_tick then update kasyno.sx_hold set chk_tick = last where user_id = h.user_id; end if;
  end loop;
  -- krach: niesprzedane akcje przepadają
  for h in select x.* from kasyno.sx_hold x join kasyno.sx_rounds y on y.id = x.round_id where y.crash_at <= t order by x.user_id loop
    select * into r from kasyno.sx_rounds where id = h.round_id;
    delete from kasyno.sx_hold where user_id = h.user_id;
    perform kasyno.record_bet(h.user_id, 'stock', h.cost, 0, jsonb_build_object('round', r.id,
      'buy', round((100 * h.cost / h.units)::numeric, 2), 'crash', round(r.path[r.crash_tick] / 1000000.0, 2), 'sec', round(r.crash_tick * 0.4, 1),
      'fair', jsonb_build_object('round', r.id, 'hash', kasyno.sha256hex(r.seed))));
  end loop;
  select * into r from kasyno.sx_rounds order by id desc limit 1;
  if r.id is not null and t < r.crash_at then return r; end if;
  nid := coalesce(r.id, 0) + 1;
  c := case when r.id is not null and t < r.crash_at + interval '10 seconds' then r.crash_at else t end;
  sd := kasyno.new_seed();
  select * into g from kasyno.sx_gen(sd, nid);
  insert into kasyno.sx_rounds(id, seed, created_at, start_at, crash_at, crash_tick, path)
  values (nid, sd, c, c + interval '10 seconds', c + interval '10 seconds' + g.crash_tick * interval '400 milliseconds', g.crash_tick, g.path)
  returning * into r;
  delete from kasyno.sx_rounds where crash_at < t - interval '2 days';
  return r;
end $$;

/** Stan giełdy. p_since – czas (ms) ostatniego znanego ticku. */
create or replace function public.dk_sx_state(p_token text default null, p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint; r kasyno.sx_rounds; prev kasyno.sx_rounds; k int; pr bigint; since timestamptz;
begin
  perform kasyno.mp_lock();
  r := kasyno.sx_sync();
  uid := kasyno.session_uid(p_token);
  k := kasyno.sx_tick(r);
  pr := r.path[greatest(k, 0) + 1];
  since := case when coalesce(p_since, 0) > 0 then to_timestamp((p_since + 1) / 1000.0) else '-infinity'::timestamptz end;
  select * into prev from kasyno.sx_rounds where id = r.id - 1;
  return jsonb_build_object(
    'now', kasyno.now_ms(), 'round', r.id, 'phase', case when k < 0 then 'betting' else 'running' end,
    'createdAt', kasyno.ms(r.created_at), 'startAt', kasyno.ms(r.start_at), 'tick', k,
    'price', round(pr / 1000000.0, 2),
    'ticks', case when k < 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_array(kasyno.ms(r.start_at + (o.i - 1) * interval '400 milliseconds'), round(o.p / 1000000.0, 2)) order by o.i)
        from unnest(r.path[1:k + 1]) with ordinality o(p, i) where r.start_at + (o.i - 1) * interval '400 milliseconds' > since), '[]'::jsonb) end,
    'prev', case when prev.id is not null then jsonb_build_object('round', prev.id, 'crash', round(prev.path[prev.crash_tick] / 1000000.0, 2),
        'peak', round((select max(x) from unnest(prev.path) x) / 1000000.0, 2), 'at', kasyno.ms(prev.crash_at), 'sec', round(prev.crash_tick * 0.4, 1)) end,
    'history', coalesce((select jsonb_agg(jsonb_build_object('round', x.id, 'crash', round(x.path[x.crash_tick] / 1000000.0, 2),
        'peak', round((select max(y) from unnest(x.path) y) / 1000000.0, 2), 'sec', round(x.crash_tick * 0.4, 1)) order by x.id desc)
        from (select * from kasyno.sx_rounds where id < r.id order by id desc limit 15) x), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(x order by x.cost desc) from (
        select kasyno.nick(uid, u.username) username, u.avatar_v av, h.user_id = uid mine, h.cost, h.buys, kasyno.ms(h.first_at) at,
               round((100 * h.cost / h.units)::numeric, 2) buy,
               case when k < 0 then h.cost else kasyno.sx_val(h.units, pr) end value,
               case when h.user_id = uid then h.tp end tp, case when h.user_id = uid then h.sl end sl
        from kasyno.sx_hold h join kasyno.users u on u.id = h.user_id where h.round_id = r.id) x), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(x order by x.id desc) from (
        select b.id, kasyno.nick(uid, u.username) username, b.user_id = uid mine, b.bet, b.payout, b.details->'sell' sell, b.details->'auto' auto, b.details->'part' part
        from kasyno.bets b join kasyno.users u on u.id = b.user_id
        where b.game = 'stock' and b.created_at >= r.created_at and b.details->>'round' = r.id::text order by b.id desc limit 40) x), '[]'::jsonb),
    'fair', jsonb_build_object('round', r.id, 'hash', kasyno.sha256hex(r.seed),
      'prev', case when prev.id is not null then jsonb_build_object('round', prev.id, 'seed', prev.seed, 'hash', kasyno.sha256hex(prev.seed)) end),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Kupno (lub dokupienie) akcji za p_amount ŻK: przed startem po 100, w trakcie po bieżącym kursie. */
create or replace function public.dk_sx_buy(p_token text default null, p_amount numeric default null, p_tp numeric default null, p_sl numeric default null, p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; amt bigint := kasyno.cents(p_amount); r kasyno.sx_rounds; k int; pr bigint; h kasyno.sx_hold; used bigint; lim record;
begin
  perform kasyno.mp_lock();
  r := kasyno.sx_sync();
  u := kasyno.auth(p_token);
  perform kasyno.validate_stake(amt, 'stock');
  if p_tp is not null and (p_tp < 1 or p_tp > 100000) then perform kasyno.fail('Auto-sprzedaż przy zysku: od 1% do 100 000%'); end if;
  if p_sl is not null and (p_sl < 1 or p_sl > 99) then perform kasyno.fail('Auto-sprzedaż przy stracie: od 1% do 99%'); end if;
  k := kasyno.sx_tick(r);
  pr := r.path[greatest(k, 0) + 1];
  select * into h from kasyno.sx_hold where user_id = u.id;
  select * into lim from kasyno.game_limits('stock');
  if h.user_id is not null and h.cost + amt > round(lim.max_bet * 100) then
    perform kasyno.fail('W jednej rundzie możesz mieć akcje za maks. ' || replace(trim_scale(lim.max_bet)::text, '.', ',') || ' ŻK (masz już za '
      || replace(trim_scale(round(h.cost / 100.0, 2))::text, '.', ',') || ' ŻK)');
  end if;
  used := kasyno.take_bet(u.id, amt, 'stock');
  if h.user_id is not null then
    update kasyno.sx_hold set units = units + amt * 100000000.0 / pr, cost = cost + amt, tok = tok + used, buys = buys + 1,
      tp = round(p_tp, 2), sl = round(p_sl, 2), chk_tick = greatest(chk_tick, k, 0) where user_id = u.id;
  else
    insert into kasyno.sx_hold(user_id, round_id, units, cost, tok, first_at, tp, sl, chk_tick)
    values (u.id, r.id, amt * 100000000.0 / pr, amt, used, now(), round(p_tp, 2), round(p_sl, 2), greatest(k, 0));
  end if;
  return public.dk_sx_state(p_token, p_since);
end $$;

/** Sprzedaż akcji (p_part = 1 wszystkie, 0,5 połowa) po kursie z chwili, gdy zapytanie dotarło do bazy.
    Przed startem rundy – wycofanie zakupu (pełny zwrot). */
create or replace function public.dk_sx_sell(p_token text default null, p_part numeric default 1, p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; r kasyno.sx_rounds; h kasyno.sx_hold; k int; res jsonb;
begin
  perform kasyno.mp_lock();
  r := kasyno.sx_sync();
  u := kasyno.auth(p_token);
  select * into h from kasyno.sx_hold where user_id = u.id;
  if h.user_id is null then perform kasyno.fail('Nie masz już akcji – był krach albo sprzedała je auto-sprzedaż'); end if;
  if coalesce(p_part, 1) <= 0 or coalesce(p_part, 1) > 1 then perform kasyno.fail('Nieprawidłowa część akcji'); end if;
  k := kasyno.sx_tick(r);
  if k < 0 then
    delete from kasyno.sx_hold where user_id = u.id;
    perform kasyno.refund(u.id, h.cost, 'stock', h.tok);
    return public.dk_sx_state(p_token, p_since) || jsonb_build_object('refunded', h.cost);
  end if;
  res := kasyno.sx_sell_at(h, r, k, coalesce(p_part, 1), null);
  return public.dk_sx_state(p_token, p_since) || jsonb_build_object('sold', res);
end $$;

/** Zmiana progów auto-sprzedaży. */
create or replace function public.dk_sx_auto(p_token text default null, p_tp numeric default null, p_sl numeric default null, p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users;
begin
  perform kasyno.mp_lock();
  perform kasyno.sx_sync();
  u := kasyno.auth(p_token);
  if p_tp is not null and (p_tp < 1 or p_tp > 100000) then perform kasyno.fail('Auto-sprzedaż przy zysku: od 1% do 100 000%'); end if;
  if p_sl is not null and (p_sl < 1 or p_sl > 99) then perform kasyno.fail('Auto-sprzedaż przy stracie: od 1% do 99%'); end if;
  update kasyno.sx_hold set tp = round(p_tp, 2), sl = round(p_sl, 2) where user_id = u.id;
  if not found then perform kasyno.fail('Nie masz akcji'); end if;
  return public.dk_sx_state(p_token, p_since);
end $$;

-- ─────────────── Giełda 24/7 ───────────────
-- Dawna Giełda 24/7 (jedna spółka) → 8 spółek: Diabeł S.A. idzie dalej od tego samego kursu, a otwarte akcje
-- przechodzą do portfela jako pozycje „na wzrost” w Diabeł S.A. (o tej samej wartości).
do $$ declare g record; m record; i int; l double precision; begin
  if to_regclass('kasyno.s24_segs') is not null then
    if not exists (select 1 from kasyno.gx_segs) then
      execute 'select id, start_at, l_start, path from kasyno.s24_segs order by id desc limit 1' into g;
      if g.id is not null then
        i := least(150, greatest(0, floor(extract(epoch from now() - g.start_at) / 0.4)::int));
        l := g.l_start + ln(g.path[i + 1]::double precision / 100000000);
        execute 'select base, split from kasyno.s24_market where id = 1' into m;
        update kasyno.gx_sym set l_init = l, l_ref = l, base = coalesce(m.base, 0), split = coalesce(m.split, 0) where sym = 'DIAB';
      end if;
    end if;
    execute 'insert into kasyno.gx_pos(user_id, sym, side, cost, units, tok, buys, opened_at, tp, sl, chk_at)
      select user_id, ''DIAB'', ''long'', amount, amount / (exp(l_buy) * 1.005), tok, 1, buy_at, tp, sl, now() from kasyno.s24_pos
      on conflict do nothing';
    execute 'drop function if exists kasyno.s24_close(kasyno.s24_pos, double precision, timestamptz, text)';
    execute 'drop function if exists kasyno.s24_cur()';
    drop table kasyno.s24_pos;
    drop table kasyno.s24_segs;
    drop table kasyno.s24_market;
  end if;
  -- bez Giełdy 24/7 w bazie: Diabeł S.A. od ostatniego kursu najstarszej Diabelskiej Giełdy
  if not exists (select 1 from kasyno.gx_segs) and (select l_init from kasyno.gx_sym where sym = 'DIAB') = 0 then
    update kasyno.gx_sym set l_init = x.l, l_ref = x.l
    from (select ln((b.details->>'sell')::double precision / 0.995 / 100) l from kasyno.bets b
          where b.game = 'stock' and b.details ? 'sell' and b.details ? 'held' and (b.details->>'sell')::numeric > 0
          order by b.id desc limit 1) x
    where kasyno.gx_sym.sym = 'DIAB';
  end if;
end $$;
drop function if exists kasyno.s24_auto();
drop function if exists kasyno.s24_now();
drop function if exists kasyno.s24_ticks(timestamptz, timestamptz);
drop function if exists kasyno.s24_value(bigint, double precision, double precision);
drop function if exists kasyno.s24_gen(text, bigint);
drop function if exists kasyno.s24_start_l();

create or replace function kasyno.gx_markets() returns text[]
language sql immutable set search_path = '' as $$ select array['tech', 'energy', 'finance', 'consumer'] $$;

/** Odcinek kursów z ziarna (odtwarzalny na stronie Uczciwość).
    Najpierw plotka: los(100) < 50 → jest (średnio co 2 min); tick plotki los(150), opóźnienie wyniku 50 + los(101) ticków (20–60 s),
    rodzaj los(10): 0–5 spółka (los(8), szablon los(6), skok 4 + los(9)%), 6–8 rynek (los(4), szablon los(2), skok 3 + los(6)%),
    9 cała giełda (szablon los(3), skok 2 + los(5)%); kierunek los(2) = 1 → w górę. Skok ×(1 ± skok%) – średnio 1, bez przewagi.
    Potem 150 ticków po 0,4 s, ale kurs zmienia się tylko co ~15 s – w tickach 38, 75, 113 i 150: dla 4 rynków i 8 spółek po jednej
    liczbie s = los(2001) − 1000; kurs = kurs·(1 + zm_rynku·s_rynku/10⁶), potem kurs·(1 + zm_spółki·s/10⁶) (×1e8, zaokrąglenie w dół),
    czyli ruchy o dziesiąte części procenta. Między zmianami kurs stoi; duże skoki tylko po wynikach plotek. */
create or replace function kasyno.gx_gen(p_seed text, p_nonce bigint, out ev jsonb, out paths bigint[])
language plpgsql volatile set search_path = '' as $$
declare vm int[] := array[3, 3, 3, 3, 2, 2, 2, 2]; vc int[] := array[4, 4, 3, 3, 3, 3, 2, 2];
  cur bigint[] := array_fill(100000000::bigint, array[8]); ms int[] := array[0, 0, 0, 0];
  i int; c int; m int; v int; s int; k int; r int; d int; tg int; tp int; sz int;
begin
  perform kasyno.fair_start(p_seed, 'stock24', p_nonce);
  ev := null;
  if kasyno.rand_int(100) < 50 then
    r := kasyno.rand_int(150);
    d := 50 + kasyno.rand_int(101);
    k := kasyno.rand_int(10);
    if k < 6 then tg := kasyno.rand_int(8); tp := kasyno.rand_int(6); sz := 4 + kasyno.rand_int(9);
      ev := jsonb_build_object('kind', 'company', 'target', tg);
    elsif k < 9 then tg := kasyno.rand_int(4); tp := kasyno.rand_int(2); sz := 3 + kasyno.rand_int(6);
      ev := jsonb_build_object('kind', 'market', 'target', tg);
    else tp := kasyno.rand_int(3); sz := 2 + kasyno.rand_int(5);
      ev := jsonb_build_object('kind', 'all', 'target', null);
    end if;
    ev := ev || jsonb_build_object('tpl', tp, 'size', sz, 'up', kasyno.rand_int(2) = 1, 'rumor', r, 'result', r + d);
  end if;
  paths := array_fill(100000000::bigint, array[8, 151]);
  for i in 2..151 loop
    if i in (39, 76, 114, 151) then                     -- zmiana kursu co ~15 s
      for m in 1..4 loop ms[m] := kasyno.rand_int(2001) - 1000; end loop;
      for c in 1..8 loop
        s := kasyno.rand_int(2001) - 1000;
        cur[c] := div(cur[c] * (1000000 + vm[c] * ms[(c + 1) / 2]), 1000000)::bigint;
        cur[c] := div(cur[c] * (1000000 + vc[c] * s), 1000000)::bigint;
      end loop;
    end if;
    for c in 1..8 loop paths[c][i] := cur[c]; end loop;
  end loop;
  perform kasyno.fair_stop();
end $$;

/** Bieżący odcinek kursów (tworzy kolejne, gdy minął czas). */
create or replace function kasyno.gx_cur() returns kasyno.gx_segs
language plpgsql set search_path = '' as $$
declare g kasyno.gx_segs; has boolean; t timestamptz := date_trunc('milliseconds', now()); st timestamptz; sd text; nid bigint;
  e jsonb; pa bigint[]; y record; lp double precision[]; ls double precision; k int; idx int; jl double precision; x record; tg text; sy text[];
begin
  select * into g from kasyno.gx_segs order by id desc limit 1;
  has := found;
  while not has or t >= g.start_at + interval '60 seconds' loop
    nid := case when has then g.id + 1 else 1 end;
    -- ciągłość: następny odcinek zaczyna się równo po poprzednim; po dłuższej przerwie – od teraz, z tymi samymi kursami
    st := case when has and t < g.start_at + interval '120 seconds' then g.start_at + interval '60 seconds' else t end;
    sd := kasyno.new_seed();
    select q.ev, q.paths into e, pa from kasyno.gx_gen(sd, nid) q;
    insert into kasyno.gx_segs(id, seed, start_at) values (nid, sd, st) returning * into g;
    if e is not null then
      if e->>'kind' = 'company' then
        tg := (select sym from kasyno.gx_sym where ord = (e->>'target')::int + 1); sy := array[tg];
      elsif e->>'kind' = 'market' then
        tg := (kasyno.gx_markets())[(e->>'target')::int + 1]; sy := array(select sym from kasyno.gx_sym where market = tg order by ord);
      else
        tg := null; sy := array(select sym from kasyno.gx_sym order by ord);
      end if;
      insert into kasyno.gx_events(id, kind, target, syms, tpl, size, up, rumor_at, result_at)
      values (nid, e->>'kind', tg, sy, (e->>'tpl')::int, (e->>'size')::int, (e->>'up')::boolean,
              st + (e->>'rumor')::int * interval '400 milliseconds', st + (e->>'result')::int * interval '400 milliseconds');
    end if;
    -- skoki po plotkach, których wynik wypada w tym odcinku (albo minął w czasie przerwy – wtedy na jego początku)
    update kasyno.gx_events set applied_seg = nid,
      result_at = st + greatest(0, ceil(extract(epoch from result_at - st) / 0.4))::int * interval '400 milliseconds'
    where applied_seg is null and result_at <= st + interval '59.6 seconds';
    for y in select s.sym, s.ord, coalesce((select p.lp[151] from kasyno.gx_paths p where p.seg_id = nid - 1 and p.sym = s.sym), s.l_init) l0
             from kasyno.gx_sym s order by s.ord loop
      ls := y.l0;
      lp := array_fill(0::double precision, array[151]);
      for k in 1..151 loop lp[k] := ls + ln(pa[y.ord][k]::double precision / 100000000); end loop;
      for x in select result_at, size, up from kasyno.gx_events where applied_seg = nid and y.sym = any(syms) loop
        idx := round(extract(epoch from x.result_at - st) / 0.4)::int;
        jl := ln(1 + (case when x.up then 1 else -1 end) * x.size / 100.0);
        for k in idx + 1..151 loop lp[k] := lp[k] + jl; end loop;
      end loop;
      insert into kasyno.gx_paths(seg_id, sym, l_start, lp) values (nid, y.sym, ls, lp);
    end loop;
    has := true;
  end loop;
  delete from kasyno.gx_segs where start_at < t - interval '3 hours';
  delete from kasyno.gx_events where rumor_at < t - interval '1 day';
  return g;
end $$;

/** Bieżący tick: czas, odcinek, numer ticku w odcinku (0–149). */
create or replace function kasyno.gx_now(out ts timestamptz, out seg bigint, out i int)
language plpgsql set search_path = '' as $$
declare g kasyno.gx_segs := kasyno.gx_cur();
begin
  i := least(149, floor(extract(epoch from now() - g.start_at) * 1000 / 400)::int);
  ts := g.start_at + i * interval '400 milliseconds';
  seg := g.id;
end $$;

/** Ln kursu spółki w ticku (seg, i). */
create or replace function kasyno.gx_l(p_sym text, p_seg bigint, p_i int) returns double precision
language sql stable set search_path = '' as $$
  select lp[p_i + 1] from kasyno.gx_paths where seg_id = p_seg and sym = p_sym
$$;

/** Ln kursu spółki w chwili p_ts (ostatni tick nie później niż p_ts; przed początkiem notowań – pierwszy kurs). */
create or replace function kasyno.gx_l_at(p_sym text, p_ts timestamptz) returns double precision
language sql stable set search_path = '' as $$
  select coalesce(
    (select case when p_ts < g.start_at + interval '60 seconds' then p.lp[least(150, floor(extract(epoch from p_ts - g.start_at) / 0.4)::int + 1)] else p.lp[151] end
     from kasyno.gx_segs g join kasyno.gx_paths p on p.seg_id = g.id and p.sym = p_sym where g.start_at <= p_ts order by g.id desc limit 1),
    (select p.l_start from kasyno.gx_segs g join kasyno.gx_paths p on p.seg_id = g.id and p.sym = p_sym order by g.id limit 1))
$$;

/** Notowania od chwili p_from (wyłącznie) do p_to: czas i ln kursu; p_step – co który tick (1 = wszystkie). */
create or replace function kasyno.gx_ticks(p_sym text, p_from timestamptz, p_to timestamptz, p_step int default 1)
returns table(ts timestamptz, l double precision)
language sql stable set search_path = '' as $$
  select g.start_at + (o.i - 1) * interval '400 milliseconds', o.v
  from kasyno.gx_segs g join kasyno.gx_paths p on p.seg_id = g.id and p.sym = p_sym, unnest(p.lp[1:150]) with ordinality o(v, i)
  where g.start_at > p_from - interval '61 seconds' and g.start_at <= p_to and (o.i - 1) % p_step = 0
    and g.start_at + (o.i - 1) * interval '400 milliseconds' > p_from
    and g.start_at + (o.i - 1) * interval '400 milliseconds' <= p_to
  order by 1
$$;

/** Wykres w punktach do pokazania: kurs spółki albo indeks WIG-Piekło (p_sym = 'WIG': 1000 · e^(średnia zmiana ln kursów)). */
create or replace function kasyno.gx_series(p_sym text, p_from timestamptz, p_to timestamptz, p_step int default 1)
returns table(ts timestamptz, v double precision)
language plpgsql stable set search_path = '' as $$
begin
  if p_sym = 'WIG' then
    return query
    select g.start_at + (o.i - 1) * interval '400 milliseconds', 1000 * exp(avg(o.l - y.l_ref))
    from kasyno.gx_segs g join kasyno.gx_paths p on p.seg_id = g.id join kasyno.gx_sym y on y.sym = p.sym,
         unnest(p.lp[1:150]) with ordinality o(l, i)
    where g.start_at > p_from - interval '61 seconds' and g.start_at <= p_to and (o.i - 1) % p_step = 0
      and g.start_at + (o.i - 1) * interval '400 milliseconds' > p_from
      and g.start_at + (o.i - 1) * interval '400 milliseconds' <= p_to
    group by g.start_at, o.i order by 1;
  else
    return query
    select t.ts, 100 * exp(t.l - y.base) from kasyno.gx_ticks(p_sym, p_from, p_to, p_step) t, kasyno.gx_sym y where y.sym = p_sym order by 1;
  end if;
end $$;

/** Wartość pozycji przy ln kursu p_l. Kupno po kursie +0,5%, sprzedaż po −0,5% (short odwrotnie). */
create or replace function kasyno.gx_value(p_side text, p_cost bigint, p_units double precision, p_l double precision) returns bigint
language sql immutable set search_path = '' as $$
  select greatest(0, floor(case when p_side = 'long' then p_units * exp(p_l) * 0.995 else 2 * p_cost - p_units * exp(p_l) * 1.005 end))::bigint
$$;

/** Zamyka całą pozycję albo jej część (p_part ∈ (0, 1]) po ln kursu p_l. */
create or replace function kasyno.gx_close(p kasyno.gx_pos, p_l double precision, p_ts timestamptz, p_part numeric, p_auto text) returns jsonb
language plpgsql set search_path = '' as $$
declare full_ boolean := p_part is null or p_part >= 1; c bigint; u double precision; pay bigint; b double precision;
begin
  if not full_ then
    c := round(p.cost * p_part)::bigint;
    if c < 1 or p.cost - c < 1 then full_ := true; end if;
  end if;
  if full_ then c := p.cost; u := p.units; else u := p.units * c / p.cost; end if;
  pay := kasyno.gx_value(p.side, c, u, p_l);
  if full_ then delete from kasyno.gx_pos where user_id = p.user_id and sym = p.sym and side = p.side;
  else update kasyno.gx_pos set cost = cost - c, units = units - u, tok = greatest(0, tok - c) where user_id = p.user_id and sym = p.sym and side = p.side; end if;
  perform kasyno.pay_win(p.user_id, pay, 'stock24');
  b := (select base from kasyno.gx_sym where sym = p.sym);
  perform kasyno.record_bet(p.user_id, 'stock24', c, pay, jsonb_build_object('sym', p.sym, 'side', p.side,
    'buy', round((100 * p.cost / p.units * exp(-b))::numeric, 2),
    'sell', round((100 * exp(p_l - b) * case when p.side = 'long' then 0.995 else 1.005 end)::numeric, 2),
    'pct', round((pay::numeric / c - 1) * 100, 2), 'held', round(extract(epoch from p_ts - p.opened_at)::numeric),
    'part', case when full_ then 1 else round(p_part, 2) end, 'auto', p_auto));
  return jsonb_build_object('sym', p.sym, 'side', p.side, 'amount', c, 'payout', pay, 'full', full_, 'auto', p_auto);
end $$;

/** Auto-sprzedaże (zysk / strata) i likwidacje pozycji na spadek (wartość 0) w tickach, które już minęły. */
create or replace function kasyno.gx_auto() returns void
language plpgsql set search_path = '' as $$
declare p kasyno.gx_pos; n record; hi double precision; lo double precision; liq double precision; t record; kind text; nm text; r jsonb;
begin
  select * into n from kasyno.gx_now();
  for p in select * from kasyno.gx_pos where (tp is not null or sl is not null or side = 'short') and chk_at < n.ts order by user_id, sym, side loop
    -- progi w ln kursu: hi – kurs w górę, lo – kurs w dół
    if p.side = 'long' then
      hi := case when p.tp is not null then ln(p.cost * (1 + p.tp / 100) / (p.units * 0.995)) end;
      lo := case when p.sl is not null then ln(p.cost * (1 - p.sl / 100) / (p.units * 0.995)) end;
      liq := null;
    else
      lo := case when p.tp is not null and p.tp < 100 then ln(p.cost * (1 - p.tp / 100) / (p.units * 1.005)) end;
      liq := ln(2 * p.cost / (p.units * 1.005));
      hi := case when p.sl is not null then least(liq, ln(p.cost * (1 + p.sl / 100) / (p.units * 1.005))) else liq end;
    end if;
    select * into t from kasyno.gx_ticks(p.sym, p.chk_at, n.ts) x
    where (hi is not null and x.l >= hi) or (lo is not null and x.l <= lo) order by x.ts limit 1;
    if found then
      kind := case when p.side = 'long' then (case when hi is not null and t.l >= hi then 'tp' else 'sl' end)
                   when lo is not null and t.l <= lo then 'tp'
                   when p.sl is not null and kasyno.gx_value(p.side, p.cost, p.units, t.l) > 0 then 'sl' else 'liq' end;
      r := kasyno.gx_close(p, t.l, t.ts, 1, kind);
      nm := (select name from kasyno.gx_sym where sym = p.sym);
      perform kasyno.notify(p.user_id, 'stock24',
        case kind when 'liq' then 'Giełda 24/7: likwidacja ' || p.sym else 'Giełda 24/7: auto-sprzedaż ' || p.sym end,
        case kind when 'liq' then 'Kurs ' || nm || ' urósł tak bardzo, że Twoja gra na spadek straciła całą wartość.'
                  when 'tp' then 'Pozycja w ' || nm || ' zamknięta z zyskiem: ' || trim_scale(round((r->>'payout')::numeric / 100, 2)) || ' ŻK.'
                  else 'Pozycja w ' || nm || ' zamknięta ze stratą: ' || trim_scale(round((r->>'payout')::numeric / 100, 2)) || ' ŻK.' end,
        '#/stock24');
    else
      update kasyno.gx_pos set chk_at = n.ts where user_id = p.user_id and sym = p.sym and side = p.side;
    end if;
  end loop;
end $$;

/** Split: gdy kurs spółki wyjdzie poza 10–2000, zmienia się tylko skala wyświetlania (÷10 albo ×10). */
create or replace function kasyno.gx_splits(p_seg bigint, p_i int) returns void
language sql set search_path = '' as $$
  update kasyno.gx_sym y set base = y.base + case when 100 * exp(p.lp[p_i + 1] - y.base) > 2000 then ln(10) else -ln(10) end, split = y.split + 1
  from kasyno.gx_paths p
  where p.seg_id = p_seg and p.sym = y.sym and (100 * exp(p.lp[p_i + 1] - y.base) > 2000 or 100 * exp(p.lp[p_i + 1] - y.base) < 10)
$$;

/** Wartość indeksu WIG-Piekło w chwili p_ts. */
create or replace function kasyno.gx_index_at(p_ts timestamptz) returns double precision
language sql stable set search_path = '' as $$
  select 1000 * exp(avg(kasyno.gx_l_at(y.sym, p_ts) - y.l_ref)) from kasyno.gx_sym y
$$;

/** Stan giełdy. p_view – wykres (symbol spółki albo 'WIG'), p_since – czas (ms) ostatniego znanego ticku; 0 = od nowa
    (wtedy także 'hist': ostatnia godzina co 4 s). */
create or replace function public.dk_gx_state(p_token text default null, p_view text default 'WIG', p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint; n record; vw text := upper(coalesce(p_view, 'WIG')); sp int := 0; since timestamptz; g kasyno.gx_segs; prev kasyno.gx_segs;
  iv double precision;
begin
  perform kasyno.mp_lock();
  select * into n from kasyno.gx_now();
  perform kasyno.gx_auto();
  perform kasyno.gx_splits(n.seg, n.i);
  uid := kasyno.session_uid(p_token);
  if vw <> 'WIG' then
    select split into sp from kasyno.gx_sym where sym = vw;
    if not found then vw := 'WIG'; sp := 0; end if;
  end if;
  since := case when coalesce(p_since, 0) > 0 then to_timestamp((p_since + 1) / 1000.0) else n.ts - interval '5 minutes' end;
  since := greatest(since, n.ts - interval '5 minutes');
  select * into g from kasyno.gx_segs where id = n.seg;
  select * into prev from kasyno.gx_segs where id <= n.seg - 2 order by id desc limit 1;
  iv := (select 1000 * exp(avg(p.lp[n.i + 1] - y.l_ref)) from kasyno.gx_paths p join kasyno.gx_sym y on y.sym = p.sym where p.seg_id = n.seg);
  return jsonb_build_object(
    'now', kasyno.now_ms(), 'at', kasyno.ms(n.ts), 'view', vw, 'split', sp,
    'quotes', (select jsonb_agg(jsonb_build_object('sym', y.sym, 'name', y.name, 'market', y.market,
        'price', round((100 * exp(p.lp[n.i + 1] - y.base))::numeric, 2),
        'ch5', round(((exp(p.lp[n.i + 1] - kasyno.gx_l_at(y.sym, n.ts - interval '5 minutes')) - 1) * 100)::numeric, 2),
        'ch60', round(((exp(p.lp[n.i + 1] - kasyno.gx_l_at(y.sym, n.ts - interval '1 hour')) - 1) * 100)::numeric, 2),
        'spark', (select jsonb_agg(round((100 * exp(t.l - y.base))::numeric, 2) order by t.ts) from kasyno.gx_ticks(y.sym, n.ts - interval '5 minutes', n.ts, 25) t)
      ) order by y.ord) from kasyno.gx_sym y join kasyno.gx_paths p on p.seg_id = n.seg and p.sym = y.sym),
    'index', jsonb_build_object('value', round(iv::numeric, 2),
      'ch5', round((iv / kasyno.gx_index_at(n.ts - interval '5 minutes') * 100 - 100)::numeric, 2),
      'ch60', round((iv / kasyno.gx_index_at(n.ts - interval '1 hour') * 100 - 100)::numeric, 2),
      'spark', (select jsonb_agg(round(t.v::numeric, 2) order by t.ts) from kasyno.gx_series('WIG', n.ts - interval '5 minutes', n.ts, 25) t)),
    'ticks', coalesce((select jsonb_agg(jsonb_build_array(kasyno.ms(t.ts), round(t.v::numeric, 4)) order by t.ts)
                       from kasyno.gx_series(vw, since, n.ts) t), '[]'::jsonb),
    'hist', case when coalesce(p_since, 0) = 0 then coalesce((select jsonb_agg(jsonb_build_array(kasyno.ms(t.ts), round(t.v::numeric, 4)) order by t.ts)
                       from kasyno.gx_series(vw, n.ts - interval '1 hour', n.ts - interval '5 minutes', 10) t), '[]'::jsonb) end,
    'news', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'target', e.target, 'syms', to_jsonb(e.syms), 'tpl', e.tpl,
        'at', kasyno.ms(e.rumor_at), 'done', e.done,
        'up', case when e.done then e.up end, 'size', case when e.done then e.size end, 'doneAt', case when e.done then kasyno.ms(e.result_at) end)
        order by e.rumor_at desc)
      from (select x.*, (x.applied_seg is not null and x.result_at <= n.ts) done from kasyno.gx_events x
            where x.rumor_at <= n.ts order by x.rumor_at desc limit 12) e), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(x order by x.mine desc, x.value desc) from (
        select kasyno.nick(uid, u.username) username, p.user_id = uid mine, p.sym, p.side, p.cost, p.buys, kasyno.ms(p.opened_at) at,
               kasyno.gx_value(p.side, p.cost, p.units, c.lp[n.i + 1]) value,
               round((100 * p.cost / p.units * exp(-y.base))::numeric, 4) entry,
               case when p.user_id = uid then p.tp end tp, case when p.user_id = uid then p.sl end sl,
               case when p.side = 'short' then round((100 * 2 * p.cost / (p.units * 1.005) * exp(-y.base))::numeric, 2) end liq
        from kasyno.gx_pos p join kasyno.users u on u.id = p.user_id join kasyno.gx_sym y on y.sym = p.sym
             join kasyno.gx_paths c on c.seg_id = n.seg and c.sym = p.sym
        order by p.user_id = uid desc, p.cost desc limit 80) x), '[]'::jsonb),
    'trades', coalesce((select jsonb_agg(x order by x.id desc) from (
        select b.id, kasyno.nick(uid, u.username) username, b.user_id = uid mine, b.bet, b.payout, b.details->'sym' sym, b.details->'side' side,
               b.details->'pct' pct, b.details->'auto' auto, kasyno.ms(b.created_at) at
        from kasyno.bets b join kasyno.users u on u.id = b.user_id where b.game = 'stock24' order by b.id desc limit 15) x), '[]'::jsonb),
    'fair', jsonb_build_object('round', g.id, 'hash', kasyno.sha256hex(g.seed),
      'prev', case when prev.id is not null then jsonb_build_object('round', prev.id, 'seed', prev.seed, 'hash', kasyno.sha256hex(prev.seed)) end),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Otwarcie albo powiększenie pozycji: p_side 'long' (na wzrost) albo 'short' (na spadek), p_amount ŻK po bieżącym kursie.
    p_tp / p_sl – auto-sprzedaż przy zysku / stracie w % (tylko przy otwarciu; potem dk_gx_auto). */
create or replace function public.dk_gx_open(p_token text default null, p_sym text default null, p_side text default 'long', p_amount numeric default null,
  p_tp numeric default null, p_sl numeric default null, p_view text default 'WIG', p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; amt bigint := kasyno.cents(p_amount); n record; s text := upper(coalesce(p_sym, '')); sd text := lower(coalesce(p_side, ''));
  p kasyno.gx_pos; lim record; used bigint; l double precision; nm text;
begin
  perform kasyno.mp_lock();
  select * into n from kasyno.gx_now();
  perform kasyno.gx_auto();
  u := kasyno.auth(p_token);
  select name into nm from kasyno.gx_sym where sym = s;
  if not found then perform kasyno.fail('Nie ma takiej spółki'); end if;
  if sd not in ('long', 'short') then perform kasyno.fail('Wybierz: gra na wzrost albo na spadek'); end if;
  perform kasyno.validate_stake(amt, 'stock24');
  if p_tp is not null and (p_tp < 1 or p_tp > case when sd = 'long' then 100000 else 99 end) then
    perform kasyno.fail(case when sd = 'long' then 'Auto-sprzedaż przy zysku: od 1% do 100 000%' else 'Auto-sprzedaż przy zysku (gra na spadek): od 1% do 99%' end);
  end if;
  if p_sl is not null and (p_sl < 1 or p_sl > 99) then perform kasyno.fail('Auto-sprzedaż przy stracie: od 1% do 99%'); end if;
  if exists (select 1 from kasyno.gx_pos where user_id = u.id and sym = s and side <> sd) then
    perform kasyno.fail('Masz już w ' || nm || ' grę ' || case when sd = 'long' then 'na spadek' else 'na wzrost' end || ' – najpierw ją zamknij');
  end if;
  select * into p from kasyno.gx_pos where user_id = u.id and sym = s and side = sd for update;
  select * into lim from kasyno.game_limits('stock24');
  if coalesce(p.cost, 0) + amt > round(lim.max_bet * 100) then
    perform kasyno.fail('W jednej spółce możesz mieć najwyżej ' || replace(trim_scale(lim.max_bet)::text, '.', ',') || ' ŻK'
      || case when p.cost is not null then ' (masz już ' || replace(trim_scale(round(p.cost / 100.0, 2))::text, '.', ',') || ' ŻK)' else '' end);
  end if;
  used := kasyno.take_bet(u.id, amt, 'stock24');
  l := kasyno.gx_l(s, n.seg, n.i);
  if p.user_id is not null then
    update kasyno.gx_pos set units = units + amt / (exp(l) * case when sd = 'long' then 1.005 else 0.995 end),
      cost = cost + amt, tok = tok + used, buys = buys + 1
    where user_id = u.id and sym = s and side = sd;
  else
    insert into kasyno.gx_pos(user_id, sym, side, cost, units, tok, opened_at, tp, sl, chk_at)
    values (u.id, s, sd, amt, amt / (exp(l) * case when sd = 'long' then 1.005 else 0.995 end), used, n.ts, round(p_tp, 2), round(p_sl, 2), n.ts);
  end if;
  return public.dk_gx_state(p_token, p_view, p_since);
end $$;

/** Sprzedaż całej pozycji albo jej części (p_part, np. 0,5) po kursie z chwili, gdy zapytanie dotarło do bazy. */
create or replace function public.dk_gx_close(p_token text default null, p_sym text default null, p_side text default 'long', p_part numeric default 1,
  p_view text default 'WIG', p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; n record; p kasyno.gx_pos; r jsonb;
begin
  perform kasyno.mp_lock();
  select * into n from kasyno.gx_now();
  perform kasyno.gx_auto();
  u := kasyno.auth(p_token);
  if p_part is null or p_part <= 0 or p_part > 1 then perform kasyno.fail('Nieprawidłowa część pozycji'); end if;
  select * into p from kasyno.gx_pos where user_id = u.id and sym = upper(coalesce(p_sym, '')) and side = lower(coalesce(p_side, '')) for update;
  if not found then perform kasyno.fail('Nie masz tej pozycji (mogła ją już zamknąć auto-sprzedaż)'); end if;
  r := kasyno.gx_close(p, kasyno.gx_l(p.sym, n.seg, n.i), n.ts, p_part, null);
  return public.dk_gx_state(p_token, p_view, p_since) || jsonb_build_object('sold', r);
end $$;

/** Zmiana progów auto-sprzedaży otwartej pozycji. */
create or replace function public.dk_gx_auto(p_token text default null, p_sym text default null, p_side text default 'long', p_tp numeric default null,
  p_sl numeric default null, p_view text default 'WIG', p_since bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; sd text := lower(coalesce(p_side, ''));
begin
  perform kasyno.mp_lock();
  perform kasyno.gx_auto();
  u := kasyno.auth(p_token);
  if p_tp is not null and (p_tp < 1 or p_tp > case when sd = 'long' then 100000 else 99 end) then
    perform kasyno.fail(case when sd = 'long' then 'Auto-sprzedaż przy zysku: od 1% do 100 000%' else 'Auto-sprzedaż przy zysku (gra na spadek): od 1% do 99%' end);
  end if;
  if p_sl is not null and (p_sl < 1 or p_sl > 99) then perform kasyno.fail('Auto-sprzedaż przy stracie: od 1% do 99%'); end if;
  update kasyno.gx_pos set tp = round(p_tp, 2), sl = round(p_sl, 2) where user_id = u.id and sym = upper(coalesce(p_sym, '')) and side = sd;
  if not found then perform kasyno.fail('Nie masz tej pozycji'); end if;
  return public.dk_gx_state(p_token, p_view, p_since);
end $$;

/** Ranking inwestorów: zrealizowany zysk na Giełdzie 24/7 w bieżącym tygodniu (od poniedziałku). */
create or replace function public.dk_gx_rank(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token); ws timestamptz := kasyno.week_start();
begin
  return jsonb_build_object('since', kasyno.ms(ws), 'rows', coalesce((select jsonb_agg(x order by x.profit desc) from (
    select kasyno.nick(uid, u.username) username, u.id = uid mine, u.avatar_v av, sum(b.payout - b.bet) profit, count(*) trades, sum(b.bet) volume
    from kasyno.bets b join kasyno.users u on u.id = b.user_id
    where b.game = 'stock24' and b.created_at >= ws
    group by u.id, u.username, u.avatar_v order by sum(b.payout - b.bet) desc limit 15) x), '[]'::jsonb));
end $$;

-- ─────────────── Coin Pusher ───────────────
-- Stół gracza to prawdziwe położenia monet i nagród (px, py; szerokość −1…1, głębokość 0…1,7 od spychacza do krawędzi).
-- Wrzucona moneta spada tam, gdzie gracz celował (± drobne odchylenie z los(1000)), spychacz robi jeden ruch do przodu
-- (8 kroków po 0,0375) i pcha ją; ona popycha monety, w które trafi, te kolejne itd. Co wypadnie za przednią krawędź
-- (y > 1,7) – wygrana; za boczną (|x| > 1) – rynna kasyna. Losowania na monetę: odchylenie los(1000); jackpot los(1000000)
-- (gdy < nominał·5); nowa nagroda los(1000) (gdy < 18, najwyżej 3 na stole); rodzaj los(100); miejsce nagrody los(1000).
create or replace function kasyno.cp_tiers() returns int[]
language sql immutable set search_path = '' as $$ select array[10, 100, 1000] $$;

create or replace function kasyno.cp_item_mult(p_t text) returns int
language sql immutable set search_path = '' as $$
  select case p_t when 'fire' then 3 when 'gem' then 5 when 'cup' then 10 when 'skull' then 25 else 0 end
$$;
create or replace function kasyno.cp_kind(p_k int) returns text
language sql immutable set search_path = '' as $$
  select case p_k when 1 then 'fire' when 2 then 'gem' when 3 then 'cup' when 4 then 'skull' end
$$;

create or replace function kasyno.cp_start(out px double precision[], out py double precision[])
language sql immutable set search_path = '' as $$ select
  array[-0.8191461976242065,0.03716205749988556,0.5248176475524902,-0.4575615937805176,-0.237575186076773,0.3049285995696555,0.8676940664488046,0.6919339682476786,0.1639673320368694,-0.06098042067036948,-0.546728771407891,0.4013704216431849,-0.7665729112670426,-0.27787767628179705,0.9994358246828715,-0.9595510902645473,0.5800314185358197,0.8091257773099316,0.08880435776771425,-0.5052946786240569,-0.12834380962487876,0.36568826874108906,-0.7271892807636683,0.9580634491354763,-0.31450293672115287,0.6027731308694114,-0.9574159316877198,0.2873016322786499,-0.7386465384717934,0.06825487830567939,-0.46117674311098344,0.9705294810941375,-0.12160485372734384,0.6807553495218239,0.45738141054882986,0.2055349487858586,-0.9454525439198032,-0.3153266273194722,-0.5554351754979686,0.8111574471449533,-0.010143039523100255,0.47022553156029534,-0.753197327623344,0.25394869203259773,-0.37376525326560184,0.6561001382426402,-0.1419540389603978,-0.9551248153234297,-0.5765890144959122,0.07657928556236318,0.8601742510828584,0.38339923719660257,-0.7668781700782509]::double precision[],
  array[0.41,0.41,0.41,0.41,0.4124454908713533,0.4169861704246774,0.4280128415543037,0.5603321065172354,0.5897788150745247,0.6068960486617265,0.6111199006413051,0.6190038775628579,0.6236259571344448,0.643714257583822,0.6705342733016734,0.7292641246252104,0.7497465182392186,0.7809067602216906,0.7965408214949846,0.8271828913527655,0.8314724467885176,0.8360909199312855,0.8400720928088284,0.9428251653249597,0.948710577952202,0.968567939768593,0.9969635691986426,1.041652431951667,1.0597735521708673,1.0610485111512753,1.1126825100598603,1.1624716951113545,1.172193831126291,1.1742832128380647,1.1822407238145338,1.252091603186874,1.2754176090250462,1.2773875303950122,1.3114671873464865,1.3514703820560638,1.3618679305028234,1.4018494683498142,1.407852513961796,1.4666984750825307,1.4894840343679168,1.5195381704018105,1.5380095224887615,1.5716949376838838,1.5747044654885705,1.5968525900708657,1.6021726497848732,1.6445820222608516,1.6855509895824798]::double precision[] $$;

/** Jeden ruch spychacza: rozsuwa ciała (monety r = 0,11, nagrody r = 0,13). Zwraca nowe położenia i klatki animacji. */
create or replace function kasyno.cp_sim(inout px double precision[], inout py double precision[], pr double precision[], pid int[], out frames jsonb)
language plpgsql immutable set search_path = '' as $$
declare n int := coalesce(array_length(px, 1), 0); s int; i int; j int; ai int; head int; ops int := 0;
  face double precision; dx double precision; dy double precision; m double precision; d2 double precision; d double precision;
  ov double precision; nx double precision; ny double precision; q int[]; inq boolean[]; moved boolean[]; fr jsonb;
begin
  frames := '[]';
  for s in 1..8 loop
    face := 0.3::double precision * s / 8;
    q := '{}'; head := 1; inq := array_fill(false, array[greatest(n, 1)]); moved := array_fill(false, array[greatest(n, 1)]);
    for i in 1..n loop
      if py[i] - pr[i] < face then py[i] := face + pr[i]; q := q || i; inq[i] := true; moved[i] := true; end if;
    end loop;
    while head <= coalesce(array_length(q, 1), 0) and ops < 20000 loop
      ai := q[head]; head := head + 1; inq[ai] := false;
      for j in 1..n loop
        continue when j = ai;
        dx := px[j] - px[ai]; dy := py[j] - py[ai]; m := pr[ai] + pr[j]; d2 := dx * dx + dy * dy;
        ops := ops + 1;
        continue when d2 >= (m - 1e-4) * (m - 1e-4);
        if dy < 0 then                                   -- ciało za nami zostaje, my jedziemy do przodu
          py[ai] := py[j] + sqrt(greatest(0, m * m - dx * dx)); moved[ai] := true;
          if not inq[ai] then q := q || ai; inq[ai] := true; end if;
          continue;
        end if;
        d := sqrt(d2); ov := m - d;
        if d < 1e-9 then nx := 0; ny := 1; else nx := dx / d; ny := dy / d; end if;
        px[j] := px[j] + nx * ov; py[j] := py[j] + ny * ov; moved[j] := true;
        if not inq[j] then q := q || j; inq[j] := true; end if;
      end loop;
    end loop;
    select coalesce(jsonb_agg(jsonb_build_array(pid[k], round(px[k]::numeric, 4), round(py[k]::numeric, 4)) order by k), '[]')
      into fr from generate_series(1, n) k where moved[k];
    frames := frames || jsonb_build_array(fr);
  end loop;
end $$;

/** Pierwsze ustawienie stołu (albo przejście ze starego zapisu): gotowy stół z monetami, stare nagrody zostają. */
create or replace function kasyno.cp_init(p_uid bigint, p_tier int) returns kasyno.cp_tables
language plpgsql set search_path = '' as $$
declare t kasyno.cp_tables; st record; it jsonb; ix double precision; iy double precision; k int; keep int[] := '{}'; i int;
begin
  select * into t from kasyno.cp_tables where user_id = p_uid and tier = p_tier for update;
  if t.px is not null then return t; end if;
  st := kasyno.cp_start();
  t.px := st.px; t.py := st.py; t.pk := array_fill(0, array[array_length(st.px, 1)]);
  t.pid := array(select generate_series(1, array_length(st.px, 1)));
  t.next_id := array_length(st.px, 1) + 1;
  for it in select * from jsonb_array_elements(t.items) loop       -- nagrody z poprzedniej wersji automatu
    ix := ((it->>'x')::int - 500)::double precision / 500 * 0.35;
    iy := 0.45 + least(100, (it->>'p')::int)::double precision / 100 * 1.1;
    k := case it->>'t' when 'fire' then 1 when 'gem' then 2 when 'cup' then 3 else 4 end;
    keep := '{}';
    for i in 1..array_length(t.px, 1) loop
      if (t.px[i] - ix) ^ 2 + (t.py[i] - iy) ^ 2 >= (case when t.pk[i] = 0 then 0.11 else 0.13 end + 0.13) ^ 2 then keep := keep || i; end if;
    end loop;
    t.px := array(select t.px[x] from unnest(keep) x); t.py := array(select t.py[x] from unnest(keep) x);
    t.pk := array(select t.pk[x] from unnest(keep) x); t.pid := array(select t.pid[x] from unnest(keep) x);
    t.px := t.px || ix; t.py := t.py || iy; t.pk := t.pk || k; t.pid := t.pid || t.next_id; t.next_id := t.next_id + 1;
  end loop;
  update kasyno.cp_tables set px = t.px, py = t.py, pk = t.pk, pid = t.pid, next_id = t.next_id, items = '[]',
    coins = (select count(*) from unnest(t.pk) x where x = 0)
  where user_id = p_uid and tier = p_tier returning * into t;
  return t;
end $$;

create or replace function kasyno.cp_table_json(t kasyno.cp_tables) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('tier', t.tier, 'drops', t.drops, 'spent', t.spent, 'won', t.won,
    'coins', (select count(*) from unnest(t.pk) x where x = 0),
    'bodies', coalesce((select jsonb_agg(jsonb_build_array(t.pid[i], t.pk[i], round(t.px[i]::numeric, 4), round(t.py[i]::numeric, 4)) order by i)
                        from generate_subscripts(t.px, 1) i), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', t.pid[i], 't', kasyno.cp_kind(t.pk[i]), 'p', least(100, round(t.py[i] / 1.7 * 100))) order by t.py[i] desc)
                        from generate_subscripts(t.px, 1) i where t.pk[i] > 0), '[]'))
$$;

/** Stan automatów gracza (wszystkie nominały), jackpot i ostatnie duże wygrane. */
create or replace function public.dk_cp_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token); j kasyno.cp_jackpot; lim record; st record;
begin
  select * into j from kasyno.cp_jackpot where id = 1;
  select * into lim from kasyno.game_limits('coinpush');
  st := kasyno.cp_start();
  return jsonb_build_object(
    'tiers', to_jsonb(kasyno.cp_tiers()),
    'limits', jsonb_build_object('min', lim.min_bet, 'max', lim.max_bet),
    'tables', coalesce((select jsonb_object_agg(t.tier::text, kasyno.cp_table_json(t)) from kasyno.cp_tables t where t.user_id = uid and t.px is not null), '{}'::jsonb),
    'start', (select jsonb_agg(jsonb_build_array(i, 0, round(st.px[i]::numeric, 4), round(st.py[i]::numeric, 4)) order by i) from generate_subscripts(st.px, 1) i),
    'jackpot', jsonb_build_object('pool', j.pool, 'hits', j.hits, 'lastAmount', j.last_amount, 'lastAt', kasyno.ms(j.last_at),
      'lastUser', (select kasyno.nick(uid, u.username) from kasyno.users u where u.id = j.last_user)),
    'big', coalesce((select jsonb_agg(x order by x.id desc) from (
        select b.id, kasyno.nick(uid, u.username) username, b.user_id = uid mine, b.bet, b.payout, b.details->'items' items,
               b.details->'jackpot' jackpot, kasyno.ms(b.created_at) at
        from kasyno.bets b join kasyno.users u on u.id = b.user_id
        where b.game = 'coinpush' and (b.payout >= b.bet * 10 or b.details->>'jackpot' is not null) order by b.id desc limit 8) x), '[]'::jsonb),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Wrzucenie jednej monety o nominale p_tier ŻK w miejsce p_x (0 = lewy brzeg, 1 = prawy). */
create or replace function public.dk_cp_drop(p_token text default null, p_tier int default 10, p_x numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); t kasyno.cp_tables; val bigint; jx int; jr int; sp int; ty int; tx int;
  aim double precision; cx double precision; cid int; spawn jsonb; sk int; sim record; pr double precision[]; i int;
  k int := 0; fallen jsonb := '[]'; lost jsonb := '[]'; outb jsonb := '[]'; mult int := 0; nside int := 0;
  nx double precision[] := '{}'; ny double precision[] := '{}'; nk int[] := '{}'; nid int[] := '{}';
  jp bigint := 0; jpool bigint; pay bigint; fair jsonb;
begin
  if p_tier is null or not (p_tier = any(kasyno.cp_tiers())) then perform kasyno.fail('Wybierz monetę: 10, 100 albo 1000 ŻK'); end if;
  val := p_tier * 100;
  perform kasyno.validate_stake(val, 'coinpush');
  perform kasyno.take_bet(u.id, val, 'coinpush');
  insert into kasyno.cp_tables(user_id, tier) values (u.id, p_tier) on conflict do nothing;
  t := kasyno.cp_init(u.id, p_tier);
  fair := kasyno.fair_user(u.id);
  jx := kasyno.rand_int(1000);
  jr := kasyno.rand_int(1000000);
  sp := kasyno.rand_int(1000);
  ty := kasyno.rand_int(100);
  tx := kasyno.rand_int(1000);
  -- moneta spada tam, gdzie gracz celował
  aim := (greatest(0, least(1, coalesce(p_x, 0.5)))::double precision * 2 - 1) * 0.85;
  cx := greatest(-0.85, least(0.85, aim + (jx - 500)::double precision / 500 * 0.04));
  cid := t.next_id;
  t.px := t.px || cx; t.py := t.py || 0.16::double precision; t.pk := t.pk || 0; t.pid := t.pid || cid;
  t.next_id := t.next_id + 1;
  if sp < 18 and (select count(*) from unnest(t.pk) x where x > 0) < 3 then
    sk := case when ty < 40 then 1 when ty < 70 then 2 when ty < 90 then 3 else 4 end;
    spawn := jsonb_build_object('id', t.next_id, 'k', sk, 't', kasyno.cp_kind(sk), 'x', round(((tx - 500)::double precision / 500 * 0.35)::numeric, 4), 'y', 0.15);
    t.px := t.px || ((tx - 500)::double precision / 500 * 0.35); t.py := t.py || 0.15::double precision; t.pk := t.pk || sk; t.pid := t.pid || t.next_id;
    t.next_id := t.next_id + 1;
  end if;
  pr := array(select case when x = 0 then 0.11::double precision else 0.13::double precision end from unnest(t.pk) x);
  sim := kasyno.cp_sim(t.px, t.py, pr, t.pid);
  for i in 1..array_length(t.pid, 1) loop
    if sim.py[i] > 1.7 or abs(sim.px[i]) > 1 then
      outb := outb || jsonb_build_array(jsonb_build_array(t.pid[i], t.pk[i], round(sim.px[i]::numeric, 4), round(sim.py[i]::numeric, 4), case when sim.py[i] > 1.7 then 'f' else 's' end));
      if sim.py[i] > 1.7 then
        if t.pk[i] = 0 then k := k + 1;
        else
          fallen := fallen || jsonb_build_object('id', t.pid[i], 't', kasyno.cp_kind(t.pk[i]), 'mult', kasyno.cp_item_mult(kasyno.cp_kind(t.pk[i])),
            'win', kasyno.cp_item_mult(kasyno.cp_kind(t.pk[i])) * val);
          mult := mult + kasyno.cp_item_mult(kasyno.cp_kind(t.pk[i]));
        end if;
      else
        if t.pk[i] = 0 then nside := nside + 1; else lost := lost || jsonb_build_object('id', t.pid[i], 't', kasyno.cp_kind(t.pk[i])); end if;
      end if;
    else
      nx := nx || sim.px[i]; ny := ny || sim.py[i]; nk := nk || t.pk[i]; nid := nid || t.pid[i];
    end if;
  end loop;
  -- wspólny jackpot: 1% każdej monety do puli
  update kasyno.cp_jackpot set pool = pool + val / 100 where id = 1 returning cp_jackpot.pool into jpool;
  if jr < p_tier * 5 then
    jp := jpool;
    update kasyno.cp_jackpot set pool = start_pool, hits = hits + 1, last_user = u.id, last_amount = jp, last_at = now() where id = 1;
    perform kasyno.notify(u.id, 'coinpush', 'JACKPOT w Coin Pusherze!', 'Wygrałeś wspólny jackpot: ' || trim_scale(round(jp / 100.0, 2)) || ' ŻK.', '#/coinpush');
  end if;
  pay := k * val + mult * val + jp;
  update kasyno.cp_tables set px = nx, py = ny, pk = nk, pid = nid, next_id = t.next_id,
    coins = (select count(*) from unnest(nk) x where x = 0), drops = drops + 1, spent = spent + val, won = won + pay
  where user_id = u.id and tier = p_tier returning * into t;
  perform kasyno.pay_win(u.id, pay, 'coinpush');
  perform kasyno.record_bet(u.id, 'coinpush', val, pay, jsonb_build_object('tier', p_tier, 'coins', k, 'side', nside,
    'items', (select coalesce(jsonb_agg(f->'t'), '[]'::jsonb) from jsonb_array_elements(fallen) f), 'jackpot', case when jp > 0 then jp end));
  return jsonb_build_object(
    'drop', jsonb_build_object('id', cid, 'x', round(cx::numeric, 4), 'y', 0.16, 'aim', greatest(0, least(1, coalesce(p_x, 0.5))),
      'spawn', spawn, 'frames', sim.frames, 'out', outb, 'coins', k, 'side', nside, 'fallen', fallen, 'lost', lost,
      'jackpot', jp, 'payout', pay, 'bet', val, 'fair', fair),
    'table', kasyno.cp_table_json(t),
    'jackpot', jsonb_build_object('pool', (select j.pool from kasyno.cp_jackpot j where j.id = 1)),
    'user', kasyno.user_json(u.id));
end $$;

/** Admin: jackpot Coin Pushera – podgląd i ustawienie puli teraz oraz puli startowej po wygranej (kwoty w ŻK). */
create or replace function public.dk_admin_cp_jackpot(p_token text default null, p_pool numeric default null, p_start numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); j kasyno.cp_jackpot;
begin
  if p_pool is not null and (p_pool < 0 or p_pool > 10000000) then perform kasyno.fail('Pula musi być od 0 do 10 000 000 ŻK'); end if;
  if p_start is not null and (p_start < 0 or p_start > 10000000) then perform kasyno.fail('Pula startowa musi być od 0 do 10 000 000 ŻK'); end if;
  update kasyno.cp_jackpot set pool = coalesce(round(p_pool * 100)::bigint, pool), start_pool = coalesce(round(p_start * 100)::bigint, start_pool)
  where id = 1 returning * into j;
  return jsonb_build_object('pool', j.pool, 'start', j.start_pool, 'hits', j.hits, 'lastAmount', j.last_amount, 'lastAt', kasyno.ms(j.last_at),
    'lastUser', (select u.username from kasyno.users u where u.id = j.last_user),
    'fed', (select coalesce(sum(b.bet), 0) / 100 from kasyno.bets b where b.game = 'coinpush'),
    'paid', (select coalesce(sum((b.details->>'jackpot')::bigint), 0) from kasyno.bets b where b.game = 'coinpush' and b.details ? 'jackpot'));
end $$;

-- ─────────────── Blackjack przy stole ───────────────
-- 5 miejsc. Pierwszy zakład uruchamia 10 s odliczania, potem rozdanie. Gracze grają po kolei
-- (20 s na ruch, potem automatyczne „Stój”), krupier stoi na 17, BJ 3:2, wyniki przez 6 s.
create or replace function kasyno.mbj_finish(p_tid int) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.mbj_table; s kasyno.mbj_seats; dt int; dbj boolean; i int; hand text[]; hbet bigint;
        pt int; pbj boolean; res text; win bigint; r1 text; r2 text; w1 bigint; w2 bigint;
begin
  select * into t from kasyno.mbj_table where id = p_tid;
  -- krupier dobiera, jeśli jest jeszcze jakaś „żywa” ręka (nie fura i nie blackjack)
  if exists (select 1 from kasyno.mbj_seats where table_id = p_tid and bet is not null and (
       ((kasyno.bj_total(cards)).total <= 21 and not (cards2 is null and kasyno.bj_is_bj(cards)))
       or (cards2 is not null and (kasyno.bj_total(cards2)).total <= 21))) then
    while (kasyno.bj_total(t.dealer)).total < 17 loop
      t.dealer := t.dealer || t.shoe[cardinality(t.shoe)];
      t.shoe := trim_array(t.shoe, 1);
    end loop;
  end if;
  dt := (kasyno.bj_total(t.dealer)).total;
  dbj := kasyno.bj_is_bj(t.dealer);
  for s in select * from kasyno.mbj_seats where table_id = p_tid and bet is not null order by user_id loop
    r1 := null; r2 := null; w1 := 0; w2 := 0;
    for i in 1..(case when s.cards2 is null then 1 else 2 end) loop
      hand := case when i = 1 then s.cards else s.cards2 end;
      hbet := case when i = 1 then s.bet else s.bet2 end;
      pt := (kasyno.bj_total(hand)).total;
      pbj := s.cards2 is null and kasyno.bj_is_bj(hand);      -- po splicie 21 to nie blackjack
      win := 0;
      if pbj and dbj then res := 'push'; win := hbet;
      elsif pbj then res := 'blackjack'; win := floor(hbet * 2.5);
      elsif dbj then res := 'lose';
      elsif pt > 21 then res := 'bust';
      elsif dt > 21 or pt > dt then res := 'win'; win := hbet * 2;
      elsif pt = dt then res := 'push'; win := hbet;
      else res := 'lose';
      end if;
      if i = 1 then r1 := res; w1 := win; else r2 := res; w2 := win; end if;
    end loop;
    update kasyno.mbj_seats set result = r1, payout = w1 + w2, result2 = r2,
           payout2 = case when s.cards2 is null then null else w2 end, done = true, h1_done = true, done2 = true
    where table_id = p_tid and seat = s.seat;
    perform kasyno.pay_win(s.user_id, w1 + w2, 'live_blackjack');
    perform kasyno.record_bet(s.user_id, 'live_blackjack', s.bet + coalesce(s.bet2, 0), w1 + w2, jsonb_build_object(
      'fair', case when t.seed is not null then jsonb_build_object('seed', t.seed, 'hash', kasyno.sha256hex(t.seed), 'client', 'live_blackjack', 'nonce', t.round_no + 1) end,
      'dealer', to_jsonb(t.dealer), 'seat', s.seat,
      'hands', jsonb_build_array(jsonb_build_object('cards', to_jsonb(s.cards), 'bet', s.bet, 'result', r1))
               || case when s.cards2 is not null then jsonb_build_array(jsonb_build_object('cards', to_jsonb(s.cards2), 'bet', s.bet2, 'result', r2)) else '[]'::jsonb end));
  end loop;
  update kasyno.mbj_table set dealer = t.dealer, shoe = t.shoe, phase = 'results', turn_seat = null,
         deadline = now() + interval '6 seconds', round_no = round_no + 1, updated_at = now(),
         prev_seed = seed, prev_round = round_no + 1, seed = null
  where id = p_tid;
end $$;

create or replace function kasyno.mbj_next_turn(p_tid int) returns void
language plpgsql set search_path = '' as $$
declare nxt int;
begin
  select min(seat) into nxt from kasyno.mbj_seats where table_id = p_tid and not done and bet is not null;
  if nxt is null then
    perform kasyno.mbj_finish(p_tid);
  else
    update kasyno.mbj_table set phase = 'playing', turn_seat = nxt, deadline = now() + interval '20 seconds', updated_at = now()
    where id = p_tid;
  end if;
end $$;

create or replace function kasyno.mbj_deal(p_tid int) returns void
language plpgsql set search_path = '' as $$
declare v_shoe text[]; s record; c text[]; v_dealer text[] := '{}'; i int; t kasyno.mbj_table;
begin
  -- but z ziarna rozdania (ziarno gracza = "live_blackjack", nonce = numer rozdania)
  select * into t from kasyno.mbj_table where id = p_tid;
  if t.seed is null then t.seed := kasyno.new_seed(); update kasyno.mbj_table set seed = t.seed where id = p_tid; end if;
  perform kasyno.fair_start(t.seed, 'live_blackjack', t.round_no + 1);
  v_shoe := kasyno.bj_shoe();
  perform kasyno.fair_stop();
  for s in select seat from kasyno.mbj_seats where table_id = p_tid and bet is not null order by seat loop
    c := array[v_shoe[cardinality(v_shoe)], v_shoe[cardinality(v_shoe) - 1]];
    v_shoe := trim_array(v_shoe, 2);
    update kasyno.mbj_seats set cards = c, done = kasyno.bj_is_bj(c), h1_done = kasyno.bj_is_bj(c), doubled = false,
           cards2 = null, bet2 = null, doubled2 = false, done2 = false, active_hand = 1,
           result = null, payout = null, result2 = null, payout2 = null
    where table_id = p_tid and seat = s.seat;
  end loop;
  for i in 1..2 loop v_dealer := v_dealer || v_shoe[cardinality(v_shoe)]; v_shoe := trim_array(v_shoe, 1); end loop;
  update kasyno.mbj_table set shoe = v_shoe, dealer = v_dealer, updated_at = now() where id = p_tid;
  if kasyno.bj_is_bj(v_dealer) then
    update kasyno.mbj_seats set done = true, h1_done = true where table_id = p_tid and bet is not null;
  end if;
  perform kasyno.mbj_next_turn(p_tid);
end $$;

create or replace function kasyno.mbj_tick(p_tid int) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.mbj_table; i int;
begin
  for i in 1..30 loop
    select * into t from kasyno.mbj_table where id = p_tid;
    if t.phase = 'betting' and now() >= t.deadline then
      if exists (select 1 from kasyno.mbj_seats where table_id = p_tid and bet is not null) then
        perform kasyno.mbj_deal(p_tid);
      else
        update kasyno.mbj_table set phase = 'waiting', deadline = null where id = p_tid;
      end if;
    elsif t.phase = 'playing' and now() >= t.deadline then
      update kasyno.mbj_seats set done = true where table_id = p_tid and seat = t.turn_seat;   -- czas minął: „Stój”
      perform kasyno.mbj_next_turn(p_tid);
    elsif t.phase = 'results' and now() >= t.deadline then
      update kasyno.mbj_seats set bet = null, cards = '{}', doubled = false, done = false, h1_done = false, result = null, payout = null,
             cards2 = null, bet2 = null, doubled2 = false, done2 = false, result2 = null, payout2 = null, active_hand = 1
      where table_id = p_tid;
      update kasyno.mbj_table set phase = 'waiting', dealer = '{}', shoe = '{}', turn_seat = null, deadline = null where id = p_tid;
    else
      exit;
    end if;
  end loop;
  -- gracze bez zakładu, którzy zamknęli stronę (brak aktywności 90 s), zwalniają miejsce
  delete from kasyno.mbj_seats where table_id = p_tid and bet is null and last_seen < now() - interval '90 seconds';
end $$;

create or replace function public.dk_mbj_state(p_token text default null, p_table int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t kasyno.mbj_table; uid bigint; hidden boolean; my kasyno.mbj_seats; acts jsonb := '[]'; hand text[]; dbl boolean;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  select * into t from kasyno.mbj_table where id = p_table;
  if not found then perform kasyno.fail('Nie ma takiego stołu'); end if;
  uid := kasyno.session_uid(p_token);
  hidden := t.phase = 'playing';
  select * into my from kasyno.mbj_seats where table_id = p_table and user_id = uid;
  if my.seat is not null then
    update kasyno.mbj_seats set last_seen = now() where table_id = p_table and seat = my.seat;
  end if;
  if t.phase = 'playing' and my.seat is not null and my.bet is not null and my.seat = t.turn_seat then
    acts := '["hit","stand"]';
    hand := case when my.active_hand = 2 then my.cards2 else my.cards end;
    dbl := case when my.active_hand = 2 then my.doubled2 else my.doubled end;
    if cardinality(hand) = 2 and not dbl then acts := acts || '["double"]'; end if;
    if my.cards2 is null and cardinality(my.cards) = 2
       and kasyno.bj_card_value(my.cards[1]) = kasyno.bj_card_value(my.cards[2]) then
      acts := acts || '["split"]';
    end if;
  end if;
  return jsonb_build_object(
    'now', kasyno.now_ms(), 'table', p_table, 'phase', t.phase, 'roundNo', t.round_no,
    'fair', jsonb_build_object('round', t.round_no + 1, 'hash', case when t.seed is not null then kasyno.sha256hex(t.seed) end,
      'prev', case when t.prev_seed is not null then jsonb_build_object('round', t.prev_round, 'seed', t.prev_seed, 'hash', kasyno.sha256hex(t.prev_seed)) end),
    'deadline', kasyno.ms(t.deadline), 'turnSeat', t.turn_seat, 'maxSeats', 5, 'mySeat', my.seat, 'myBet', my.bet,
    'dealer', jsonb_build_object(
      'cards', case when hidden and cardinality(t.dealer) > 0 then jsonb_build_array(t.dealer[1], '??') else to_jsonb(t.dealer) end,
      'total', case when cardinality(t.dealer) = 0 then 0 when hidden then (kasyno.bj_total(t.dealer[1:1])).total else (kasyno.bj_total(t.dealer)).total end),
    'seats', coalesce((select jsonb_agg(x order by x.seat) from (
        select s.seat, kasyno.nick(uid, u.username) username, (s.user_id = uid) mine, s.bet, s.payout, s.done, s.active_hand "activeHand",
               (s.bet is not null) "hasBet",
               case when s.bet is null then '[]'::jsonb else jsonb_build_array(
                 jsonb_build_object('cards', to_jsonb(s.cards), 'total', (kasyno.bj_total(s.cards)).total, 'soft', (kasyno.bj_total(s.cards)).soft,
                                    'bet', s.bet, 'doubled', s.doubled, 'done', s.h1_done or s.done, 'result', s.result,
                                    'payout', case when s.cards2 is null then s.payout else s.payout - coalesce(s.payout2, 0) end))
               || case when s.cards2 is not null then jsonb_build_array(
                 jsonb_build_object('cards', to_jsonb(s.cards2), 'total', (kasyno.bj_total(s.cards2)).total, 'soft', (kasyno.bj_total(s.cards2)).soft,
                                    'bet', s.bet2, 'doubled', s.doubled2, 'done', s.done2 or s.done, 'result', s.result2, 'payout', s.payout2))
                  else '[]'::jsonb end end hands
        from kasyno.mbj_seats s join kasyno.users u on u.id = s.user_id where s.table_id = p_table) x), '[]'::jsonb),
    'actions', acts,
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Zajęcie miejsca przy stole (bez zakładu). Można usiąść w każdej chwili – zagrasz od następnego rozdania. */
create or replace function public.dk_mbj_sit(p_token text default null, p_table int default 1, p_seat int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; free int;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  if not exists (select 1 from kasyno.mbj_table where id = p_table) then perform kasyno.fail('Nie ma takiego stołu'); end if;
  u := kasyno.auth(p_token);
  if exists (select 1 from kasyno.mbj_seats where table_id = p_table and user_id = u.id) then
    perform kasyno.fail('Już siedzisz przy tym stole');
  end if;
  if p_seat is not null then
    if p_seat < 1 or p_seat > 5 then perform kasyno.fail('Nie ma takiego miejsca'); end if;
    if exists (select 1 from kasyno.mbj_seats where table_id = p_table and seat = p_seat) then
      perform kasyno.fail('To miejsce jest już zajęte – wybierz inne');
    end if;
    free := p_seat;
  else
    select min(g) into free from generate_series(1, 5) g
    where not exists (select 1 from kasyno.mbj_seats where table_id = p_table and seat = g);
    if free is null then perform kasyno.fail('Stół jest pełny'); end if;
  end if;
  insert into kasyno.mbj_seats(table_id, seat, user_id, bet) values (p_table, free, u.id, null);
  return public.dk_mbj_state(p_token, p_table);
end $$;

/** Zakład gracza, który już siedzi przy stole. Pierwszy zakład uruchamia 10 s odliczania. */
create or replace function public.dk_mbj_bet(p_token text default null, p_amount numeric default null, p_table int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t kasyno.mbj_table; u kasyno.users; v_bet bigint := kasyno.cents(p_amount); s kasyno.mbj_seats;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  select * into t from kasyno.mbj_table where id = p_table;
  if not found then perform kasyno.fail('Nie ma takiego stołu'); end if;
  u := kasyno.auth(p_token);
  select * into s from kasyno.mbj_seats where table_id = p_table and user_id = u.id;
  if not found then perform kasyno.fail('Najpierw zajmij miejsce przy stole'); end if;
  if t.phase not in ('waiting', 'betting') then perform kasyno.fail('Rozdanie trwa – postawisz w następnym'); end if;
  if s.bet is not null then perform kasyno.fail('Zakład na to rozdanie już postawiony'); end if;
  perform kasyno.validate_stake(v_bet, 'live_blackjack');
  update kasyno.mbj_seats set bet = v_bet, bet_tok = kasyno.take_bet(u.id, v_bet, 'live_blackjack'), done = false, last_seen = now()
  where table_id = p_table and seat = s.seat;
  if t.phase = 'waiting' then
    update kasyno.mbj_table set phase = 'betting', deadline = now() + interval '10 seconds', updated_at = now(),
           seed = coalesce(seed, kasyno.new_seed()) where id = p_table;
  end if;
  return public.dk_mbj_state(p_token, p_table);
end $$;

/** Wycofanie zakładu przed rozdaniem (miejsce zostaje). */
create or replace function public.dk_mbj_cancel(p_token text default null, p_table int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t kasyno.mbj_table; u kasyno.users; s kasyno.mbj_seats;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  select * into t from kasyno.mbj_table where id = p_table;
  if t.phase not in ('waiting', 'betting') then perform kasyno.fail('Rozdanie już trwa – nie można wycofać zakładu'); end if;
  u := kasyno.auth(p_token);
  select * into s from kasyno.mbj_seats where table_id = p_table and user_id = u.id;
  if not found or s.bet is null then perform kasyno.fail('Nie masz zakładu do wycofania'); end if;
  update kasyno.mbj_seats set bet = null, bet_tok = 0 where table_id = p_table and seat = s.seat;
  perform kasyno.refund(u.id, s.bet, 'live_blackjack', s.bet_tok);
  if not exists (select 1 from kasyno.mbj_seats where table_id = p_table and bet is not null) then
    update kasyno.mbj_table set phase = 'waiting', deadline = null where id = p_table;
  end if;
  return public.dk_mbj_state(p_token, p_table);
end $$;

/** Wstanie od stołu. Zakład przed rozdaniem wraca na konto; w trakcie rozdania trzeba je dokończyć. */
create or replace function public.dk_mbj_leave(p_token text default null, p_table int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t kasyno.mbj_table; u kasyno.users; s kasyno.mbj_seats;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  select * into t from kasyno.mbj_table where id = p_table;
  u := kasyno.auth(p_token);
  select * into s from kasyno.mbj_seats where table_id = p_table and user_id = u.id;
  if not found then perform kasyno.fail('Nie siedzisz przy stole'); end if;
  if s.bet is not null and t.phase = 'playing' then perform kasyno.fail('Dokończ rozdanie, zanim wstaniesz od stołu'); end if;
  if s.bet is not null and t.phase in ('waiting', 'betting') then perform kasyno.refund(u.id, s.bet, 'live_blackjack', s.bet_tok); end if;
  delete from kasyno.mbj_seats where table_id = p_table and seat = s.seat;
  if t.phase = 'betting' and not exists (select 1 from kasyno.mbj_seats where table_id = p_table and bet is not null) then
    update kasyno.mbj_table set phase = 'waiting', deadline = null where id = p_table;
  end if;
  return public.dk_mbj_state(p_token, p_table);
end $$;

create or replace function public.dk_mbj_action(p_token text default null, p_action text default null, p_table int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t kasyno.mbj_table; u kasyno.users; s kasyno.mbj_seats; card text; h int; hand text[]; dbl boolean; can_split boolean;
begin
  perform kasyno.mp_lock();
  perform kasyno.mbj_tick(p_table);
  select * into t from kasyno.mbj_table where id = p_table;
  u := kasyno.auth(p_token);
  if t.phase <> 'playing' then perform kasyno.fail('Teraz nie można wykonać ruchu'); end if;
  select * into s from kasyno.mbj_seats where table_id = p_table and user_id = u.id;
  if not found or s.bet is null then perform kasyno.fail('Nie grasz w tym rozdaniu'); end if;
  if s.seat <> t.turn_seat then perform kasyno.fail('Poczekaj na swoją kolej'); end if;
  h := coalesce(s.active_hand, 1);
  hand := case when h = 2 then s.cards2 else s.cards end;
  dbl := case when h = 2 then s.doubled2 else s.doubled end;
  can_split := s.cards2 is null and cardinality(s.cards) = 2 and kasyno.bj_card_value(s.cards[1]) = kasyno.bj_card_value(s.cards[2]);
  if p_action is null or p_action not in ('hit', 'stand', 'double', 'split')
     or (p_action = 'double' and (cardinality(hand) <> 2 or dbl))
     or (p_action = 'split' and not can_split) then
    perform kasyno.fail('Ta akcja nie jest teraz dostępna');
  end if;

  if p_action = 'split' then
    perform kasyno.take_bet(u.id, s.bet, 'live_blackjack');
    s.cards2 := s.cards[2:2]; s.cards := s.cards[1:1];
    s.bet2 := s.bet; s.doubled2 := false; s.h1_done := false; s.done2 := false; s.active_hand := 1;
    s.cards := s.cards || t.shoe[cardinality(t.shoe)]; t.shoe := trim_array(t.shoe, 1);
    s.cards2 := s.cards2 || t.shoe[cardinality(t.shoe)]; t.shoe := trim_array(t.shoe, 1);
    if (kasyno.bj_total(s.cards)).total = 21 then s.h1_done := true; end if;
    if (kasyno.bj_total(s.cards2)).total = 21 then s.done2 := true; end if;
  else
    if p_action in ('hit', 'double') then
      card := t.shoe[cardinality(t.shoe)]; t.shoe := trim_array(t.shoe, 1);
    end if;
    if h = 1 then
      if card is not null then s.cards := s.cards || card; end if;
      if p_action = 'double' then perform kasyno.take_bet(u.id, s.bet, 'live_blackjack'); s.bet := s.bet * 2; s.doubled := true; end if;
      if p_action in ('stand', 'double') or (kasyno.bj_total(s.cards)).total >= 21 then s.h1_done := true; end if;
    else
      if card is not null then s.cards2 := s.cards2 || card; end if;
      if p_action = 'double' then perform kasyno.take_bet(u.id, s.bet2, 'live_blackjack'); s.bet2 := s.bet2 * 2; s.doubled2 := true; end if;
      if p_action in ('stand', 'double') or (kasyno.bj_total(s.cards2)).total >= 21 then s.done2 := true; end if;
    end if;
  end if;

  if s.h1_done and s.cards2 is not null and not s.done2 then s.active_hand := 2; end if;   -- druga ręka
  s.done := s.h1_done and (s.cards2 is null or s.done2);
  update kasyno.mbj_table set shoe = t.shoe where id = p_table;
  update kasyno.mbj_seats set cards = s.cards, bet = s.bet, doubled = s.doubled, h1_done = s.h1_done,
         cards2 = s.cards2, bet2 = s.bet2, doubled2 = s.doubled2, done2 = s.done2, active_hand = s.active_hand, done = s.done
  where table_id = p_table and seat = s.seat;
  if s.done then
    perform kasyno.mbj_next_turn(p_table);
  else
    update kasyno.mbj_table set deadline = now() + interval '20 seconds' where id = p_table;
  end if;
  return public.dk_mbj_state(p_token, p_table);
end $$;

-- ═══════════════════════════ KODY PROMOCYJNE ═══════════════════════════
create or replace function kasyno.norm_code(p text) returns text
language sql immutable set search_path = '' as $$ select upper(btrim(coalesce(p, ''))) $$;

/** Gracz wpisuje kod. Błędny kod zwraca {error} (bez wyjątku), żeby licznik prób się zapisał. */
create or replace function public.dk_redeem_code(p_token text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); c kasyno.promo_codes; code text := kasyno.norm_code(p_code); exists_code boolean;
begin
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  if u.code_fails >= 10 and u.code_fail_at > now() - interval '10 minutes' then
    return jsonb_build_object('error', 'Za dużo błędnych kodów. Spróbuj ponownie za kilka minut.');
  end if;
  if code = '' then perform kasyno.fail('Wpisz kod'); end if;
  select * into c from kasyno.promo_codes where promo_codes.code = kasyno.norm_code(p_code) for update;
  exists_code := found;
  if not exists_code or not c.active then
    update kasyno.users set
      code_fails = case when code_fail_at > now() - interval '10 minutes' then code_fails + 1 else 1 end,
      code_fail_at = now()
    where id = u.id;
    return jsonb_build_object('error', case when exists_code then 'Ten kod jest nieaktywny' else 'Nie ma takiego kodu' end);
  end if;
  if c.expires_at is not null and c.expires_at < now() then perform kasyno.fail('Ten kod już wygasł'); end if;
  if c.max_uses is not null and c.uses >= c.max_uses then perform kasyno.fail('Ten kod został już wykorzystany maksymalną liczbę razy'); end if;
  if exists (select 1 from kasyno.promo_redemptions r where r.code = c.code and r.user_id = u.id) then
    perform kasyno.fail('Ten kod został już przez Ciebie użyty');
  end if;
  insert into kasyno.promo_redemptions(code, user_id, amount) values (c.code, u.id, c.amount);
  update kasyno.promo_codes set uses = uses + 1 where promo_codes.code = c.code;
  update kasyno.users set code_fails = 0 where id = u.id;
  perform kasyno.adjust(u.id, c.amount, 'code', 'Kod promocyjny ' || c.code, null);
  return jsonb_build_object('ok', true, 'code', c.code, 'amount', c.amount, 'user', kasyno.user_json(u.id));
end $$;

create or replace function public.dk_admin_codes(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('codes', coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select c.code, c.amount, c.max_uses, c.uses, kasyno.ms(c.expires_at) expires_at, c.active, c.note, c.hidden_spot,
           kasyno.ms(c.created_at) created_at,
           coalesce((select jsonb_agg(jsonb_build_object('username', u.username, 'at', kasyno.ms(r.created_at)) order by r.created_at desc)
                     from kasyno.promo_redemptions r join kasyno.users u on u.id = r.user_id where r.code = c.code), '[]'::jsonb) used_by
    from kasyno.promo_codes c) x), '[]'::jsonb));
end $$;

/** Dodanie lub zmiana kodu (kwota w ŻK, limit użyć – null = bez limitu, data wygaśnięcia – null = bezterminowo). */
create or replace function public.dk_admin_code_save(p_token text default null, p_code text default null, p_amount numeric default null,
  p_max_uses int default null, p_expires_at timestamptz default null, p_active boolean default true, p_note text default null,
  p_hidden_spot text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); code text := kasyno.norm_code(p_code); amt bigint := kasyno.cents(p_amount);
  spot text := nullif(btrim(coalesce(p_hidden_spot, '')), '');
begin
  if spot is not null and spot !~ '^(footer|sidebar|page:[a-z_]{0,30})$' then perform kasyno.fail('Nieprawidłowe miejsce ukrycia kodu'); end if;
  if code !~ '^[A-Z0-9_-]{3,32}$' then perform kasyno.fail('Kod: 3–32 znaki – litery A–Z, cyfry, _ lub -'); end if;
  if amt <= 0 then perform kasyno.fail('Kwota kodu musi być większa od zera'); end if;
  if p_max_uses is not null and p_max_uses < 1 then perform kasyno.fail('Limit użyć musi być co najmniej 1 (puste = bez limitu)'); end if;
  insert into kasyno.promo_codes(code, amount, max_uses, expires_at, active, note, created_by, hidden_spot)
  values (code, amt, p_max_uses, p_expires_at, coalesce(p_active, true), nullif(left(coalesce(p_note, ''), 200), ''), a.id, spot)
  on conflict on constraint promo_codes_pkey do update set amount = excluded.amount, max_uses = excluded.max_uses,
    expires_at = excluded.expires_at, active = excluded.active, note = excluded.note, hidden_spot = excluded.hidden_spot;
  return public.dk_admin_codes(p_token);
end $$;

/** Gdzie na stronie są ukryte kody, których ten gracz jeszcze nie zgarnął (bez treści kodu – ten pokazuje się dopiero po znalezieniu). */
create or replace function public.dk_hidden_codes(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token);
begin
  return jsonb_build_object('spots', coalesce((select jsonb_agg(jsonb_build_object('spot', c.hidden_spot, 'seed', abs(hashtext(c.code)) % 100000)) from kasyno.promo_codes c
    where c.hidden_spot is not null and c.active and (c.expires_at is null or c.expires_at > now())
      and (c.max_uses is null or c.uses < c.max_uses)
      and not exists (select 1 from kasyno.promo_redemptions r where r.code = c.code and r.user_id = uid)), '[]'::jsonb));
end $$;

/** Gracz kliknął ukryty kod w danym miejscu – kod jest od razu realizowany. */
create or replace function public.dk_hidden_claim(p_token text default null, p_spot text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); code text;
begin
  select c.code into code from kasyno.promo_codes c
  where c.hidden_spot = p_spot and c.active and (c.expires_at is null or c.expires_at > now())
    and (c.max_uses is null or c.uses < c.max_uses)
    and not exists (select 1 from kasyno.promo_redemptions r where r.code = c.code and r.user_id = u.id)
  order by c.created_at limit 1;
  if code is null then perform kasyno.fail('Ktoś był szybszy – tego kodu już tu nie ma'); end if;
  perform kasyno.ach_grant(u.id, 'hidden_key');
  return public.dk_redeem_code(p_token, code) || '{"hidden":true}'::jsonb;
end $$;

create or replace function public.dk_admin_code_delete(p_token text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  delete from kasyno.promo_codes where code = kasyno.norm_code(p_code);
  if not found then perform kasyno.fail('Nie ma takiego kodu'); end if;
  return public.dk_admin_codes(p_token);
end $$;

-- ═══════════════════════════ API: panel administratora ═══════════════════════════
create or replace function public.dk_admin_stats(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); r jsonb;
begin
  select jsonb_build_object(
    'users', (select count(*) from kasyno.users),
    'online', (select count(*) from kasyno.users where last_seen > now() - interval '5 minutes'),
    'totalBalance', (select coalesce(sum(balance), 0) from kasyno.users),
    'totalWagered', coalesce(sum(bet), 0),
    'totalPaid', coalesce(sum(payout), 0),
    'houseProfit', coalesce(sum(bet) - sum(payout), 0),
    'rounds', count(*),
    'minted', (select coalesce(sum(amount), 0) from kasyno.transactions where type in ('admin', 'start', 'bonus', 'code', 'ad', 'achievement')),
    'perGame', coalesce((select jsonb_agg(g) from (
        select game, count(*) rounds, sum(bet) bet, sum(payout) payout from kasyno.bets group by game order by count(*) desc) g), '[]'::jsonb))
  into r from kasyno.bets;
  return r;
end $$;

create or replace function public.dk_admin_users(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('users', coalesce((select jsonb_agg(r order by r.id) from (
    select u.id, u.username, u.avatar_v av, u.is_admin, u.is_blocked, u.is_approved, u.balance, u.wagered, u.won,
           kasyno.ms(u.created_at) created_at, kasyno.ms(u.last_seen) last_seen,
           (select l1.ip from kasyno.access_log l1 where l1.user_id = u.id and l1.ip is not null order by l1.id desc limit 1) last_ip,
           (select count(distinct l1.device) from kasyno.access_log l1 where l1.user_id = u.id) devices,
           (select coalesce(jsonb_agg(distinct o.username), '[]'::jsonb)
              from kasyno.access_log l1 join kasyno.access_log l2 on l2.device = l1.device and l2.user_id <> l1.user_id
              join kasyno.users o on o.id = l2.user_id
             where l1.user_id = u.id and l1.device is not null) same_device,
           (select coalesce(jsonb_agg(distinct o.username), '[]'::jsonb)
              from kasyno.access_log l1 join kasyno.access_log l2 on l2.ip = l1.ip and l2.user_id <> l1.user_id
              join kasyno.users o on o.id = l2.user_id
             where l1.user_id = u.id and l1.ip is not null) same_ip,
           (select count(*) from kasyno.bets b where b.user_id = u.id) rounds,
           (select coalesce(sum(b.payout - b.bet), 0) from kasyno.bets b where b.user_id = u.id) profit,
           coalesce((select jsonb_object_agg(t.game, t.amount) from kasyno.game_tokens t where t.user_id = u.id and t.amount > 0), '{}'::jsonb) tokens
    from kasyno.users u) r), '[]'::jsonb));
end $$;

create or replace function public.dk_admin_balance(p_token text default null, p_user_id bigint default null, p_mode text default 'add', p_amount numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); amt bigint := kasyno.cents(p_amount); cur bigint; delta bigint;
        note text := nullif(left(coalesce(p_note, ''), 200), '');
begin
  select balance into cur from kasyno.users where id = p_user_id for update;
  if not found then perform kasyno.fail('Nie ma takiego użytkownika'); end if;
  if p_mode = 'set' then
    if amt < 0 then perform kasyno.fail('Saldo nie może być ujemne'); end if;
    delta := amt - cur;
    note := coalesce(note, 'Ustawienie salda przez admina');
  else
    delta := amt;
  end if;
  if delta <> 0 then
    perform kasyno.adjust(p_user_id, delta, 'admin', note, a.id);
    perform kasyno.notify(p_user_id, 'balance', case when delta > 0 then '💰 Admin dodał Ci ' || trim_scale(round(delta / 100.0, 2)) || ' ŻK'
                                                    else 'Admin zmienił Twoje saldo o ' || trim_scale(round(delta / 100.0, 2)) || ' ŻK' end,
                          case when p_note is not null and btrim(p_note) <> '' then left(p_note, 200) end, null);
  end if;
  return jsonb_build_object('ok', true, 'balance', (select balance from kasyno.users where id = p_user_id));
end $$;

create or replace function public.dk_admin_flags(p_token text default null, p_user_id bigint default null, p_is_admin boolean default null, p_is_blocked boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  if not exists (select 1 from kasyno.users where id = p_user_id) then perform kasyno.fail('Nie ma takiego użytkownika'); end if;
  if p_user_id = a.id and (p_is_admin = false or p_is_blocked = true) then
    perform kasyno.fail('Nie możesz odebrać uprawnień ani zablokować samego siebie');
  end if;
  if p_is_admin is not null then update kasyno.users set is_admin = p_is_admin where id = p_user_id; end if;
  if p_is_blocked is not null then
    update kasyno.users set is_blocked = p_is_blocked where id = p_user_id;
    if p_is_blocked then delete from kasyno.sessions where user_id = p_user_id; end if;
  end if;
  return '{"ok":true}';
end $$;

create or replace function public.dk_admin_password(p_token text default null, p_user_id bigint default null, p_password text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  update kasyno.users set pass_hash = kasyno.hash_password(kasyno.check_password(p_password)), failed_logins = 0 where id = p_user_id;
  if not found then perform kasyno.fail('Nie ma takiego użytkownika'); end if;
  delete from kasyno.sessions where user_id = p_user_id and token <> p_token;
  return '{"ok":true}';
end $$;

create or replace function public.dk_admin_create_user(p_token text default null, p_username text default null, p_password text default null, p_is_admin boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('ok', true, 'id', kasyno.create_user(p_username, p_password, coalesce(p_is_admin, false), true));
end $$;

/** Akceptacja (żetony powitalne) albo odrzucenie (usunięcie) nowego konta. */
create or replace function public.dk_admin_approve(p_token text default null, p_user_id bigint default null, p_approve boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); t kasyno.users;
begin
  select * into t from kasyno.users where id = p_user_id for update;
  if not found then perform kasyno.fail('Nie ma takiego użytkownika'); end if;
  if p_approve then
    update kasyno.users set is_approved = true where id = t.id;
    perform kasyno.grant_start(t.id);
  else
    if t.id = a.id or t.is_admin then perform kasyno.fail('Nie można usunąć konta administratora'); end if;
    if exists (select 1 from kasyno.bets where user_id = t.id) then
      perform kasyno.fail('To konto już grało – zamiast usuwać, zablokuj je');
    end if;
    delete from kasyno.users where id = t.id;
  end if;
  return '{"ok":true}';
end $$;

/** Trwałe usunięcie konta razem z historią (nie dotyczy administratorów ani własnego konta). */
create or replace function public.dk_admin_delete_user(p_token text default null, p_user_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); t kasyno.users;
begin
  select * into t from kasyno.users where id = p_user_id for update;
  if not found then perform kasyno.fail('Nie ma takiego użytkownika'); end if;
  if t.id = a.id then perform kasyno.fail('Nie możesz usunąć własnego konta'); end if;
  if t.is_admin then perform kasyno.fail('Najpierw odbierz temu kontu uprawnienia administratora'); end if;
  delete from kasyno.users where id = t.id;
  return jsonb_build_object('ok', true, 'username', t.username);
end $$;

create or replace function public.dk_admin_access(p_token text default null, p_user_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('access', coalesce((select jsonb_agg(r) from (
    select l.kind, l.ip, l.device, kasyno.ms(l.created_at) created_at,
           (select coalesce(jsonb_agg(distinct o.username), '[]'::jsonb) from kasyno.access_log x
              join kasyno.users o on o.id = x.user_id
             where x.user_id <> l.user_id and ((l.device is not null and x.device = l.device) or (l.ip is not null and x.ip = l.ip))) others
    from kasyno.access_log l where l.user_id = p_user_id order by l.id desc limit 30) r), '[]'::jsonb));
end $$;

create or replace function public.dk_admin_transactions(p_token text default null, p_user_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('transactions', coalesce((select jsonb_agg(r) from (
    select t.id, t.user_id, t.type, t.amount, t.balance_after, t.game, t.note, kasyno.ms(t.created_at) created_at,
           u.username, ad.username admin_name
    from kasyno.transactions t join kasyno.users u on u.id = t.user_id left join kasyno.users ad on ad.id = t.admin_id
    where p_user_id is null or t.user_id = p_user_id
    order by t.id desc limit 200) r), '[]'::jsonb));
end $$;

create or replace function public.dk_admin_bets(p_token text default null, p_user_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('bets', coalesce((select jsonb_agg(r) from (
    select b.id, b.game, b.bet, b.payout, b.details, kasyno.ms(b.created_at) created_at, u.username
    from kasyno.bets b join kasyno.users u on u.id = b.user_id
    where p_user_id is null or b.user_id = p_user_id
    order by b.id desc limit 200) r), '[]'::jsonb));
end $$;

/** Rozliczenie graczy: wynik w każdej grze i skąd gracz ma żetony (admin, bonusy, kody, kredyty). */
create or replace function public.dk_admin_ledger(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  return jsonb_build_object('players', coalesce((select jsonb_agg(x order by lower(x.username)) from (
    select u.id, u.username, u.avatar_v av, u.balance, u.is_blocked blocked, u.is_admin admin, kasyno.ms(u.created_at) created_at,
      coalesce((select jsonb_object_agg(g.game, jsonb_build_object('rounds', g.rounds, 'bet', g.bet, 'payout', g.payout,
                  'best', g.best, 'worst', g.worst, 'last', g.last))
        from (select b.game, count(*) rounds, sum(b.bet)::bigint bet, sum(b.payout)::bigint payout, max(b.payout - b.bet)::bigint best,
                     min(b.payout - b.bet)::bigint worst, kasyno.ms(max(b.created_at)) last
              from kasyno.bets b where b.user_id = u.id group by b.game) g), '{}'::jsonb) games,
      (select jsonb_build_object(
         'adminIn',   coalesce(sum(t.amount) filter (where t.type = 'admin' and t.amount > 0), 0),
         'adminOut',  coalesce(-sum(t.amount) filter (where t.type = 'admin' and t.amount < 0), 0),
         'tokens',    coalesce(sum(t.amount) filter (where t.type = 'tokens'), 0),
         'start',     coalesce(sum(t.amount) filter (where t.type = 'start'), 0),
         'bonus',     coalesce(sum(t.amount) filter (where t.type = 'bonus' and coalesce(t.note, '') not like 'Wyzwanie%'), 0),
         'challenge', coalesce(sum(t.amount) filter (where t.type = 'bonus' and t.note like 'Wyzwanie%'), 0),
         'code',      coalesce(sum(t.amount) filter (where t.type = 'code'), 0),
         'loan',      coalesce(sum(t.amount) filter (where t.type = 'loan'), 0),
         'repay',     coalesce(-sum(t.amount) filter (where t.type = 'repay'), 0))
       from kasyno.transactions t where t.user_id = u.id and t.type not in ('bet', 'win', 'refund')) money
    from kasyno.users u) x), '[]'::jsonb));
end $$;

/** Pełna historia gier gracza (po 100, od najnowszych), opcjonalnie tylko jedna gra. */
create or replace function public.dk_admin_player_bets(p_token text default null, p_user_id bigint default null, p_game text default null, p_before bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); r jsonb;
begin
  select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into r from (
    select b.id, b.game, b.bet, b.payout, b.details, kasyno.ms(b.created_at) created_at
    from kasyno.bets b
    where b.user_id = p_user_id and (nullif(p_game, '') is null or b.game = p_game) and (p_before is null or b.id < p_before)
    order by b.id desc limit 101) x;
  return jsonb_build_object('bets', coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(r) e limit 100) z), '[]'::jsonb),
                            'more', jsonb_array_length(r) > 100);
end $$;

/** Wszystkie wpłaty i korekty salda gracza (admin, bonusy, kody, kredyty, żetony specjalne) – po 100. */
create or replace function public.dk_admin_player_tx(p_token text default null, p_user_id bigint default null, p_before bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); r jsonb;
begin
  select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into r from (
    select t.id, t.type, t.amount, t.balance_after, t.game, t.note, kasyno.ms(t.created_at) created_at, ad.username admin_name
    from kasyno.transactions t left join kasyno.users ad on ad.id = t.admin_id
    where t.user_id = p_user_id and t.type not in ('bet', 'win') and (p_before is null or t.id < p_before)
    order by t.id desc limit 101) x;
  return jsonb_build_object('transactions', coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(r) e limit 100) z), '[]'::jsonb),
                            'more', jsonb_array_length(r) > 100);
end $$;

/** Włączenie / wyłączenie gry jednym kliknięciem. */
create or replace function public.dk_admin_game_toggle(p_token text default null, p_game text default null, p_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); cur jsonb := coalesce(kasyno.settings_all()->'disabledGames', '[]'::jsonb);
begin
  if not kasyno.game_names() ? coalesce(p_game, '') then perform kasyno.fail('Nieznana gra'); end if;
  cur := coalesce((select jsonb_agg(t.x order by t.x) from (
    select x from jsonb_array_elements_text(cur) x where x <> p_game
    union select p_game where not coalesce(p_enabled, true)) t(x)), '[]'::jsonb);
  insert into kasyno.settings values ('disabledGames', cur) on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('disabledGames', cur);
end $$;

create or replace function public.dk_admin_settings(p_token text default null, p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); k text; v jsonb; n numeric; s jsonb;
        gk text; gv jsonb; mn numeric; mx numeric; newgl jsonb; lim record;
begin
  if p_settings is not null then
    for k, v in select * from jsonb_each(p_settings) loop
      if k in ('registrationOpen', 'requireApproval', 'loansEnabled', 'adsEnabled', 'adsTest', 'adsRewardEnabled') then
        insert into kasyno.settings values (k, to_jsonb(coalesce((v #>> '{}')::boolean, false)))
        on conflict (key) do update set value = excluded.value;
      elsif k = 'challengePrizes' then
        if jsonb_typeof(v) <> 'object' then perform kasyno.fail('Nieprawidłowe nagrody wyzwań'); end if;
        newgl := '{}';
        for gk in select value->>'kind' from jsonb_array_elements(kasyno.challenge_kinds()) loop
          -- [1., 2., 3. miejsce]; sama liczba = nagroda tylko za 1. miejsce
          newgl := newgl || jsonb_build_object(gk, (select jsonb_agg(z.n order by z.i) from (
            select i, round(coalesce(nullif(case when jsonb_typeof(v->gk) = 'array' then v->gk->>(i - 1) when i = 1 then v->>gk end, '')::numeric, 0), 2) n
            from generate_series(1, 3) i) z));
          if exists (select 1 from jsonb_array_elements_text(newgl->gk) x where x::numeric < 0 or x::numeric > 1000000) then
            perform kasyno.fail('Nagroda wyzwania: od 0 do 1 000 000 ŻK');
          end if;
        end loop;
        insert into kasyno.settings values (k, newgl) on conflict (key) do update set value = excluded.value;
      elsif k = 'adsClient' then
        if coalesce(v #>> '{}', '') !~ '^(ca-pub-[0-9]{10,20})?$' then
          perform kasyno.fail('Identyfikator wydawcy AdSense wygląda tak: ca-pub-1234567890123456');
        end if;
        insert into kasyno.settings values (k, to_jsonb(coalesce(v #>> '{}', ''))) on conflict (key) do update set value = excluded.value;
      elsif k = 'adsSlot' then
        if coalesce(v #>> '{}', '') !~ '^([0-9]{5,20})?$' then perform kasyno.fail('Identyfikator jednostki reklamowej to same cyfry (np. 1234567890)'); end if;
        insert into kasyno.settings values (k, to_jsonb(coalesce(v #>> '{}', ''))) on conflict (key) do update set value = excluded.value;
      elsif k in ('adsReward', 'adsRewardDaily', 'adsRewardGap') then
        n := round((v #>> '{}')::numeric, case when k = 'adsReward' then 2 else 0 end);
        mx := case k when 'adsReward' then 100000 when 'adsRewardDaily' then 50 else 1440 end;
        if n is null or n < 0 or n > mx then
          perform kasyno.fail('Nieprawidłowa wartość: ' || k);
        end if;
        insert into kasyno.settings values (k, to_jsonb(n)) on conflict (key) do update set value = excluded.value;
      elsif k = 'rakebackPct' then
        -- procent obrotu; w każdej grze i tak najwyżej połowa przewagi kasyna (kasyno.rakeback_rate) – nie da się na nim zarobić
        n := round((v #>> '{}')::numeric, 3);
        if n is null or n < 0 or n > 2 then perform kasyno.fail('Rakeback: od 0 do 2% obrotu'); end if;
        insert into kasyno.settings values (k, to_jsonb(n)) on conflict (key) do update set value = excluded.value;
      elsif k = 'loanLateFeePct' then
        n := round((v #>> '{}')::numeric, 2);
        if n is null or n < 0 or n > 200 then perform kasyno.fail('Kara za spóźnienie: od 0 do 200%'); end if;
        insert into kasyno.settings values (k, to_jsonb(n)) on conflict (key) do update set value = excluded.value;
      elsif k in ('maxAccountsPerDevice', 'maxRegistrationsPerIp') then
        n := round((v #>> '{}')::numeric);
        if n is null or n < 0 or n > 1000 then perform kasyno.fail('Nieprawidłowa wartość: ' || k); end if;
        insert into kasyno.settings values (k, to_jsonb(n)) on conflict (key) do update set value = excluded.value;
      elsif k in ('startBalance', 'hourlyBonus', 'dailyBonus', 'weeklyBonus', 'monthlyBonus', 'minBet', 'maxBet', 'prestigeCost', 'prestigeReward', 'achRewardMult') then
        n := round((v #>> '{}')::numeric, 2);
        if n is null or n < 0 then perform kasyno.fail('Nieprawidłowa wartość: ' || k); end if;
        insert into kasyno.settings values (k, to_jsonb(n)) on conflict (key) do update set value = excluded.value;
      elsif k = 'gameLimits' then
        -- {gra: {minBet, maxBet}}; puste/null = limit globalny
        if jsonb_typeof(v) <> 'object' then perform kasyno.fail('Nieprawidłowe limity gier'); end if;
        newgl := '{}';
        for gk, gv in select * from jsonb_each(v) loop
          if not kasyno.game_names() ? gk then perform kasyno.fail('Nieznana gra: ' || gk); end if;
          mn := round(nullif(gv->>'minBet', '')::numeric, 2);
          mx := round(nullif(gv->>'maxBet', '')::numeric, 2);
          if (mn is not null and mn <= 0) or (mx is not null and mx <= 0) then
            perform kasyno.fail('Stawki w grze ' || (kasyno.game_names()->>gk) || ' muszą być większe od 0');
          end if;
          if mn is not null or mx is not null then
            newgl := newgl || jsonb_build_object(gk, jsonb_strip_nulls(jsonb_build_object('minBet', mn, 'maxBet', mx)));
          end if;
        end loop;
        insert into kasyno.settings values ('gameLimits', newgl) on conflict (key) do update set value = excluded.value;
      end if;
    end loop;
    s := kasyno.settings_all();
    if (s->>'minBet')::numeric <= 0 or (s->>'minBet')::numeric > (s->>'maxBet')::numeric then
      perform kasyno.fail('Minimalna stawka musi być większa od 0 i nie większa niż maksymalna');
    end if;
    for gk in select jsonb_object_keys(kasyno.game_names()) loop
      select * into lim from kasyno.game_limits(gk);
      if lim.min_bet > lim.max_bet then
        perform kasyno.fail('W grze ' || (kasyno.game_names()->>gk) || ' minimalna stawka (' || trim_scale(lim.min_bet)
          || ') jest większa niż maksymalna (' || trim_scale(lim.max_bet) || ')');
      end if;
    end loop;
  end if;
  return jsonb_build_object('settings', kasyno.settings_all());
end $$;

-- ═══════════════════════════ KREDYTY ═══════════════════════════
-- Przebieg: gracz bierze kredyt (do limitu swojej zdolności) i od razu dostaje żetony (active) → spłaca (repaid).
-- Admin może dodatkowo sam zaproponować kredyt na innych warunkach (offered) – gracz musi go przyjąć.
-- Zdolność kredytowa = suma punktów z kredytów: szybka spłata daje dużo punktów, spóźnienie odbiera.

/** Poziomy zdolności kredytowej: próg punktów, limit kredytu (ŻK) i oprocentowanie (% jednorazowo). */
create or replace function kasyno.credit_levels() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"name":"Czarna lista","from":-1000000,"limit":0,"rate":0},
           {"name":"Ryzykowny klient","from":-299,"limit":50,"rate":25},
           {"name":"Nowy klient","from":0,"limit":100,"rate":20},
           {"name":"Brązowa","from":100,"limit":250,"rate":15},
           {"name":"Srebrna","from":250,"limit":500,"rate":12},
           {"name":"Złota","from":450,"limit":1000,"rate":10},
           {"name":"Platynowa","from":700,"limit":2500,"rate":7},
           {"name":"Diamentowa","from":1000,"limit":5000,"rate":5}]'::jsonb
$$;

create or replace function kasyno.credit_score(p_uid bigint) returns int
language sql stable set search_path = '' as $$
  select coalesce(sum(score_delta), 0)::int from kasyno.loans where user_id = p_uid
$$;

create or replace function kasyno.credit_json(p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare sc int := kasyno.credit_score(p_uid); lv jsonb; nx jsonb; e jsonb;
begin
  for e in select value from jsonb_array_elements(kasyno.credit_levels()) loop
    if (e->>'from')::int <= sc then lv := e; elsif nx is null then nx := e; end if;
  end loop;
  return jsonb_build_object('score', sc, 'level', lv, 'next', nx, 'levels', kasyno.credit_levels(),
    'limit', (lv->>'limit')::bigint * 100, 'rate', (lv->>'rate')::numeric);
end $$;

create or replace function kasyno.loan_json(l kasyno.loans) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'status', l.status, 'requested', l.requested, 'amount', l.amount, 'rate', l.rate,
    'days', l.days, 'totalDue', l.total_due, 'repaid', l.repaid, 'remaining', greatest(0, l.total_due - l.repaid),
    'late', l.late, 'overdue', l.status = 'active' and l.due_at < now(), 'points', l.score_delta,
    'note', l.note, 'adminNote', l.admin_note, 'createdAt', kasyno.ms(l.created_at), 'grantedAt', kasyno.ms(l.granted_at),
    'dueAt', kasyno.ms(l.due_at), 'closedAt', kasyno.ms(l.closed_at))
$$;

/** Krótki stan kredytu do danych gracza (znaczek w menu). */
create or replace function kasyno.loan_brief(p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('status', l.status, 'remaining', greatest(0, l.total_due - l.repaid),
                            'dueAt', kasyno.ms(l.due_at), 'overdue', l.status = 'active' and l.due_at < now())
  from kasyno.loans l where l.user_id = p_uid and l.status in ('pending', 'offered', 'active') limit 1
$$;

/** Kredyty po terminie: jednorazowa kara (procent kwoty) i -100 punktów. */
create or replace function kasyno.loans_tick(p_uid bigint default null) returns void
language plpgsql set search_path = '' as $$
declare fee numeric := coalesce((kasyno.settings_all()->>'loanLateFeePct')::numeric, 10);
begin
  with late_ as (
    update kasyno.loans set late = true, score_delta = score_delta - 100,
           total_due = total_due + ceil(amount * fee / 100)::bigint
    where status = 'active' and not late and due_at < now() and (p_uid is null or user_id = p_uid)
    returning user_id, total_due - repaid as rem)
  insert into kasyno.notifications(user_id, kind, title, body, link)
  select user_id, 'loan', '⚠️ Kredyt po terminie', 'Doliczyliśmy karę. Do spłaty: ' || trim_scale(round(rem / 100.0, 2)) || ' ŻK.', '#/credit' from late_;
end $$;

create or replace function kasyno.loan_interest(p_amount bigint, p_rate numeric) returns bigint
language sql immutable set search_path = '' as $$ select ceil(p_amount * p_rate / 100)::bigint $$;

/** Wpłata na poczet kredytu. Po pełnej spłacie przyznaje punkty: im szybciej (liczone od wypłaty), tym więcej. */
create or replace function kasyno.loan_pay(p_id bigint, p_amt bigint, p_forced boolean) returns int
language plpgsql set search_path = '' as $$
declare l kasyno.loans; pts int := 0; hours numeric; speed numeric; size numeric;
begin
  select * into l from kasyno.loans where id = p_id for update;
  perform kasyno.adjust(l.user_id, -p_amt, 'repay', 'Spłata kredytu #' || l.id, null);
  l.repaid := l.repaid + p_amt;
  if l.repaid >= l.total_due then
    if p_forced then pts := 0;
    elsif l.late then pts := 5;
    else
      hours := extract(epoch from now() - l.granted_at) / 3600;
      speed := greatest(0, 1 - hours / 168);                       -- po 7 dniach już bez premii za szybkość
      size := least(1, l.amount::numeric / greatest(1, coalesce(l.limit_at, l.amount) * 0.5));
      pts := round((10 + 30 * speed) * size);                     -- 10–40 pkt
    end if;
    update kasyno.loans set repaid = l.repaid, status = 'repaid', closed_at = now(), score_delta = score_delta + pts where id = l.id;
    if not p_forced and not l.late then
      perform kasyno.ach_grant(l.user_id, 'loan_repaid');
      if now() - l.granted_at < interval '1 hour' then perform kasyno.ach_grant(l.user_id, 'loan_fast'); end if;
    end if;
  else
    update kasyno.loans set repaid = l.repaid where id = l.id;
  end if;
  return pts;
end $$;

create or replace function kasyno.credit_state(p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare s jsonb := kasyno.settings_all();
begin
  return jsonb_build_object(
    'credit', kasyno.credit_json(p_uid),
    'loan', (select kasyno.loan_json(l) from kasyno.loans l where l.user_id = p_uid and l.status in ('pending', 'offered', 'active') limit 1),
    'history', coalesce((select jsonb_agg(kasyno.loan_json(l) order by l.id desc) from kasyno.loans l
        where l.id in (select l2.id from kasyno.loans l2 where l2.user_id = p_uid and l2.status not in ('pending', 'offered', 'active')
                       order by l2.id desc limit 30)), '[]'::jsonb),
    'enabled', coalesce((s->>'loansEnabled')::boolean, true),
    'lateFeePct', coalesce((s->>'loanLateFeePct')::numeric, 10),
    'terms', '[1, 3, 7, 14]'::jsonb,
    'user', kasyno.user_json(p_uid));
end $$;

create or replace function public.dk_credit_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  perform kasyno.loans_tick(u.id);
  return kasyno.credit_state(u.id);
end $$;

create or replace function public.dk_credit_request(p_token text default null, p_amount numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); amt bigint := kasyno.cents(p_amount); c jsonb; lid bigint;
begin
  perform kasyno.loans_tick(u.id);
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  if not coalesce((kasyno.settings_all()->>'loansEnabled')::boolean, true) then perform kasyno.fail('Kredyty są chwilowo wyłączone'); end if;
  if exists (select 1 from kasyno.loans where user_id = u.id and status in ('pending', 'offered', 'active')) then
    perform kasyno.fail('Masz już kredyt (albo ofertę od administratora) – najpierw go spłać lub odrzuć ofertę');
  end if;
  if p_days is null or p_days not in (1, 3, 7, 14) then perform kasyno.fail('Wybierz okres spłaty'); end if;
  c := kasyno.credit_json(u.id);
  if (c->>'limit')::bigint <= 0 then perform kasyno.fail('Twoja zdolność kredytowa nie pozwala na kredyt'); end if;
  if amt < 100 then perform kasyno.fail('Minimalna kwota kredytu to 1 ŻK'); end if;
  if amt > (c->>'limit')::bigint then
    perform kasyno.fail('Twój limit kredytu to ' || ((c->>'limit')::bigint / 100) || ' ŻK');
  end if;
  -- bez akceptacji admina: kredyt od razu aktywny, żetony od razu na koncie
  insert into kasyno.loans(user_id, status, requested, amount, rate, days, total_due, limit_at, note, granted_at, due_at)
  values (u.id, 'active', amt, amt, (c->>'rate')::numeric, p_days, amt + kasyno.loan_interest(amt, (c->>'rate')::numeric),
          (c->>'limit')::bigint, nullif(left(btrim(coalesce(p_note, '')), 200), ''), now(), now() + make_interval(days => p_days))
  returning id into lid;
  perform kasyno.adjust(u.id, amt, 'loan', 'Kredyt #' || lid, null);
  return kasyno.credit_state(u.id) || jsonb_build_object('received', amt);
end $$;

/** Wycofanie wniosku albo odrzucenie oferty przez gracza. */
create or replace function public.dk_credit_cancel(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  update kasyno.loans set status = case when status = 'pending' then 'cancelled' else 'declined' end, closed_at = now()
  where user_id = u.id and status in ('pending', 'offered');
  if not found then perform kasyno.fail('Nie masz wniosku ani oferty do wycofania'); end if;
  return kasyno.credit_state(u.id);
end $$;

/** Gracz przyjmuje ofertę – dostaje żetony, termin spłaty liczy się od teraz. */
create or replace function public.dk_credit_accept(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); l kasyno.loans;
begin
  select * into l from kasyno.loans where user_id = u.id and status = 'offered' for update;
  if not found then perform kasyno.fail('Nie masz oferty kredytu do przyjęcia'); end if;
  update kasyno.loans set status = 'active', granted_at = now(), due_at = now() + make_interval(days => l.days)
  where id = l.id;
  perform kasyno.adjust(u.id, l.amount, 'loan', 'Kredyt #' || l.id, null);
  return kasyno.credit_state(u.id) || jsonb_build_object('received', l.amount);
end $$;

/** Spłata: p_amount = null oznacza całość. */
create or replace function public.dk_credit_repay(p_token text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); l kasyno.loans; rem bigint; amt bigint; pts int;
begin
  perform kasyno.loans_tick(u.id);
  select * into l from kasyno.loans where user_id = u.id and status = 'active' for update;
  if not found then perform kasyno.fail('Nie masz kredytu do spłaty'); end if;
  rem := l.total_due - l.repaid;
  amt := case when p_amount is null then rem else least(kasyno.cents(p_amount), rem) end;
  if amt <= 0 then perform kasyno.fail('Podaj kwotę spłaty'); end if;
  select balance into u.balance from kasyno.users where id = u.id;
  if amt > u.balance then
    perform kasyno.fail('Masz za mało żetonów – na koncie ' || trim_scale(round(u.balance / 100.0, 2)) || ' ŻK, do spłaty ' || trim_scale(round(amt / 100.0, 2)) || ' ŻK');
  end if;
  pts := kasyno.loan_pay(l.id, amt, false);
  return kasyno.credit_state(u.id) || jsonb_build_object('paid', amt, 'closed', amt >= rem, 'pointsGained', pts);
end $$;

-- ── admin ──
create or replace function public.dk_admin_loans(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  perform kasyno.loans_tick(null);
  return jsonb_build_object(
    'loans', coalesce((select jsonb_agg(x.j order by x.ord, x.id desc) from (
        select kasyno.loan_json(l) || jsonb_build_object('username', u.username, 'userId', u.id, 'balance', u.balance,
                 'credit', kasyno.credit_json(u.id) - 'levels') j, l.id,
               case l.status when 'pending' then 0 when 'offered' then 1 when 'active' then 2 else 3 end ord
        from kasyno.loans l join kasyno.users u on u.id = l.user_id
        where l.status in ('pending', 'offered', 'active') or l.id in (
          select l2.id from kasyno.loans l2 where l2.status not in ('pending', 'offered', 'active') order by l2.id desc limit 100)) x), '[]'::jsonb),
    'stats', (select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'active', count(*) filter (where status = 'active'),
        'overdue', count(*) filter (where status = 'active' and due_at < now()),
        'outstanding', coalesce(sum(total_due - repaid) filter (where status = 'active'), 0),
        'lent', coalesce(sum(amount) filter (where granted_at is not null), 0),
        'interest', coalesce(sum(greatest(0, repaid - amount)) filter (where status = 'repaid'), 0))
      from kasyno.loans),
    'levels', kasyno.credit_levels(),
    'lateFeePct', coalesce((kasyno.settings_all()->>'loanLateFeePct')::numeric, 10));
end $$;

create or replace function kasyno.loan_terms_check(p_amount bigint, p_rate numeric, p_days int) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null or p_amount < 100 then perform kasyno.fail('Kwota kredytu: co najmniej 1 ŻK'); end if;
  if p_amount > 100000000 then perform kasyno.fail('Za duża kwota kredytu'); end if;
  if p_rate is null or p_rate < 0 or p_rate > 200 then perform kasyno.fail('Oprocentowanie: od 0 do 200%'); end if;
  if p_days is null or p_days < 1 or p_days > 90 then perform kasyno.fail('Okres spłaty: od 1 do 90 dni'); end if;
end $$;

/** Akcje admina: cancel (oferta), forgive (umorzenie), collect (ściągnięcie z salda), extend (przedłużenie terminu). */
create or replace function public.dk_admin_loan_decide(p_token text default null, p_id bigint default null, p_action text default null,
  p_amount numeric default null, p_rate numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); l kasyno.loans; amt bigint; rt numeric; dd int; bal bigint; take bigint;
begin
  perform kasyno.loans_tick(null);
  select * into l from kasyno.loans where id = p_id for update;
  if not found then perform kasyno.fail('Nie ma takiego kredytu'); end if;
  if p_action = 'approve' or p_action = 'reject' then
    perform kasyno.fail('Kredyty nie wymagają już akceptacji administratora');
  elsif p_action = 'cancel' then
    if l.status <> 'offered' then perform kasyno.fail('Można wycofać tylko nieprzyjętą ofertę'); end if;
    update kasyno.loans set status = 'cancelled', closed_at = now() where id = l.id;
  elsif p_action = 'forgive' then
    if l.status <> 'active' then perform kasyno.fail('Można umorzyć tylko aktywny kredyt'); end if;
    update kasyno.loans set status = 'forgiven', closed_at = now(),
           admin_note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 200), ''), admin_note) where id = l.id;
  elsif p_action = 'collect' then
    if l.status <> 'active' then perform kasyno.fail('Można ściągnąć tylko aktywny kredyt'); end if;
    select balance into bal from kasyno.users where id = l.user_id for update;
    take := least(bal, l.total_due - l.repaid);
    if take <= 0 then perform kasyno.fail('Gracz nie ma żetonów na koncie'); end if;
    perform kasyno.loan_pay(l.id, take, true);
  elsif p_action = 'extend' then
    if l.status <> 'active' then perform kasyno.fail('Można przedłużyć tylko aktywny kredyt'); end if;
    if p_days is null or p_days < 1 or p_days > 90 then perform kasyno.fail('Przedłużenie: od 1 do 90 dni'); end if;
    update kasyno.loans set due_at = greatest(due_at, now()) + make_interval(days => p_days), days = days + p_days where id = l.id;
  else
    perform kasyno.fail('Nieznana akcja');
  end if;
  return public.dk_admin_loans(p_token);
end $$;

/** Admin sam proponuje graczowi kredyt – gracz musi go przyjąć w zakładce Kredyt. */
create or replace function public.dk_admin_loan_offer(p_token text default null, p_user_id bigint default null,
  p_amount numeric default null, p_rate numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); amt bigint := kasyno.cents(p_amount); rt numeric := round(p_rate, 2);
begin
  if not exists (select 1 from kasyno.users where id = p_user_id) then perform kasyno.fail('Nie ma takiego gracza'); end if;
  perform kasyno.loan_terms_check(amt, rt, p_days);
  if exists (select 1 from kasyno.loans where user_id = p_user_id and status in ('pending', 'offered', 'active')) then
    perform kasyno.fail('Ten gracz ma już otwarty wniosek lub kredyt');
  end if;
  insert into kasyno.loans(user_id, status, amount, rate, days, total_due, limit_at, decided_at, decided_by, admin_note)
  values (p_user_id, 'offered', amt, rt, p_days, amt + kasyno.loan_interest(amt, rt),
          (kasyno.credit_json(p_user_id)->>'limit')::bigint, now(), a.id, nullif(left(btrim(coalesce(p_note, '')), 200), ''));
  perform kasyno.notify(p_user_id, 'loan', '🏦 Masz ofertę kredytu: ' || trim_scale(round(amt / 100.0, 2)) || ' ŻK',
    'Oprocentowanie ' || trim_scale(rt) || '%, ' || p_days || ' dni. Przyjmij ją w zakładce Kredyt.', '#/credit');
  return public.dk_admin_loans(p_token);
end $$;

-- ═══════════════════════════ ŻETONY SPECJALNE (admin) ═══════════════════════════
/** Admin daje (add, kwota może być ujemna) albo ustawia (set) żetony specjalne gracza na konkretną grę. */
create or replace function public.dk_admin_tokens(p_token text default null, p_user_id bigint default null, p_game text default null,
  p_amount numeric default null, p_mode text default 'add', p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); amt bigint := kasyno.cents(p_amount); cur bigint; nw bigint; nm text;
begin
  if not exists (select 1 from kasyno.users where id = p_user_id) then perform kasyno.fail('Nie ma takiego gracza'); end if;
  nm := kasyno.game_names()->>p_game;
  if nm is null then perform kasyno.fail('Wybierz grę'); end if;
  if p_mode not in ('add', 'set') then perform kasyno.fail('Nieznany tryb'); end if;
  select amount into cur from kasyno.game_tokens where user_id = p_user_id and game = p_game for update;
  cur := coalesce(cur, 0);
  nw := case when p_mode = 'set' then amt else cur + amt end;
  if nw < 0 then perform kasyno.fail('Gracz ma tylko ' || trim_scale(round(cur / 100.0, 2)) || ' ŻK żetonów specjalnych w tej grze'); end if;
  if nw > 100000000 then perform kasyno.fail('Za duża kwota'); end if;
  insert into kasyno.game_tokens(user_id, game, amount) values (p_user_id, p_game, nw)
  on conflict (user_id, game) do update set amount = excluded.amount, updated_at = now();
  if nw <> cur then
    perform kasyno.log_tx(p_user_id, 'tokens', nw - cur, p_game,
      'Żetony specjalne – ' || nm || coalesce(' · ' || nullif(left(btrim(coalesce(p_note, '')), 200), ''), ''), a.id);
    perform kasyno.notify(p_user_id, 'tokens',
      case when nw > cur then '⭐ Dostałeś ' || trim_scale(round((nw - cur) / 100.0, 2)) || ' ŻK żetonów specjalnych do gry ' || nm
           else 'Żetony specjalne w grze ' || nm || ': teraz ' || trim_scale(round(nw / 100.0, 2)) || ' ŻK' end,
      coalesce(nullif(left(btrim(coalesce(p_note, '')), 200), ''), 'Działają tylko w tej grze – wygrane trafiają na zwykłe saldo.'), '#/' || p_game);
  end if;
  return jsonb_build_object('ok', true, 'game', p_game, 'amount', nw,
    'tokens', coalesce((select jsonb_object_agg(t.game, t.amount) from kasyno.game_tokens t where t.user_id = p_user_id and t.amount > 0), '{}'::jsonb));
end $$;

-- ═══════════════════════════ POWIADOMIENIA ═══════════════════════════
create or replace function kasyno.notify(p_uid bigint, p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language sql set search_path = '' as $$
  insert into kasyno.notifications(user_id, kind, title, body, link) values (p_uid, p_kind, left(p_title, 120), left(p_body, 300), p_link);
$$;

create or replace function kasyno.notif_json(p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'unread', (select count(*) from kasyno.notifications where user_id = p_uid and read_at is null),
    'items', coalesce((select jsonb_agg(x order by x.id desc) from (
        select id, kind, title, body, link, kasyno.ms(created_at) at, read_at is not null as read
        from kasyno.notifications where user_id = p_uid order by id desc limit 30) x), '[]'::jsonb))
$$;

create or replace function public.dk_notifications(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  return kasyno.notif_json(u.id);
end $$;

/** Oznacza jako przeczytane: jedno (p_id) albo wszystkie (p_id = null). */
create or replace function public.dk_notifications_read(p_token text default null, p_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  update kasyno.notifications set read_at = now()
  where user_id = u.id and read_at is null and (p_id is null or id = p_id);
  delete from kasyno.notifications where user_id = u.id and created_at < now() - interval '60 days';
  return kasyno.notif_json(u.id);
end $$;

-- ═══════════════════════════ CZAT PRZY STOŁACH ═══════════════════════════
create or replace function kasyno.chat_json(p_room text, p_uid bigint, p_after bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.id), '[]'::jsonb) from (
    select c.id, u.username, u.avatar_v av, c.body, kasyno.ms(c.created_at) at, c.user_id = p_uid mine, u.is_admin admin
    from kasyno.chat c join kasyno.users u on u.id = c.user_id
    where c.room = p_room and c.id > coalesce(p_after, 0)
    order by c.id desc limit 50) x
$$;

create or replace function public.dk_chat_list(p_token text default null, p_room text default null, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token);
begin
  if p_room not in ('live_roulette', 'crash', 'live_blackjack', 'stock', 'stock24', 'race') then perform kasyno.fail('Nieznany pokój czatu'); end if;
  if kasyno.viewer(p_token) is null then return jsonb_build_object('messages', '[]'::jsonb, 'locked', true); end if;
  return jsonb_build_object('messages', kasyno.chat_json(p_room, uid, p_after));
end $$;

create or replace function public.dk_chat_send(p_token text default null, p_room text default null, p_body text default null, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); b text := btrim(coalesce(p_body, ''));
begin
  if p_room not in ('live_roulette', 'crash', 'live_blackjack', 'stock', 'stock24', 'race') then perform kasyno.fail('Nieznany pokój czatu'); end if;
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  if b = '' then perform kasyno.fail('Napisz wiadomość'); end if;
  if char_length(b) > 200 then perform kasyno.fail('Wiadomość może mieć maks. 200 znaków'); end if;
  if u.chat_last is not null and u.chat_last > now() - interval '1500 milliseconds' then perform kasyno.fail('Zwolnij – za szybko piszesz'); end if;
  insert into kasyno.chat(room, user_id, body) values (p_room, u.id, b);
  update kasyno.users set chat_last = now(), chat_count = chat_count + 1 where id = u.id;
  if u.chat_count + 1 >= 50 then perform kasyno.ach_grant(u.id, 'chatter'); end if;
  delete from kasyno.chat where created_at < now() - interval '7 days';
  return jsonb_build_object('messages', kasyno.chat_json(p_room, u.id, p_after));
end $$;

create or replace function public.dk_admin_chat_delete(p_token text default null, p_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  delete from kasyno.chat where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- ═══════════════════════════ OSIĄGNIĘCIA ═══════════════════════════
-- Rzadkość: c – zwykłe, r – rzadkie, e – epickie, l – legendarne. Kategoria: start, wygrane, gry, inne.
-- Nagrodę (ŻK zależnie od rzadkości × ustawienie achRewardMult) gracz odbiera sam na stronie osiągnięć.
alter table kasyno.user_achievements add column if not exists claimed_at timestamptz;
alter table kasyno.users add column if not exists badge text;
alter table kasyno.users add column if not exists chat_count int not null default 0;

create or replace function kasyno.ach_list() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"code":"first_bet","name":"Pierwszy krok","desc":"Postaw pierwszy zakład","icon":"🎲","r":"c","cat":"start"},
           {"code":"regular","name":"Stały bywalec","desc":"Rozegraj 100 rund","icon":"🪑","r":"c","cat":"start"},
           {"code":"veteran","name":"Weteran","desc":"Rozegraj 1000 rund","icon":"🎖️","r":"r","cat":"start"},
           {"code":"marathon","name":"Maratończyk","desc":"Rozegraj 5000 rund","icon":"🏃","r":"e","cat":"start"},
           {"code":"daily7","name":"Codzienny gość","desc":"Zagraj w 7 różnych dni","icon":"📅","r":"r","cat":"start"},
           {"code":"all_games","name":"Obieżyświat","desc":"Zagraj w każdą grę w kasynie","icon":"🧭","r":"e","cat":"start"},
           {"code":"night_owl","name":"Nocny marek","desc":"Postaw zakład między 2:00 a 5:00 w nocy","icon":"🦉","r":"c","cat":"start"},
           {"code":"high_roller","name":"Gruby portfel","desc":"Postaw co najmniej 500 ŻK w jednym zakładzie","icon":"💼","r":"r","cat":"start"},
           {"code":"x10","name":"Dziesiątka","desc":"Wygraj co najmniej ×10 stawki","icon":"🔟","r":"c","cat":"wygrane"},
           {"code":"x100","name":"Setka","desc":"Wygraj co najmniej ×100 stawki","icon":"💯","r":"r","cat":"wygrane"},
           {"code":"x1000","name":"Tysiąc diabłów","desc":"Wygraj co najmniej ×1000 stawki","icon":"😈","r":"l","cat":"wygrane"},
           {"code":"big_win","name":"Gruba ryba","desc":"Wygraj na czysto 1000 ŻK w jednej rundzie","icon":"🐟","r":"r","cat":"wygrane"},
           {"code":"huge_win","name":"Worek złota","desc":"Wygraj na czysto 10 000 ŻK w jednej rundzie","icon":"💰","r":"l","cat":"wygrane"},
           {"code":"streak5","name":"Passa","desc":"Wygraj 5 rund z rzędu","icon":"🔥","r":"r","cat":"wygrane"},
           {"code":"phoenix","name":"Feniks","desc":"Po 10 przegranych z rzędu wygraj co najmniej ×5 stawki","icon":"🐦‍🔥","r":"e","cat":"wygrane"},
           {"code":"zero","name":"Zero!","desc":"Wygraj na zerze w ruletce","icon":"🟢","r":"r","cat":"gry"},
           {"code":"blackjack","name":"Oczko","desc":"Dostań blackjacka","icon":"🃏","r":"c","cat":"gry"},
           {"code":"crash10","name":"Kosmonauta","desc":"Wypłać w Crashu przy ×10 lub więcej","icon":"🚀","r":"r","cat":"gry"},
           {"code":"sapper","name":"Saper","desc":"Odkryj 10 kryształów w Minach i wypłać","icon":"💎","r":"r","cat":"gry"},
           {"code":"tower_top","name":"Na szczycie","desc":"Zdobądź ostatnie piętro Diabelskiej Wieży","icon":"🗼","r":"e","cat":"gry"},
           {"code":"bac_tie","name":"Remis u krupiera","desc":"Wygraj zakład na remis w Baccaracie","icon":"🤝","r":"r","cat":"gry"},
           {"code":"plinko100","name":"Kulka szczęścia","desc":"Traf w Plinko przegródkę ×100 lub więcej","icon":"🔴","r":"e","cat":"gry"},
           {"code":"zule_bonus","name":"Pierwsza ustawka","desc":"Zagraj bonus w Łódzkiej Ustawce","icon":"👊","r":"r","cat":"gry"},
           {"code":"battle","name":"Walka mnożników","desc":"Zobacz walkę żuli w Drezdenko kontra Chybice","icon":"🩴","r":"r","cat":"gry"},
           {"code":"forge_bonus","name":"Kowal losu","desc":"Uruchom bonus w Piekielnej Kuźni (bez kupowania)","icon":"⚒️","r":"r","cat":"gry"},
           {"code":"cp_jackpot","name":"Spychacz fortuny","desc":"Traf jackpot w Coin Pusherze","icon":"🪙","r":"l","cat":"gry"},
           {"code":"stock_x2","name":"Rekin giełdowy","desc":"Sprzedaj akcje w Diabelskiej Giełdzie z zyskiem ×2 lub więcej","icon":"📈","r":"r","cat":"gry"},
           {"code":"cross_all","name":"Na drugą stronę","desc":"Przejdź wszystkie pasy w Piekielnej Przeprawie","icon":"🐐","r":"e","cat":"gry"},
           {"code":"drill50","name":"Głębinowiec","desc":"Wygraj w Diabelskich Wiertłach z celem ×50 lub wyższym","icon":"⛏️","r":"e","cat":"gry"},
           {"code":"spin_win","name":"Rekin pokerowy","desc":"Wygraj turniej Poker Spin","icon":"♠️","r":"r","cat":"gry"},
           {"code":"spin_x10","name":"Kręcioł","desc":"Wygraj turniej Poker Spin z mnożnikiem ×10 lub wyższym","icon":"🎰","r":"e","cat":"gry"},
           {"code":"loan_repaid","name":"Wypłacalny","desc":"Spłać kredyt w terminie","icon":"🏦","r":"c","cat":"inne"},
           {"code":"loan_fast","name":"Szybki zwrot","desc":"Spłać kredyt w mniej niż godzinę","icon":"⚡","r":"r","cat":"inne"},
           {"code":"chatter","name":"Gaduła","desc":"Napisz 50 wiadomości na czacie","icon":"💬","r":"c","cat":"inne"},
           {"code":"hidden_key","name":"Poszukiwacz skarbów","desc":"Znajdź ukryty kluczyk z kodem","icon":"🗝️","r":"r","cat":"inne"},
           {"code":"rich","name":"Krezus","desc":"Miej na koncie 100 000 ŻK","icon":"🏰","r":"e","cat":"inne"},
           {"code":"collector10","name":"Kolekcjoner","desc":"Zdobądź 10 osiągnięć","icon":"🧩","r":"r","cat":"inne"},
           {"code":"collector25","name":"Łowca odznak","desc":"Zdobądź 25 osiągnięć","icon":"🏅","r":"e","cat":"inne"},
           {"code":"vip_czart","name":"Czart","desc":"Osiągnij poziom VIP Czart","icon":"👹","r":"r","cat":"inne"},
           {"code":"vip_demon","name":"Demon","desc":"Osiągnij poziom VIP Demon","icon":"🔥","r":"e","cat":"inne"},
           {"code":"vip_lord","name":"Władca Piekieł","desc":"Osiągnij najwyższy poziom VIP","icon":"👑","r":"l","cat":"inne"},
           {"code":"prestige1","name":"Odrodzony","desc":"Zdobądź pierwszy poziom prestiżu","icon":"♻️","r":"l","cat":"inne"},
           {"code":"champion","name":"Mistrz tygodnia","desc":"Wygraj wyzwanie tygodniowe","icon":"🏆","r":"l","cat":"inne"}]'::jsonb
$$;

/** Nagroda (w groszach ŻK) i punkty za osiągnięcie danej rzadkości. */
create or replace function kasyno.ach_reward(p_r text) returns bigint
language sql stable set search_path = '' as $$
  select round((case p_r when 'l' then 10000 when 'e' then 2000 when 'r' then 500 else 100 end)
               * greatest(0, coalesce((kasyno.settings_all()->>'achRewardMult')::numeric, 1)) * 100)::bigint
$$;
create or replace function kasyno.ach_points(p_r text) returns int
language sql immutable set search_path = '' as $$
  select case p_r when 'l' then 100 when 'e' then 50 when 'r' then 25 else 10 end
$$;
/** Tytuły za punkty osiągnięć. */
create or replace function kasyno.ach_titles() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"from":0,"name":"Nowicjusz"},{"from":100,"name":"Bywalec"},{"from":300,"name":"Hazardzista"},
           {"from":600,"name":"Łowca odznak"},{"from":1000,"name":"Kolekcjoner"},{"from":1500,"name":"Legenda piekła"}]'::jsonb
$$;

create or replace function kasyno.ach_grant(p_uid bigint, p_code text) returns void
language plpgsql set search_path = '' as $$
declare a jsonb; n int;
begin
  select value into a from jsonb_array_elements(kasyno.ach_list()) where value->>'code' = p_code;
  if a is null then return; end if;
  insert into kasyno.user_achievements(user_id, code) values (p_uid, p_code) on conflict do nothing;
  if found then
    perform kasyno.notify(p_uid, 'achievement', 'Nowe osiągnięcie: ' || (a->>'icon') || ' ' || (a->>'name'),
      (a->>'desc') || case when kasyno.ach_reward(a->>'r') > 0
        then ' · nagroda ' || trim_scale(kasyno.ach_reward(a->>'r') / 100.0) || ' ŻK czeka do odebrania' else '' end, '#/achievements');
    select count(*) into n from kasyno.user_achievements where user_id = p_uid;
    if n >= 10 then perform kasyno.ach_grant(p_uid, 'collector10'); end if;
    if n >= 25 then perform kasyno.ach_grant(p_uid, 'collector25'); end if;
  end if;
end $$;

/** Sprawdzenie osiągnięć po zakładzie (wywoływane z record_bet). */
create or replace function kasyno.ach_on_bet(p_uid bigint, p_game text, p_bet bigint, p_payout bigint, d jsonb) returns void
language plpgsql set search_path = '' as $$
declare own text[]; x numeric; n bigint; w bigint; bal bigint; h int;
  codes text[] := '{}'; c text; recent bigint[];
begin
  own := array(select code from kasyno.user_achievements where user_id = p_uid);
  x := case when p_bet > 0 then p_payout::numeric / p_bet else 0 end;
  codes := array['first_bet'];
  if x >= 10 then codes := codes || 'x10'::text; end if;
  if x >= 100 then codes := codes || 'x100'::text; end if;
  if x >= 1000 then codes := codes || 'x1000'::text; end if;
  if p_payout - p_bet >= 100000 then codes := codes || 'big_win'::text; end if;
  if p_payout - p_bet >= 1000000 then codes := codes || 'huge_win'::text; end if;
  if p_bet >= 50000 then codes := codes || 'high_roller'::text; end if;
  h := extract(hour from now() at time zone 'Europe/Warsaw');
  if h >= 2 and h < 5 then codes := codes || 'night_owl'::text; end if;
  if p_game in ('roulette', 'live_roulette') and p_payout > 0 and (d->>'number')::int = 0 then codes := codes || 'zero'::text; end if;
  if p_game in ('blackjack', 'live_blackjack') and exists (select 1 from jsonb_array_elements(coalesce(d->'hands', '[]')) hh where hh->>'result' = 'blackjack') then
    codes := codes || 'blackjack'::text; end if;
  if p_game = 'crash' and coalesce((d->>'cashout')::numeric, 0) >= 10 then codes := codes || 'crash10'::text; end if;
  if p_game = 'mines' and p_payout > 0 and coalesce((d->>'safe')::int, 0) >= 10 then codes := codes || 'sapper'::text; end if;
  if p_game = 'baccarat' and coalesce((d->'wins'->>'tie')::bigint, 0) > 0 then codes := codes || 'bac_tie'::text; end if;
  if p_game = 'tower' and p_payout > 0 and coalesce((d->>'level')::int, 0) >= 9 then codes := codes || 'tower_top'::text; end if;
  if p_game = 'plinko' and coalesce((d->>'multiplier')::numeric, 0) >= 100 then codes := codes || 'plinko100'::text; end if;
  if p_game = 'zule' and coalesce((d->>'freeSpins')::int, 0) > 0 then codes := codes || 'zule_bonus'::text; end if;
  if p_game = 'nvp' and coalesce((d->>'battles')::int, 0) > 0 then codes := codes || 'battle'::text; end if;
  if p_game = 'forge' and coalesce((d->>'freeSpins')::int, 0) > 0 and (d->>'buy') is null then codes := codes || 'forge_bonus'::text; end if;
  if p_game = 'coinpush' and coalesce((d->>'jackpot')::bigint, 0) > 0 then codes := codes || 'cp_jackpot'::text; end if;
  if p_game = 'stock' and p_payout >= 2 * p_bet and p_bet > 0 then codes := codes || 'stock_x2'::text; end if;
  if p_game = 'cross' and p_payout > 0 and coalesce((d->>'step')::int, 0) >= coalesce((d->>'lanes')::int, 99) then codes := codes || 'cross_all'::text; end if;
  if p_game = 'drill' and p_payout > 0 and coalesce((d->>'target')::numeric, 0) >= 50 then codes := codes || 'drill50'::text; end if;
  if p_game = 'spin' and coalesce((d->>'place')::int, 0) = 1 then
    codes := codes || 'spin_win'::text;
    if coalesce((d->>'mult')::int, 0) >= 10 then codes := codes || 'spin_x10'::text; end if;
  end if;
  -- serie: ostatnie 11 rund gracza (ta runda jest już zapisana)
  if not ('streak5' = any(own) and 'phoenix' = any(own)) then
    recent := array(select case when b.payout > b.bet then 1 else 0 end from kasyno.bets b where b.user_id = p_uid order by b.id desc limit 11);
    if cardinality(recent) >= 5 and recent[1] + recent[2] + recent[3] + recent[4] + recent[5] = 5 then codes := codes || 'streak5'::text; end if;
    if cardinality(recent) = 11 and x >= 5 and (select sum(v) from unnest(recent[2:11]) v) = 0 then codes := codes || 'phoenix'::text; end if;
  end if;
  if not ('regular' = any(own) and 'veteran' = any(own) and 'marathon' = any(own)) then
    select count(*) into n from kasyno.bets where user_id = p_uid;
    if n >= 100 then codes := codes || 'regular'::text; end if;
    if n >= 1000 then codes := codes || 'veteran'::text; end if;
    if n >= 5000 then codes := codes || 'marathon'::text; end if;
  end if;
  -- liczymy dni tylko przy pierwszym zakładzie danego dnia (żeby nie skanować historii przy każdej rundzie)
  if not ('daily7' = any(own))
     and (select count(*) from (select 1 from kasyno.bets b where b.user_id = p_uid
          and b.created_at >= ((now() at time zone 'Europe/Warsaw')::date)::timestamp at time zone 'Europe/Warsaw' limit 2) z) = 1
     and (select count(distinct (b.created_at at time zone 'Europe/Warsaw')::date) from kasyno.bets b where b.user_id = p_uid) >= 7 then
    codes := codes || 'daily7'::text;
  end if;
  if not ('all_games' = any(own)) and
     (select count(distinct game) from kasyno.bets where user_id = p_uid) >= (select count(*) from jsonb_object_keys(kasyno.game_names())) then
    codes := codes || 'all_games'::text;
  end if;
  select wagered, balance into w, bal from kasyno.users where id = p_uid;
  if w >= 5000000 then codes := codes || 'vip_czart'::text; end if;
  if w >= 25000000 then codes := codes || 'vip_demon'::text; end if;
  if w >= 100000000 then codes := codes || 'vip_lord'::text; end if;
  if bal >= 10000000 then codes := codes || 'rich'::text; end if;
  foreach c in array codes loop
    if not (c = any(own)) then perform kasyno.ach_grant(p_uid, c); end if;
  end loop;
end $$;

drop function if exists kasyno.ach_json(bigint);
/** Lista osiągnięć gracza z postępem, nagrodami i podsumowaniem (punkty, tytuł, wyróżniona odznaka). */
create or replace function kasyno.ach_json(p_uid bigint, p_full boolean default true) returns jsonb
language plpgsql stable set search_path = '' as $$
declare u kasyno.users; nb bigint; ng bigint; nd bigint; na bigint; tot bigint; pts int; list jsonb; ttl jsonb; nxt jsonb;
begin
  select * into u from kasyno.users where id = p_uid;
  select count(*) into tot from kasyno.users where is_approved;
  select count(*) into na from kasyno.user_achievements where user_id = p_uid;
  if p_full then
    select count(*), count(distinct game), count(distinct (created_at at time zone 'Europe/Warsaw')::date) into nb, ng, nd
    from kasyno.bets where user_id = p_uid;
  end if;
  select coalesce(jsonb_agg(a.value || jsonb_build_object(
      'unlockedAt', kasyno.ms(ua.unlocked_at),
      'claimed', ua.claimed_at is not null,
      'reward', kasyno.ach_reward(a.value->>'r'),
      'points', kasyno.ach_points(a.value->>'r'),
      'pct', round(100.0 * (select count(*) from kasyno.user_achievements x where x.code = a.value->>'code') / greatest(1, tot)),
      'progress', case when p_full and ua.unlocked_at is null then case a.value->>'code'
          when 'regular' then jsonb_build_array(nb, 100) when 'veteran' then jsonb_build_array(nb, 1000)
          when 'marathon' then jsonb_build_array(nb, 5000) when 'daily7' then jsonb_build_array(nd, 7)
          when 'all_games' then jsonb_build_array(ng, (select count(*) from jsonb_object_keys(kasyno.game_names())))
          when 'collector10' then jsonb_build_array(na, 10) when 'collector25' then jsonb_build_array(na, 25)
          when 'chatter' then jsonb_build_array(u.chat_count, 50)
          when 'rich' then jsonb_build_array(u.balance / 100, 100000)
          when 'vip_czart' then jsonb_build_array(u.wagered / 100, 50000)
          when 'vip_demon' then jsonb_build_array(u.wagered / 100, 250000)
          when 'vip_lord' then jsonb_build_array(u.wagered / 100, 1000000) end end) order by a.ord), '[]'::jsonb)
    into list
  from jsonb_array_elements(kasyno.ach_list()) with ordinality a(value, ord)
  left join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code';
  select coalesce(sum(kasyno.ach_points(a.value->>'r')), 0) into pts
  from jsonb_array_elements(kasyno.ach_list()) a join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code';
  select value into ttl from jsonb_array_elements(kasyno.ach_titles()) where (value->>'from')::int <= pts order by (value->>'from')::int desc limit 1;
  select value into nxt from jsonb_array_elements(kasyno.ach_titles()) where (value->>'from')::int > pts order by (value->>'from')::int limit 1;
  return jsonb_build_object('list', list, 'points', pts,
    'maxPoints', (select sum(kasyno.ach_points(value->>'r')) from jsonb_array_elements(kasyno.ach_list())),
    'title', ttl->>'name', 'titleFrom', (ttl->>'from')::int, 'next', nxt, 'badge', u.badge,
    'toClaim', (select coalesce(sum(kasyno.ach_reward(a.value->>'r')), 0) from jsonb_array_elements(kasyno.ach_list()) a
                join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code' and ua.claimed_at is null));
end $$;

create or replace function public.dk_achievements(p_token text default null, p_user text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token); target bigint; nm text; j jsonb;
begin
  if p_user is not null and kasyno.viewer(p_token) is null then perform kasyno.fail('Zaloguj się, aby oglądać profile graczy'); end if;
  if p_user is not null then select id, username into target, nm from kasyno.users where lower(username) = lower(p_user);
  else target := uid; select username into nm from kasyno.users where id = uid; end if;
  if target is null then perform kasyno.fail('Zaloguj się albo podaj gracza'); end if;
  j := kasyno.ach_json(target, target = uid);
  if target is distinct from uid then j := j - 'toClaim'; end if;
  return jsonb_build_object('username', nm, 'achievements', j->'list', 'summary', j - 'list', 'me', target = uid);
end $$;

/** Odbiór nagród za osiągnięcia (jednej albo wszystkich naraz). */
create or replace function public.dk_ach_claim(p_token text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); total bigint := 0; n int := 0; r record;
begin
  for r in select ua.code, a.value->>'r' rr from kasyno.user_achievements ua
           join jsonb_array_elements(kasyno.ach_list()) a on a.value->>'code' = ua.code
           where ua.user_id = u.id and ua.claimed_at is null and (p_code is null or ua.code = p_code) loop
    total := total + kasyno.ach_reward(r.rr); n := n + 1;
    update kasyno.user_achievements set claimed_at = now() where user_id = u.id and code = r.code;
  end loop;
  if n = 0 then perform kasyno.fail('Nie masz nagród do odebrania'); end if;
  if total > 0 then perform kasyno.adjust(u.id, total, 'achievement', 'Nagrody za osiągnięcia (' || n || ')', null); end if;
  return jsonb_build_object('claimed', n, 'amount', total, 'user', kasyno.user_json(u.id));
end $$;

/** Wyróżniona odznaka przy nicku (tylko zdobyta; null = brak). */
create or replace function public.dk_ach_feature(p_token text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); ic text;
begin
  if p_code is not null then
    if not exists (select 1 from kasyno.user_achievements where user_id = u.id and code = p_code) then
      perform kasyno.fail('Najpierw zdobądź to osiągnięcie'); end if;
    select value->>'icon' into ic from jsonb_array_elements(kasyno.ach_list()) where value->>'code' = p_code;
  end if;
  update kasyno.users set badge = p_code where id = u.id;
  return jsonb_build_object('badge', p_code, 'icon', ic);
end $$;

/** Znaczki przy nickach: prestiż i wyróżniona odznaka (dla zalogowanych). */
create or replace function public.dk_nick_marks(p_token text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(u.username, jsonb_build_object('p', u.prestige,
           'b', (select a.value->>'icon' from jsonb_array_elements(kasyno.ach_list()) a where a.value->>'code' = u.badge),
           'bn', (select a.value->>'name' from jsonb_array_elements(kasyno.ach_list()) a where a.value->>'code' = u.badge))), '{}'::jsonb)
  from kasyno.users u where (u.prestige > 0 or u.badge is not null) and u.is_approved and kasyno.viewer(p_token) is not null
$$;

-- ═══════════════════════════ STATYSTYKI GRACZA ═══════════════════════════
create or replace function public.dk_my_stats(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  return jsonb_build_object(
    'totals', (select jsonb_build_object('rounds', count(*), 'bet', coalesce(sum(bet), 0), 'payout', coalesce(sum(payout), 0),
                 'wins', count(*) filter (where payout > bet), 'first', kasyno.ms(min(created_at)),
                 'bestWin', coalesce(max(payout - bet), 0), 'bestX', coalesce(max(case when bet > 0 then payout::numeric / bet end), 0))
               from kasyno.bets where user_id = u.id and created_at >= coalesce(greatest(u.prestige_at, u.stats_from), '-infinity')),
    'games', coalesce((select jsonb_agg(g order by g.rounds desc) from (
        select game, count(*) rounds, sum(bet) bet, sum(payout) payout, count(*) filter (where payout > bet) wins,
               max(payout - bet) best_win, max(case when bet > 0 then round(payout::numeric / bet, 2) end) best_x
        from kasyno.bets where user_id = u.id and created_at >= coalesce(greatest(u.prestige_at, u.stats_from), '-infinity') group by game) g), '[]'::jsonb),
    'balance', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'balance', d.bal) order by d.day) from (
        select distinct on (date_trunc('day', created_at at time zone 'Europe/Warsaw'))
               to_char(date_trunc('day', created_at at time zone 'Europe/Warsaw'), 'YYYY-MM-DD') as day, balance_after bal
        from kasyno.transactions where user_id = u.id and created_at > now() - interval '30 days'
        order by date_trunc('day', created_at at time zone 'Europe/Warsaw'), id desc) d), '[]'::jsonb),
    'achievements', (select count(*) from kasyno.user_achievements where user_id = u.id),
    'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ WYZWANIA TYGODNIOWE ═══════════════════════════
-- Tydzień od poniedziałku 00:00 (czas polski). Kategorie liczone z historii zakładów, nagrody wypłacane automatycznie.
create or replace function kasyno.week_start(p_at timestamptz default now()) returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('week', p_at at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw'
$$;

create or replace function kasyno.challenge_kinds() returns jsonb
language sql immutable set search_path = '' as $$
  -- Celowo bez wyzwań „na ilość” (rundy, obrót) – nie da się ich wygrać zostawiając grę na autopilocie.
  -- "since": od którego tygodnia kategoria obowiązuje (żeby nie wypłacać nagród wstecz).
  select '[{"kind":"mult","name":"Największy mnożnik","desc":"Najwyższa wygrana względem stawki (stawka min. 1 ŻK, automaty się nie liczą)"},
           {"kind":"win","name":"Największa wygrana","desc":"Najwięcej wygrane na czysto w jednej rundzie (liczą się wszystkie gry, także automaty)"},
           {"kind":"loss","name":"Najwięcej przegrane","desc":"Największy bilans na minusie w tygodniu (postawione minus wygrane)","since":"2026-11-30"}]'::jsonb
$$;

/** Ranking kategorii w tygodniu [p_from, p_to): user_id, username, value, place.
    Ten sam wynik = to samo miejsce (ex aequo), następne miejsce jest pomijane (1, 1, 3). */
drop function if exists kasyno.challenge_rank(text, timestamptz, timestamptz);
create function kasyno.challenge_rank(p_kind text, p_from timestamptz, p_to timestamptz)
returns table(user_id bigint, username text, value numeric, place bigint)
language sql stable set search_path = '' as $$
  select x.user_id, u.username, x.value, rank() over (order by x.value desc) from (
    select b.user_id,
           case p_kind when 'mult' then max(case when b.bet >= 100 and b.game not in ('slots', 'zule', 'nvp', 'forge') then round(b.payout::numeric / b.bet, 2) end)
                       when 'win' then max(b.payout - b.bet)::numeric
                       when 'loss' then sum(b.bet - b.payout)::numeric
                       when 'wagered' then sum(b.bet)::numeric
                       else count(*)::numeric end as value,
           min(b.id) first_id
    from kasyno.bets b where b.created_at >= p_from and b.created_at < p_to group by b.user_id) x
  join kasyno.users u on u.id = x.user_id
  where x.value is not null and x.value > 0
  order by x.value desc, x.first_id
$$;

/** Nagroda (ŻK) za miejsce 1–3 w kategorii; ustawienia: {"mult":[2000,1000,500], ...}. */
create or replace function kasyno.challenge_prize(p_kind text, p_place bigint) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(case jsonb_typeof(p) when 'array' then (p->>(p_place::int - 1))::numeric
                                       when 'number' then case when p_place = 1 then (p #>> '{}')::numeric end end, 0)
  from (select kasyno.settings_all()->'challengePrizes'->p_kind p) x
$$;

/** Wypłata nagród za zakończone tygodnie (dwa ostatnie, jeśli jeszcze nie wypłacone): miejsca 1–3, ex aequo każdy dostaje nagrodę za swoje miejsce. */
create or replace function kasyno.challenge_settle() returns void
language plpgsql set search_path = '' as $$
declare ws timestamptz; k jsonb; prize numeric; w record; i int;
begin
  for i in 1..2 loop
    ws := kasyno.week_start() - make_interval(weeks => i);
    for k in select value from jsonb_array_elements(kasyno.challenge_kinds()) loop
      continue when k ? 'since' and ws::date < (k->>'since')::date;
      -- znacznik „rozliczone” – przy dwóch równoczesnych wywołaniach tylko jedno wypłaci nagrody
      insert into kasyno.challenge_settled(week_start, kind) values (ws::date, k->>'kind') on conflict do nothing;
      continue when not found;
      for w in select * from kasyno.challenge_rank(k->>'kind', ws, ws + interval '1 week') r where r.place <= 3 loop
        prize := kasyno.challenge_prize(k->>'kind', w.place);
        insert into kasyno.challenge_awards(week_start, kind, user_id, place, value, amount)
        values (ws::date, k->>'kind', w.user_id, w.place, w.value, round(prize * 100));
        if prize > 0 then
          perform kasyno.adjust(w.user_id, round(prize * 100)::bigint, 'bonus', 'Wyzwanie tygodnia: ' || (k->>'name') || ' – ' || w.place || '. miejsce', null);
        end if;
        perform kasyno.notify(w.user_id, 'challenge',
          case w.place when 1 then '🏆 Wygrałeś wyzwanie: ' when 2 then '🥈 2. miejsce w wyzwaniu: ' else '🥉 3. miejsce w wyzwaniu: ' end || (k->>'name'),
          case when prize > 0 then 'Nagroda ' || trim_scale(prize) || ' ŻK jest już na Twoim koncie.' else 'Gratulacje!' end, '#/challenges');
        if w.place = 1 then perform kasyno.ach_grant(w.user_id, 'champion'); end if;
      end loop;
    end loop;
  end loop;
end $$;

create or replace function public.dk_challenges(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token); ws timestamptz := kasyno.week_start(); k jsonb; res jsonb := '[]'; top jsonb; me jsonb;
        seen boolean := kasyno.viewer(p_token) is not null;
begin
  perform kasyno.challenge_settle();
  for k in select value from jsonb_array_elements(kasyno.challenge_kinds()) loop
    select coalesce(jsonb_agg(jsonb_build_object('username', r.username, 'av', (select x.avatar_v from kasyno.users x where x.id = r.user_id),
             'value', r.value, 'place', r.place, 'mine', r.user_id = uid)), '[]'::jsonb)
      into top from (select * from kasyno.challenge_rank(k->>'kind', ws, ws + interval '1 week') where seen limit 10) r;
    select jsonb_build_object('rank', r.place, 'value', r.value) into me
      from kasyno.challenge_rank(k->>'kind', ws, ws + interval '1 week') r where r.user_id = uid;
    res := res || jsonb_build_array(k || jsonb_build_object(
      'prizes', jsonb_build_array(kasyno.challenge_prize(k->>'kind', 1), kasyno.challenge_prize(k->>'kind', 2), kasyno.challenge_prize(k->>'kind', 3)),
      'top', top, 'me', me));
  end loop;
  return jsonb_build_object('weekStart', kasyno.ms(ws), 'weekEnd', kasyno.ms(ws + interval '1 week'), 'kinds', res, 'locked', not seen,
    'last', coalesce((select jsonb_agg(jsonb_build_object('kind', a.kind, 'place', a.place, 'username', u.username, 'av', u.avatar_v, 'value', a.value, 'amount', a.amount,
             'name', coalesce((select value->>'name' from jsonb_array_elements(kasyno.challenge_kinds()) where value->>'kind' = a.kind),
                              case a.kind when 'wagered' then 'Najwięcej postawione' when 'rounds' then 'Najwięcej rund' else a.kind end))
             order by a.kind = 'loss', a.kind = 'win', a.kind, a.place, a.value desc)
             from kasyno.challenge_awards a join kasyno.users u on u.id = a.user_id
             where seen and a.week_start = (ws - interval '1 week')::date), '[]'::jsonb));
end $$;

-- ═══════════════════════════ UCZCIWOŚĆ – dla gracza ═══════════════════════════
create or replace function public.dk_fair_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); f kasyno.fair_seeds;
begin
  insert into kasyno.fair_seeds(user_id, server_seed, client_seed) values (u.id, kasyno.new_seed(), encode(extensions.gen_random_bytes(6), 'hex'))
  on conflict (user_id) do nothing;
  select * into f from kasyno.fair_seeds where user_id = u.id;
  return jsonb_build_object('hash', kasyno.sha256hex(f.server_seed), 'client', f.client_seed, 'nonce', f.nonce,
    'revealed', coalesce((select jsonb_agg(jsonb_build_object('seed', r.server_seed, 'hash', r.server_hash, 'client', r.client_seed,
        'lastNonce', r.last_nonce, 'at', kasyno.ms(r.revealed_at)) order by r.id desc)
        from (select * from kasyno.fair_revealed where user_id = u.id order by id desc limit 20) r), '[]'::jsonb));
end $$;

/** Zmiana ziarna: obecne ziarno serwera zostaje ujawnione, powstaje nowe (nonce od zera). */
create or replace function public.dk_fair_rotate(p_token text default null, p_client text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); f kasyno.fair_seeds; cl text := nullif(btrim(coalesce(p_client, '')), '');
begin
  if cl is not null and cl !~ '^[A-Za-z0-9_-]{1,32}$' then perform kasyno.fail('Ziarno gracza: 1–32 znaki (litery, cyfry, _ lub -)'); end if;
  if exists (select 1 from kasyno.mines_games where user_id = u.id and status = 'running')
     or exists (select 1 from kasyno.tower_games where user_id = u.id and status = 'running')
     or exists (select 1 from kasyno.bj_games where user_id = u.id and phase = 'player')
     or exists (select 1 from kasyno.slot_bonus where user_id = u.id) then
    perform kasyno.fail('Najpierw dokończ trwającą grę (Miny, Wieża, Blackjack albo bonus automatu)');
  end if;
  insert into kasyno.fair_seeds(user_id, server_seed, client_seed) values (u.id, kasyno.new_seed(), encode(extensions.gen_random_bytes(6), 'hex'))
  on conflict (user_id) do nothing;
  select * into f from kasyno.fair_seeds where user_id = u.id for update;
  insert into kasyno.fair_revealed(user_id, server_seed, server_hash, client_seed, last_nonce)
  values (u.id, f.server_seed, kasyno.sha256hex(f.server_seed), f.client_seed, f.nonce);
  update kasyno.fair_seeds set server_seed = kasyno.new_seed(), client_seed = coalesce(cl, encode(extensions.gen_random_bytes(6), 'hex')),
         nonce = 0, created_at = now() where user_id = u.id;
  return public.dk_fair_state(p_token);
end $$;

-- ═══════════════════════════ PROFIL GRACZA (publiczny) ═══════════════════════════
/** Profil dowolnego gracza: od kiedy gra, VIP, statystyki, ulubione gry, osiągnięcia i wygrane wyzwania. */
create or replace function public.dk_profile(p_token text default null, p_username text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint := kasyno.viewer(p_token); t kasyno.users; aj jsonb;
begin
  if uid is null then perform kasyno.fail('Zaloguj się, aby oglądać profile graczy'); end if;
  select * into t from kasyno.users where lower(username) = lower(btrim(coalesce(p_username, '')));
  if not found or not t.is_approved then perform kasyno.fail('Nie ma takiego gracza'); end if;
  aj := kasyno.ach_json(t.id, false);
  return jsonb_build_object(
    'username', t.username, 'av', t.avatar_v, 'isAdmin', t.is_admin, 'me', coalesce(t.id = uid, false),
    'createdAt', kasyno.ms(t.created_at), 'lastSeen', kasyno.ms(t.last_seen),
    'online', t.last_seen > now() - interval '5 minutes',
    'balance', t.balance, 'wagered', t.wagered, 'won', t.won, 'vip', kasyno.vip(t.wagered),
    'prestige', t.prestige, 'prestigeAt', kasyno.ms(t.prestige_at), 'statsFrom', kasyno.ms(greatest(t.prestige_at, t.stats_from)),
    'totals', (select jsonb_build_object('rounds', count(*), 'wins', count(*) filter (where payout > bet),
                 'bestWin', coalesce(max(payout - bet), 0), 'bestX', coalesce(max(case when bet > 0 then payout::numeric / bet end), 0))
               from kasyno.bets where user_id = t.id and created_at >= coalesce(greatest(t.prestige_at, t.stats_from), '-infinity')),
    'games', coalesce((select jsonb_agg(g order by g.rounds desc) from (
        select game, count(*) rounds, sum(bet) bet, sum(payout) payout,
               max(case when bet > 0 then round(payout::numeric / bet, 2) end) best_x
        from kasyno.bets where user_id = t.id and created_at >= coalesce(greatest(t.prestige_at, t.stats_from), '-infinity') group by game order by count(*) desc limit 6) g), '[]'::jsonb),
    'biggest', (select jsonb_build_object('game', game, 'bet', bet, 'payout', payout, 'at', kasyno.ms(created_at))
                from kasyno.bets where user_id = t.id and created_at >= coalesce(greatest(t.prestige_at, t.stats_from), '-infinity') and payout > bet order by payout - bet desc, id limit 1),
    'challengeWins', (select count(*) from kasyno.challenge_awards where user_id = t.id and place = 1),
    'achievements', aj->'list', 'achSummary', aj - 'list' - 'toClaim');
end $$;

-- ═══════════════════════════ OSTATNIO GRANE (strona główna) ═══════════════════════════
/** Gry, w które gracz ostatnio grał – od najświeższej, z liczbą rund. */
create or replace function public.dk_recent_games(p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid bigint := kasyno.session_uid(p_token);
begin
  if uid is null then return '{"games":[]}'::jsonb; end if;
  return jsonb_build_object('games', coalesce((select jsonb_agg(g order by g.last desc) from (
    select game, kasyno.ms(max(created_at)) last, count(*) rounds
    from kasyno.bets where user_id = uid group by game order by max(created_at) desc limit 12) g), '[]'::jsonb));
end $$;

-- ═══════════════════════════ AVATARY ═══════════════════════════
/** Ustawia (albo usuwa – pusty p_data) avatar gracza. Obrazek przycina i zmniejsza przeglądarka. */
create or replace function public.dk_avatar_set(p_token text default null, p_data text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); d text := btrim(coalesce(p_data, ''));
begin
  if d = '' then
    delete from kasyno.avatars where user_id = u.id;
    update kasyno.users set avatar_v = 0 where id = u.id;
  else
    if length(d) > 90000 then perform kasyno.fail('Obrazek jest za duży'); end if;
    if d !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$' then perform kasyno.fail('Nieprawidłowy obrazek'); end if;
    if u.avatar_v > (extract(epoch from now()) * 1000)::bigint - 3000 then perform kasyno.fail('Poczekaj chwilę przed kolejną zmianą'); end if;
    insert into kasyno.avatars(user_id, data) values (u.id, d)
    on conflict (user_id) do update set data = excluded.data, updated_at = now();
    update kasyno.users set avatar_v = (extract(epoch from clock_timestamp()) * 1000)::bigint where id = u.id;
  end if;
  return jsonb_build_object('user', kasyno.user_json(u.id));
end $$;

/** Avatary wskazanych graczy (maks. 40 naraz): {nick: {v, data}}. Przeglądarka trzyma je w pamięci według wersji. */
create or replace function public.dk_avatars(p_token text default null, p_names jsonb default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(u.username, jsonb_build_object('v', u.avatar_v, 'data', a.data)), '{}'::jsonb)
  from kasyno.users u join kasyno.avatars a on a.user_id = u.id
  where u.is_approved and kasyno.viewer(p_token) is not null and lower(u.username) in (select lower(x) from jsonb_array_elements_text(case when jsonb_typeof(p_names) = 'array' then p_names else '[]' end) x limit 40)
$$;

-- ═══════════════════════════ POKER SPIN (turniej Texas Hold'em dla 3 graczy) ═══════════════════════════
-- Przebieg: gracz płaci wpisowe i siada przy stole (waiting). Gdy usiądzie 3 graczy albo minie czas oczekiwania,
-- wolne miejsca zajmują boty, a koło losuje mnożnik puli (spinning). Potem turniej (playing): każdy ma 500 żetonów
-- turniejowych, blindy rosną co 2 minuty, gra trwa, aż jeden gracz zbierze wszystko – on wygrywa pulę = wpisowe × mnożnik.
-- Talia każdego rozdania: HMAC(ziarno stołu, "spin:<id>:<numer rozdania>"), mnożnik: nonce 0 – ziarno ujawniamy po turnieju.
create table if not exists kasyno.spin_tables (
  id          bigserial primary key,
  buyin       bigint not null,
  status      text not null default 'waiting',     -- waiting | spinning | playing | finished
  mult        int,
  prize       bigint not null default 0,
  seed        text not null,
  hand_no     int not null default 0,
  level       int not null default 1,
  sb          bigint not null default 10,
  bb          bigint not null default 20,
  button      int,
  stage       text,                                 -- preflop | flop | turn | river | done
  deck        int[] not null default '{}',
  board       int[] not null default '{}',
  to_act      int,
  deadline    timestamptz,
  cur_bet     bigint not null default 0,
  min_raise   bigint not null default 0,
  runout      boolean not null default false,
  log         jsonb not null default '[]',
  last_hand   jsonb,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists spin_tables_status on kasyno.spin_tables(status, buyin);
create table if not exists kasyno.spin_seats (
  table_id    bigint not null references kasyno.spin_tables(id) on delete cascade,
  seat        int not null,
  user_id     bigint references kasyno.users(id) on delete cascade,   -- null = bot
  bot_name    text,
  tok         bigint not null default 0,            -- ile wpisowego z żetonów specjalnych (do zwrotu)
  stack       bigint not null default 500,
  hole        int[] not null default '{}',
  street_bet  bigint not null default 0,
  total_bet   bigint not null default 0,
  folded      boolean not null default false,
  allin       boolean not null default false,
  acted       boolean not null default false,
  shown       boolean not null default false,
  place       int,
  payout      bigint,
  timeouts    int not null default 0,
  primary key (table_id, seat)
);
create index if not exists spin_seats_user on kasyno.spin_seats(user_id);
alter table kasyno.spin_tables enable row level security;
alter table kasyno.spin_seats enable row level security;

-- ── karty: 0..51, ranga = c / 4 (0 = dwójka … 12 = as), kolor = c % 4 (pik, kier, karo, trefl) ──
create or replace function kasyno.spin_card(c int) returns text
language sql immutable set search_path = '' as $$
  select (array['2','3','4','5','6','7','8','9','10','J','Q','K','A'])[c / 4 + 1] || (array['S','H','D','C'])[c % 4 + 1]
$$;
create or replace function kasyno.spin_cards(a int[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(kasyno.spin_card(x) order by o), '[]'::jsonb) from unnest(a) with ordinality z(x, o)
$$;

/** Siła układu jako liczba (większa = lepsza): kategoria × 13⁵ + pięć rang rozstrzygających. */
create or replace function kasyno.pk_code(p_cat int, k int[]) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v bigint := p_cat; i int;
begin
  for i in 1..5 loop v := v * 13 + coalesce(k[i], 0); end loop;
  return v;
end $$;
/** Najwyższa karta strita w masce rang (bit r = ranga r), -1 gdy brak. Uwzględnia strit od asa (A-2-3-4-5). */
create or replace function kasyno.pk_straight(m int) returns int
language plpgsql immutable set search_path = '' as $$
declare hi int;
begin
  for hi in reverse 12..4 loop
    if (m >> (hi - 4)) & 31 = 31 then return hi; end if;
  end loop;
  if m & 4111 = 4111 then return 3; end if;
  return -1;
end $$;
/** Najlepszy układ 5 kart z podanych (2–7 kart). */
create or replace function kasyno.pk_eval(p_cards int[]) returns bigint
language plpgsql immutable set search_path = '' as $$
declare cnt int[] := array_fill(0, array[13]); sc int[] := array_fill(0, array[4]); sm int[] := array_fill(0, array[4]);
        m int := 0; c int; r int; s int; fs int := -1; hi int; k int[] := '{}'; q int; t int; p1 int; p2 int;
begin
  foreach c in array coalesce(p_cards, '{}'::int[]) loop
    r := c / 4; s := c % 4;
    cnt[r + 1] := cnt[r + 1] + 1; sc[s + 1] := sc[s + 1] + 1;
    sm[s + 1] := sm[s + 1] | (1 << r); m := m | (1 << r);
  end loop;
  for s in 0..3 loop if sc[s + 1] >= 5 then fs := s; end if; end loop;
  if fs >= 0 then
    hi := kasyno.pk_straight(sm[fs + 1]);
    if hi >= 0 then return kasyno.pk_code(8, array[hi]); end if;
  end if;
  for r in reverse 12..0 loop
    if cnt[r + 1] = 4 then q := r; exit; end if;
  end loop;
  if q is not null then
    for r in reverse 12..0 loop if r <> q and cnt[r + 1] > 0 then k := array[r]; exit; end if; end loop;
    return kasyno.pk_code(7, array[q] || k);
  end if;
  for r in reverse 12..0 loop
    if cnt[r + 1] = 3 and t is null then t := r;
    elsif cnt[r + 1] >= 2 then
      if p1 is null then p1 := r; elsif p2 is null then p2 := r; end if;
    end if;
  end loop;
  if t is not null and p1 is not null then return kasyno.pk_code(6, array[t, p1]); end if;
  if fs >= 0 then
    for r in reverse 12..0 loop
      if sm[fs + 1] & (1 << r) <> 0 and cardinality(k) < 5 then k := k || r; end if;
    end loop;
    return kasyno.pk_code(5, k);
  end if;
  hi := kasyno.pk_straight(m);
  if hi >= 0 then return kasyno.pk_code(4, array[hi]); end if;
  if t is not null then
    for r in reverse 12..0 loop if r <> t and cnt[r + 1] > 0 and cardinality(k) < 2 then k := k || r; end if; end loop;
    return kasyno.pk_code(3, array[t] || k);
  end if;
  if p2 is not null then
    for r in reverse 12..0 loop if r <> p1 and r <> p2 and cnt[r + 1] > 0 and cardinality(k) < 1 then k := k || r; end if; end loop;
    return kasyno.pk_code(2, array[p1, p2] || k);
  end if;
  if p1 is not null then
    for r in reverse 12..0 loop if r <> p1 and cnt[r + 1] > 0 and cardinality(k) < 3 then k := k || r; end if; end loop;
    return kasyno.pk_code(1, array[p1] || k);
  end if;
  for r in reverse 12..0 loop if cnt[r + 1] > 0 and cardinality(k) < 5 then k := k || r; end if; end loop;
  return kasyno.pk_code(0, k);
end $$;
/** Nazwa układu po polsku. */
create or replace function kasyno.pk_name(v bigint) returns text
language sql immutable set search_path = '' as $$
  select case v / 371293
    when 8 then case when (v / 28561) % 13 = 12 then 'Poker królewski' else 'Poker' end
    when 7 then 'Kareta ' || g
    when 6 then 'Full'
    when 5 then 'Kolor'
    when 4 then 'Strit'
    when 3 then 'Trójka ' || g
    when 2 then 'Dwie pary'
    when 1 then 'Para ' || g
    else 'Wysoka karta' end
  from (select (array['dwójek','trójek','czwórek','piątek','szóstek','siódemek','ósemek','dziewiątek','dziesiątek','waletów','dam','króli','asów'])[(v / 28561) % 13 + 1] g) x
$$;

/** Mała ciemna na danym poziomie (duża = 2 × mała). Poziom rośnie co 2 minuty turnieju. */
create or replace function kasyno.spin_sb(p_level int) returns bigint
language sql immutable set search_path = '' as $$
  select (array[10,15,20,30,40,50,60,80,100,150,200,300,400,500,700,1000,1500,2000])[least(greatest(p_level, 1), 18)]::bigint
$$;
/** Mnożnik puli z liczby 0..99 999: ×2 75%, ×3 15%, ×5 7%, ×10 2,5%, ×25 0,4%, ×100 0,09%, ×1000 0,01%. */
create or replace function kasyno.spin_mult_of(r int) returns int
language sql immutable set search_path = '' as $$
  select case when r < 75000 then 2 when r < 90000 then 3 when r < 97000 then 5 when r < 99500 then 10
              when r < 99900 then 25 when r < 99990 then 100 else 1000 end
$$;

-- ── boty ──
/** Siła startowej ręki (wzór Chena: od ok. −1 do 20). */
create or replace function kasyno.spin_chen(h int[]) returns numeric
language plpgsql immutable set search_path = '' as $$
declare r1 int := greatest(h[1] / 4, h[2] / 4); r2 int := least(h[1] / 4, h[2] / 4); v numeric; gap int;
begin
  v := case r1 when 12 then 10 when 11 then 8 when 10 then 7 when 9 then 6 else (r1 + 2) / 2.0 end;
  if r1 = r2 then return greatest(v * 2, 5); end if;
  if h[1] % 4 = h[2] % 4 then v := v + 2; end if;
  gap := r1 - r2 - 1;
  v := v - case gap when 0 then 0 when 1 then 1 when 2 then 2 when 3 then 4 else 5 end;
  if gap <= 1 and r1 < 10 then v := v + 1; end if;
  return v;
end $$;
/** Siła ręki po flopie (0..1): układ zrobiony kartami gracza, para wysoka/niska, dobieranie do koloru i strita. */
create or replace function kasyno.spin_strength(h int[], b int[]) returns numeric
language plpgsql immutable set search_path = '' as $$
declare me bigint := kasyno.pk_eval(h || b); bd bigint := kasyno.pk_eval(b); cm int; cb int; p int; bmax int := -1; c int;
        hs numeric; al int[] := h || b; s int; n int; m int := 0; hm int := 0; i int;
begin
  cm := me / 371293; cb := bd / 371293;
  foreach c in array b loop bmax := greatest(bmax, c / 4); end loop;
  if cm > cb then
    if cm >= 4 then hs := 0.92;
    elsif cm = 3 then hs := 0.88;
    elsif cm = 2 then hs := 0.78;
    else
      p := (me / 28561) % 13;
      hs := case when p >= bmax then 0.68 when p >= bmax - 3 then 0.5 else 0.38 end;
    end if;
  elsif cm >= 4 then hs := 0.3;
  else hs := case when greatest(h[1] / 4, h[2] / 4) >= 11 then 0.2 else 0.12 end;
  end if;
  if cardinality(b) < 5 and hs < 0.45 then
    for s in 0..3 loop
      n := 0;
      foreach c in array al loop if c % 4 = s then n := n + 1; end if; end loop;
      if n = 4 and (h[1] % 4 = s or h[2] % 4 = s) then hs := greatest(hs, 0.44); end if;
    end loop;
    foreach c in array al loop m := m | (1 << (c / 4)); end loop;
    foreach c in array h loop hm := hm | (1 << (c / 4)); end loop;
    for i in 1..8 loop
      if (m >> i) & 15 = 15 and (hm >> i) & 15 <> 0 then hs := greatest(hs, 0.4); end if;
    end loop;
  end if;
  return hs;
end $$;
/** Decyzja bota: fold / check / call / raise (do kwoty amt) / allin. Losowość: zwykły generator (nie ziarno stołu). */
create or replace function kasyno.spin_bot_decide(p_tid bigint, p_seat int, out act text, out amt bigint)
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; s kasyno.spin_seats; to_call bigint; pot bigint; n int; eff bigint; bbs numeric; ch numeric;
        hs numeric; odds numeric; rnd numeric := random(); maxt bigint; thr numeric;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  select * into s from kasyno.spin_seats where table_id = p_tid and seat = p_seat;
  to_call := least(greatest(t.cur_bet - s.street_bet, 0), s.stack);
  select coalesce(sum(total_bet), 0) into pot from kasyno.spin_seats where table_id = p_tid;
  select count(*) into n from kasyno.spin_seats where table_id = p_tid and place is null and not folded;
  eff := least(s.stack + s.street_bet, coalesce((select max(stack + street_bet) from kasyno.spin_seats
                                                 where table_id = p_tid and seat <> p_seat and place is null and not folded), 0));
  bbs := eff::numeric / greatest(t.bb, 1);
  maxt := s.street_bet + s.stack;
  if t.stage = 'preflop' then
    ch := kasyno.spin_chen(s.hole) + case when n = 2 then 1.5 else 0 end;
    if bbs <= 12 then                                    -- krótki stos: all-in albo pas
      thr := case when t.cur_bet > t.bb then (case when to_call * 2 >= s.stack then 9 else 8 end)
                  when bbs <= 5 then 4 when bbs <= 8 then 6 else 7.5 end;
      if ch >= thr or (t.cur_bet <= t.bb and rnd < 0.05) then act := 'allin'; return; end if;
      act := case when to_call = 0 then 'check' else 'fold' end; return;
    end if;
    if t.cur_bet <= t.bb then                            -- nikt jeszcze nie podbił
      thr := case when n = 2 then 5 else 7 end;
      if ch >= thr or rnd < 0.08 then
        act := 'raise'; amt := least(maxt, t.bb * 2 + case when rnd < 0.5 then t.bb / 2 else t.bb end); return;
      end if;
      if to_call = 0 then act := 'check'; return; end if;
      if ch >= 4 and to_call <= t.sb then act := 'call'; return; end if;
      act := 'fold'; return;
    end if;
    if ch >= 11 or (ch >= 9 and rnd < 0.3) then act := 'raise'; amt := least(maxt, t.cur_bet * 3); return; end if;
    thr := case when n = 2 then 6.5 else 8 end;
    if ch >= thr or (to_call <= t.bb and ch >= 5) then act := 'call'; return; end if;
    act := case when to_call = 0 then 'check' else 'fold' end; return;
  end if;
  hs := kasyno.spin_strength(s.hole, t.board);
  if to_call = 0 then
    if hs >= 0.65 or (hs >= 0.38 and rnd < 0.45) or rnd < 0.1 then
      act := 'raise'; amt := least(maxt, greatest(t.bb, round(pot * (0.5 + random() * 0.3))::bigint)); return;
    end if;
    act := 'check'; return;
  end if;
  odds := to_call::numeric / (pot + to_call);
  if hs >= 0.85 and rnd < 0.6 then act := 'raise'; amt := least(maxt, t.cur_bet * 3); return; end if;
  if to_call >= s.stack then
    act := case when hs >= 0.66 or (hs >= 0.5 and odds < 0.3) then 'call' else 'fold' end; return;
  end if;
  if hs >= 0.6 or (hs >= 0.38 and odds <= 0.3) or (hs >= 0.5 and odds <= 0.4) then act := 'call'; return; end if;
  act := 'fold';
end $$;

-- ── przebieg rozdania ──
/** Następny gracz, który musi działać (po miejscu p_after, zgodnie z ruchem wskazówek zegara). */
create or replace function kasyno.spin_next_actor(p_tid bigint, p_after int) returns int
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; k int; st int; s kasyno.spin_seats;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  for k in 1..3 loop
    st := ((p_after - 1 + k) % 3) + 1;
    select * into s from kasyno.spin_seats where table_id = p_tid and seat = st;
    if s.place is null and not s.folded and not s.allin and (not s.acted or s.street_bet < t.cur_bet) then return st; end if;
  end loop;
  return null;
end $$;
/** Następne żywe miejsce (gracz jeszcze w turnieju) po p_after. */
create or replace function kasyno.spin_next_alive(p_tid bigint, p_after int) returns int
language sql stable set search_path = '' as $$
  select seat from kasyno.spin_seats where table_id = p_tid and place is null
  order by (seat - coalesce(p_after, 0) - 1 + 3) % 3 limit 1
$$;
create or replace function kasyno.spin_set_turn(p_tid bigint, p_seat int) returns void
language plpgsql set search_path = '' as $$
declare s kasyno.spin_seats;
begin
  select * into s from kasyno.spin_seats where table_id = p_tid and seat = p_seat;
  update kasyno.spin_tables set to_act = p_seat, deadline = case
      when s.user_id is null then now() + make_interval(secs => 1.7 + random() * 1.8)
      when s.timeouts >= 2 then now() + interval '3 seconds'
      else now() + interval '20 seconds' end
  where id = p_tid;
end $$;
create or replace function kasyno.spin_log(p_tid bigint, p_seat int, p_act text, p_amt bigint) returns void
language sql set search_path = '' as $$
  update kasyno.spin_tables set log = (case when jsonb_array_length(log) >= 40 then log - 0 else log end)
                                      || jsonb_build_array(jsonb_build_object('seat', p_seat, 'a', p_act, 'amt', p_amt, 'st', stage))
  where id = p_tid
$$;

/** Wykładanie kolejnej ulicy (flop / turn / river). */
create or replace function kasyno.spin_next_street(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; k int; nxt text; actor int; can int;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  k := case t.stage when 'preflop' then 3 else 1 end;
  nxt := case t.stage when 'preflop' then 'flop' when 'flop' then 'turn' else 'river' end;
  update kasyno.spin_tables set board = board || deck[1:k], deck = deck[k + 1:], stage = nxt, cur_bet = 0, min_raise = bb, to_act = null
  where id = p_tid;
  update kasyno.spin_seats set street_bet = 0, acted = false where table_id = p_tid;
  select count(*) into can from kasyno.spin_seats where table_id = p_tid and place is null and not folded and not allin;
  if can <= 1 then
    update kasyno.spin_seats set shown = true where table_id = p_tid and place is null and not folded;
    update kasyno.spin_tables set runout = true, deadline = now() + interval '2200 milliseconds' where id = p_tid;
    return;
  end if;
  actor := kasyno.spin_next_actor(p_tid, t.button);
  perform kasyno.spin_set_turn(p_tid, actor);
end $$;

/** Koniec rozdania: podział puli (z pulami pobocznymi), odpadnięcia, przerwa przed kolejnym rozdaniem. */
create or replace function kasyno.spin_end_hand(p_tid bigint, p_showdown boolean) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; lv bigint; prev bigint := 0; amt bigint; best bigint; nw int; share bigint; rem bigint;
        won jsonb := '{}'; s record; fb boolean; alive int; pl int; summary jsonb; pots jsonb := '[]';
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  if p_showdown then
    update kasyno.spin_seats set shown = true where table_id = p_tid and place is null and not folded;
  end if;
  for lv in select distinct total_bet from kasyno.spin_seats where table_id = p_tid and total_bet > 0 order by 1 loop
    select coalesce(sum(least(total_bet, lv) - least(total_bet, prev)), 0) into amt from kasyno.spin_seats where table_id = p_tid;
    -- do tej części puli mają prawo gracze w rozdaniu, którzy dołożyli co najmniej do tego poziomu
    fb := not exists (select 1 from kasyno.spin_seats where table_id = p_tid and place is null and not folded and total_bet >= lv);
    select max(case when p_showdown then kasyno.pk_eval(hole || t.board) else 0 end) into best
    from kasyno.spin_seats where table_id = p_tid and place is null and not folded and (total_bet >= lv or fb);
    select count(*) into nw from kasyno.spin_seats where table_id = p_tid and place is null and not folded and (total_bet >= lv or fb)
      and (case when p_showdown then kasyno.pk_eval(hole || t.board) else 0 end) = best;
    share := amt / nw; rem := amt - share * nw;
    for s in select seat from kasyno.spin_seats where table_id = p_tid and place is null and not folded and (total_bet >= lv or fb)
               and (case when p_showdown then kasyno.pk_eval(hole || t.board) else 0 end) = best
             order by (seat - t.button - 1 + 3) % 3 loop
      won := jsonb_set(won, array[s.seat::text], to_jsonb(coalesce((won ->> s.seat::text)::bigint, 0) + share + rem));
      rem := 0;                                          -- reszta z podziału: pierwszy zwycięzca za przyciskiem
    end loop;
    if amt > 0 then pots := pots || jsonb_build_array(amt); end if;
    prev := lv;
  end loop;
  for s in select key, value from jsonb_each_text(won) loop
    update kasyno.spin_seats set stack = stack + s.value::bigint where table_id = p_tid and seat = s.key::int;
  end loop;
  select jsonb_agg(jsonb_build_object(
      'seat', x.seat, 'won', coalesce((won ->> x.seat::text)::bigint, 0), 'bet', x.total_bet, 'folded', x.folded,
      'cards', case when x.shown then kasyno.spin_cards(x.hole) else '[]'::jsonb end,
      'hand', case when x.shown and cardinality(t.board) >= 3 then kasyno.pk_name(kasyno.pk_eval(x.hole || t.board)) end) order by x.seat)
    into summary from kasyno.spin_seats x where x.table_id = p_tid and x.place is null;
  -- odpadnięcia: kto zaczął rozdanie z większym stosem, zajmuje wyższe miejsce
  select count(*) into alive from kasyno.spin_seats where table_id = p_tid and place is null;
  pl := alive;
  for s in select seat from kasyno.spin_seats where table_id = p_tid and place is null and stack = 0 order by total_bet, seat desc loop
    update kasyno.spin_seats set place = pl where table_id = p_tid and seat = s.seat;
    pl := pl - 1;
  end loop;
  update kasyno.spin_tables set stage = 'done', to_act = null, runout = false,
         deadline = now() + case when p_showdown then interval '6500 milliseconds' else interval '3500 milliseconds' end,
         last_hand = jsonb_build_object('hand', t.hand_no, 'board', kasyno.spin_cards(t.board), 'showdown', p_showdown,
                                        'pots', pots, 'seats', coalesce(summary, '[]'::jsonb))
  where id = p_tid;
end $$;

/** Po każdym ruchu: następny gracz, następna ulica, all-in (dokładanie kart) albo koniec rozdania. */
create or replace function kasyno.spin_advance(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; live int; can int; nxt int;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  select count(*) into live from kasyno.spin_seats where table_id = p_tid and place is null and not folded;
  if live <= 1 then perform kasyno.spin_end_hand(p_tid, false); return; end if;
  nxt := kasyno.spin_next_actor(p_tid, t.to_act);
  if nxt is not null then perform kasyno.spin_set_turn(p_tid, nxt); return; end if;
  select count(*) into can from kasyno.spin_seats where table_id = p_tid and place is null and not folded and not allin;
  if can <= 1 and t.stage <> 'river' then
    update kasyno.spin_seats set shown = true where table_id = p_tid and place is null and not folded;
    update kasyno.spin_tables set runout = true, to_act = null, deadline = now() + interval '2200 milliseconds' where id = p_tid;
    return;
  end if;
  -- ulica zamknięta: krótka pauza (żetony lecą do puli), dopiero potem kolejne karty albo pokazanie kart (spin_tick)
  update kasyno.spin_tables set to_act = null, deadline = now() + interval '1300 milliseconds' where id = p_tid;
end $$;

/** Ruch gracza albo bota. Nieprawidłowe ruchy bota/automatu są poprawiane (np. „sprawdź” bez stawki → „czekaj”). */
create or replace function kasyno.spin_act(p_tid bigint, p_seat int, p_act text, p_amt bigint default null) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; s kasyno.spin_seats; to_call bigint; put bigint; tgt bigint; maxt bigint; others int; a text := p_act;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  select * into s from kasyno.spin_seats where table_id = p_tid and seat = p_seat;
  to_call := greatest(0, t.cur_bet - s.street_bet);
  maxt := s.street_bet + s.stack;
  select count(*) into others from kasyno.spin_seats
  where table_id = p_tid and seat <> p_seat and place is null and not folded and not allin;
  if a in ('raise', 'allin') and others = 0 then a := case when to_call > 0 then 'call' else 'check' end; end if;
  if a = 'raise' then
    tgt := greatest(coalesce(p_amt, 0), t.cur_bet + greatest(t.min_raise, t.bb));
    if tgt >= maxt then a := 'allin'; end if;
  end if;
  if a = 'call' and to_call = 0 then a := 'check'; end if;
  if a = 'check' and to_call > 0 then a := 'fold'; end if;
  if a = 'allin' then tgt := maxt; end if;
  if a = 'fold' then
    update kasyno.spin_seats set folded = true, acted = true where table_id = p_tid and seat = p_seat;
    perform kasyno.spin_log(p_tid, p_seat, 'fold', null);
  elsif a = 'check' then
    update kasyno.spin_seats set acted = true where table_id = p_tid and seat = p_seat;
    perform kasyno.spin_log(p_tid, p_seat, 'check', null);
  elsif a = 'call' then
    put := least(to_call, s.stack);
    update kasyno.spin_seats set stack = stack - put, street_bet = street_bet + put, total_bet = total_bet + put,
           allin = (stack - put = 0), acted = true where table_id = p_tid and seat = p_seat;
    perform kasyno.spin_log(p_tid, p_seat, case when put = s.stack then 'allin' else 'call' end, s.street_bet + put);
  else                                                    -- raise / allin: podbicie do kwoty tgt (łącznie w tej ulicy)
    put := tgt - s.street_bet;
    update kasyno.spin_seats set stack = stack - put, street_bet = tgt, total_bet = total_bet + put,
           allin = (stack - put = 0), acted = true where table_id = p_tid and seat = p_seat;
    if tgt > t.cur_bet then
      update kasyno.spin_tables set min_raise = greatest(min_raise, tgt - cur_bet), cur_bet = tgt where id = p_tid;
      update kasyno.spin_seats set acted = false
      where table_id = p_tid and seat <> p_seat and place is null and not folded and not allin;
    end if;
    perform kasyno.spin_log(p_tid, p_seat, case when put = s.stack then 'allin' when t.cur_bet = 0 then 'bet' else 'raise' end, tgt);
  end if;
  perform kasyno.spin_advance(p_tid);
end $$;

/** Nowe rozdanie: przycisk, ciemne, tasowanie, karty. */
create or replace function kasyno.spin_start_hand(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; lvl int; v_sb bigint; v_bb bigint; btn int; sbs int; bbs int; alive int; d int[]; s record;
        p int := 1; put bigint; actor int;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  lvl := 1 + floor(extract(epoch from now() - coalesce(t.started_at, now())) / 120)::int;
  v_sb := kasyno.spin_sb(lvl); v_bb := v_sb * 2;
  select count(*) into alive from kasyno.spin_seats where table_id = p_tid and place is null;
  if t.button is null then
    select seat into btn from kasyno.spin_seats where table_id = p_tid and place is null order by random() limit 1;
  else
    btn := kasyno.spin_next_alive(p_tid, t.button);
  end if;
  if alive = 2 then sbs := btn; else sbs := kasyno.spin_next_alive(p_tid, btn); end if;
  bbs := kasyno.spin_next_alive(p_tid, sbs);
  update kasyno.spin_seats set hole = '{}', street_bet = 0, total_bet = 0, folded = (place is not null), allin = false,
         acted = false, shown = false where table_id = p_tid;
  -- talia rozdania z ziarna stołu (do sprawdzenia w Uczciwości: ziarno gracza "spin:<id>", nonce = numer rozdania)
  perform kasyno.fair_start(t.seed, 'spin:' || t.id, t.hand_no + 1);
  d := kasyno.shuffle_int(52);
  perform kasyno.fair_stop();
  -- karty: po dwie kolejno, zaczynając od gracza za przyciskiem
  for s in select seat from kasyno.spin_seats where table_id = p_tid and place is null order by (seat - btn - 1 + 3) % 3 loop
    update kasyno.spin_seats set hole = array[d[p], d[p + 1]] where table_id = p_tid and seat = s.seat;
    p := p + 2;
  end loop;
  update kasyno.spin_tables set hand_no = hand_no + 1, level = lvl, sb = v_sb, bb = v_bb, button = btn, stage = 'preflop',
         deck = d[p:], board = '{}', runout = false, log = '[]', min_raise = v_bb, to_act = null
  where id = p_tid;
  put := least(v_sb, (select stack from kasyno.spin_seats where table_id = p_tid and seat = sbs));
  update kasyno.spin_seats set stack = stack - put, street_bet = put, total_bet = put, allin = (stack - put = 0)
  where table_id = p_tid and seat = sbs;
  perform kasyno.spin_log(p_tid, sbs, 'sb', put);
  put := least(v_bb, (select stack from kasyno.spin_seats where table_id = p_tid and seat = bbs));
  update kasyno.spin_seats set stack = stack - put, street_bet = put, total_bet = put, allin = (stack - put = 0)
  where table_id = p_tid and seat = bbs;
  perform kasyno.spin_log(p_tid, bbs, 'bb', put);
  update kasyno.spin_tables set cur_bet = (select max(street_bet) from kasyno.spin_seats where table_id = p_tid) where id = p_tid;
  actor := kasyno.spin_next_actor(p_tid, bbs);
  if actor is null then
    update kasyno.spin_seats set shown = true where table_id = p_tid and place is null;
    update kasyno.spin_tables set runout = true, deadline = now() + interval '2200 milliseconds' where id = p_tid;
  else
    perform kasyno.spin_set_turn(p_tid, actor);
  end if;
end $$;

/** Koniec turnieju: miejsca, wypłata puli zwycięzcy, wpis do historii każdego gracza. */
create or replace function kasyno.spin_finish(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; s record; pl int; names jsonb;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  -- pozostali w grze (gdy odpadli wszyscy ludzie, boty nie muszą dogrywać): miejsca według stosu
  pl := 1;
  for s in select seat from kasyno.spin_seats where table_id = p_tid and place is null order by stack desc, seat loop
    update kasyno.spin_seats set place = pl where table_id = p_tid and seat = s.seat;
    pl := pl + 1;
  end loop;
  update kasyno.spin_seats set payout = case when place = 1 then t.prize else 0 end where table_id = p_tid;
  select jsonb_agg(jsonb_build_object('name', coalesce(x.bot_name, u.username), 'bot', x.user_id is null, 'place', x.place) order by x.place)
    into names from kasyno.spin_seats x left join kasyno.users u on u.id = x.user_id where x.table_id = p_tid;
  perform set_config('kasyno.finfo', '', true);
  for s in select * from kasyno.spin_seats where table_id = p_tid and user_id is not null order by seat loop
    perform kasyno.pay_win(s.user_id, s.payout, 'spin');
    perform kasyno.record_bet(s.user_id, 'spin', t.buyin, s.payout, jsonb_build_object(
      'table', t.id, 'mult', t.mult, 'prize', t.prize, 'place', s.place, 'hands', t.hand_no, 'players', names,
      'fair', jsonb_build_object('seed', t.seed, 'hash', kasyno.sha256hex(t.seed), 'client', 'spin:' || t.id, 'nonce', 0)));
  end loop;
  update kasyno.spin_tables set status = 'finished', finished_at = now(), stage = 'done', to_act = null, deadline = null
  where id = p_tid;
end $$;

/** Start turnieju: boty na wolne miejsca, losowanie mnożnika puli. */
create or replace function kasyno.spin_fill(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; g int; nm text; r int;
        bots text[] := array['Bies Bolek', 'Czart Czesiek', 'Diablica Dorota', 'Rogaty Rysiek', 'Kusy Kazik', 'Belzebub', 'Lilith', 'Smolny Stefan', 'Piekielna Pola'];
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  for g in 1..3 loop
    if not exists (select 1 from kasyno.spin_seats where table_id = p_tid and seat = g) then
      select b into nm from unnest(bots) b
      where b not in (select bot_name from kasyno.spin_seats where table_id = p_tid and bot_name is not null)
      order by random() limit 1;
      insert into kasyno.spin_seats(table_id, seat, user_id, bot_name) values (p_tid, g, null, nm);
    end if;
  end loop;
  perform kasyno.fair_start(t.seed, 'spin:' || t.id, 0);
  r := kasyno.rand_int(100000);
  perform kasyno.fair_stop();
  update kasyno.spin_tables set status = 'spinning', mult = kasyno.spin_mult_of(r), prize = buyin * kasyno.spin_mult_of(r),
         deadline = now() + interval '6 seconds'
  where id = p_tid;
end $$;

/** Postęp stołu według zegara bazy (wywoływany przy każdym pobraniu stanu). */
create or replace function kasyno.spin_tick(p_tid bigint) returns void
language plpgsql set search_path = '' as $$
declare t kasyno.spin_tables; s kasyno.spin_seats; d record; i int;
begin
  for i in 1..40 loop
    select * into t from kasyno.spin_tables where id = p_tid;
    exit when not found or t.status = 'finished' or t.deadline is null or now() < t.deadline;
    if t.status = 'waiting' then
      perform kasyno.spin_fill(p_tid);
    elsif t.status = 'spinning' then
      update kasyno.spin_tables set status = 'playing', started_at = now() where id = p_tid;
      perform kasyno.spin_start_hand(p_tid);
    elsif t.stage = 'done' then
      if (select count(*) from kasyno.spin_seats where table_id = p_tid and place is null) <= 1
         or not exists (select 1 from kasyno.spin_seats where table_id = p_tid and place is null and user_id is not null) then
        perform kasyno.spin_finish(p_tid);
      else
        perform kasyno.spin_start_hand(p_tid);
      end if;
    elsif t.runout or t.to_act is null then            -- dokładanie kart przy all-in albo pauza po zamkniętej ulicy
      if t.stage = 'river' then perform kasyno.spin_end_hand(p_tid, true); else perform kasyno.spin_next_street(p_tid); end if;
    elsif t.to_act is not null then
      select * into s from kasyno.spin_seats where table_id = p_tid and seat = t.to_act;
      if s.user_id is null then
        select * into d from kasyno.spin_bot_decide(p_tid, s.seat);
        perform kasyno.spin_act(p_tid, s.seat, d.act, d.amt);
      else                                                -- czas minął: czekanie albo pas
        update kasyno.spin_seats set timeouts = timeouts + 1 where table_id = p_tid and seat = s.seat;
        perform kasyno.spin_act(p_tid, s.seat, case when t.cur_bet > s.street_bet then 'fold' else 'check' end, null);
      end if;
    else
      exit;
    end if;
  end loop;
end $$;

/** Stan stołu z perspektywy gracza (karty rywali ukryte do pokazania). */
create or replace function kasyno.spin_json(p_tid bigint, p_uid bigint) returns jsonb
language plpgsql stable set search_path = '' as $$
declare t kasyno.spin_tables; me kasyno.spin_seats; my jsonb; to_call bigint; maxt bigint; mint bigint;
begin
  select * into t from kasyno.spin_tables where id = p_tid;
  select * into me from kasyno.spin_seats where table_id = p_tid and user_id = p_uid;
  if me.seat is not null and t.status = 'playing' and t.to_act = me.seat and not t.runout and t.stage <> 'done' then
    to_call := least(greatest(t.cur_bet - me.street_bet, 0), me.stack);
    maxt := me.street_bet + me.stack;
    mint := least(maxt, t.cur_bet + greatest(t.min_raise, t.bb));
    my := jsonb_build_object('toCall', to_call, 'canCheck', to_call = 0, 'minRaise', mint, 'maxRaise', maxt,
      'canRaise', maxt > t.cur_bet and exists (select 1 from kasyno.spin_seats x where x.table_id = p_tid and x.seat <> me.seat
                                                 and x.place is null and not x.folded and not x.allin));
  end if;
  return jsonb_build_object(
    'id', t.id, 'buyin', t.buyin, 'status', t.status, 'mult', case when t.status <> 'waiting' then t.mult end,
    'prize', case when t.status <> 'waiting' then t.prize end,
    'handNo', t.hand_no, 'level', t.level, 'sb', t.sb, 'bb', t.bb,
    'nextLevelAt', case when t.started_at is not null then kasyno.ms(t.started_at + make_interval(secs => 120 * (1 + floor(extract(epoch from now() - t.started_at) / 120)))) end,
    'stage', t.stage, 'board', kasyno.spin_cards(t.board), 'button', t.button, 'toAct', t.to_act,
    'deadline', kasyno.ms(t.deadline), 'runout', t.runout, 'curBet', t.cur_bet,
    'pot', (select coalesce(sum(total_bet), 0) from kasyno.spin_seats where table_id = p_tid),
    'mySeat', me.seat, 'actions', my, 'log', t.log, 'lastHand', t.last_hand,
    'fair', jsonb_build_object('hash', kasyno.sha256hex(t.seed), 'client', 'spin:' || t.id,
                               'seed', case when t.status = 'finished' then t.seed end),
    'seats', (select jsonb_agg(jsonb_build_object(
        'seat', x.seat, 'name', coalesce(x.bot_name, kasyno.nick(p_uid, u.username)), 'bot', x.user_id is null,
        'me', x.user_id is not distinct from p_uid and x.user_id is not null,
        'stack', x.stack, 'bet', x.street_bet, 'folded', x.folded and x.place is null, 'allin', x.allin, 'place', x.place,
        'payout', x.payout, 'away', x.timeouts >= 2,
        'cards', case when cardinality(x.hole) = 0 then '[]'::jsonb
                      when x.user_id = p_uid or x.shown then kasyno.spin_cards(x.hole)
                      when x.folded or x.place is not null or t.stage = 'done' or t.status = 'finished' then '[]'::jsonb
                      else '["??","??"]'::jsonb end,
        'hand', case when (x.user_id = p_uid or x.shown) and cardinality(x.hole) = 2 and cardinality(t.board) >= 3 and not x.folded
                     then kasyno.pk_name(kasyno.pk_eval(x.hole || t.board)) end) order by x.seat)
      from kasyno.spin_seats x left join kasyno.users u on u.id = x.user_id where x.table_id = p_tid),
    'waitUntil', case when t.status = 'waiting' then kasyno.ms(t.deadline) end);
end $$;

/** Aktywny stół gracza (turniej trwa, a gracz jeszcze w nim jest). */
create or replace function kasyno.spin_mine(p_uid bigint) returns bigint
language sql stable set search_path = '' as $$
  select t.id from kasyno.spin_tables t join kasyno.spin_seats s on s.table_id = t.id
  where s.user_id = p_uid and t.status <> 'finished' and s.place is null order by t.id desc limit 1
$$;

create or replace function public.dk_spin_state(p_token text default null, p_table bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid bigint; tid bigint;
begin
  perform kasyno.mp_lock();
  uid := kasyno.session_uid(p_token);
  if uid is not null then
    tid := kasyno.spin_mine(uid);
    if tid is null and p_table is not null and exists (select 1 from kasyno.spin_seats where table_id = p_table and user_id = uid) then
      tid := p_table;
    end if;
  end if;
  if tid is not null then perform kasyno.spin_tick(tid); end if;
  -- porzucone stoły bez ludzi przy stole (np. wszyscy wyszli) – sprzątamy
  delete from kasyno.spin_tables t where t.status = 'finished' and t.finished_at < now() - interval '7 days';
  return jsonb_build_object('now', kasyno.now_ms(),
    'table', case when tid is not null then kasyno.spin_json(tid, uid) end,
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('buyin', t.buyin, 'players', (select count(*) from kasyno.spin_seats s where s.table_id = t.id))
                                  order by t.buyin) from kasyno.spin_tables t where t.status = 'waiting'), '[]'::jsonb),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Wejście do turnieju: wpisowe, miejsce przy stole o tym samym wpisowym (albo nowy stół). */
create or replace function public.dk_spin_join(p_token text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; c bigint; tid bigint; st int; tok bigint;
begin
  perform kasyno.mp_lock();
  u := kasyno.auth(p_token);
  c := kasyno.cents(p_amount);
  perform kasyno.validate_stake(c, 'spin');
  if kasyno.spin_mine(u.id) is not null then perform kasyno.fail('Już grasz w turnieju – najpierw go dokończ'); end if;
  tok := kasyno.take_bet(u.id, c, 'spin');
  select t.id into tid from kasyno.spin_tables t
  where t.status = 'waiting' and t.buyin = c and (select count(*) from kasyno.spin_seats s where s.table_id = t.id) < 3
  order by t.created_at limit 1;
  if tid is null then
    insert into kasyno.spin_tables(buyin, seed, deadline) values (c, kasyno.new_seed(), now() + interval '20 seconds') returning id into tid;
  else
    update kasyno.spin_tables set deadline = greatest(deadline, now() + interval '8 seconds') where id = tid;
  end if;
  select min(g) into st from generate_series(1, 3) g where not exists (select 1 from kasyno.spin_seats where table_id = tid and seat = g);
  insert into kasyno.spin_seats(table_id, seat, user_id, tok) values (tid, st, u.id, tok);
  if (select count(*) from kasyno.spin_seats where table_id = tid) >= 3 then perform kasyno.spin_fill(tid); end if;
  return jsonb_build_object('now', kasyno.now_ms(), 'table', kasyno.spin_json(tid, u.id), 'user', kasyno.user_json(u.id));
end $$;

/** Wyjście przed startem (zwrot wpisowego) albo „graj z botami od razu”. */
create or replace function public.dk_spin_leave(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; tid bigint; s kasyno.spin_seats; t kasyno.spin_tables;
begin
  perform kasyno.mp_lock();
  u := kasyno.auth(p_token);
  tid := kasyno.spin_mine(u.id);
  select * into t from kasyno.spin_tables where id = tid;
  if tid is null or t.status <> 'waiting' then perform kasyno.fail('Turniej już się zaczął – nie można z niego wyjść'); end if;
  select * into s from kasyno.spin_seats where table_id = tid and user_id = u.id;
  delete from kasyno.spin_seats where table_id = tid and seat = s.seat;
  perform kasyno.refund(u.id, t.buyin, 'spin', s.tok);
  if not exists (select 1 from kasyno.spin_seats where table_id = tid) then delete from kasyno.spin_tables where id = tid; end if;
  return jsonb_build_object('now', kasyno.now_ms(), 'table', null, 'user', kasyno.user_json(u.id));
end $$;

create or replace function public.dk_spin_bots(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; tid bigint;
begin
  perform kasyno.mp_lock();
  u := kasyno.auth(p_token);
  tid := kasyno.spin_mine(u.id);
  if tid is null or (select status from kasyno.spin_tables where id = tid) <> 'waiting' then perform kasyno.fail('Turniej już się zaczął'); end if;
  perform kasyno.spin_fill(tid);
  return jsonb_build_object('now', kasyno.now_ms(), 'table', kasyno.spin_json(tid, u.id), 'user', kasyno.user_json(u.id));
end $$;

/** Ruch gracza: fold, check, call, raise (do łącznej kwoty p_amount w tej ulicy), allin. */
create or replace function public.dk_spin_action(p_token text default null, p_action text default null, p_amount bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users; tid bigint; t kasyno.spin_tables; s kasyno.spin_seats; to_call bigint; maxt bigint; mint bigint;
begin
  perform kasyno.mp_lock();
  u := kasyno.auth(p_token);
  tid := kasyno.spin_mine(u.id);
  if tid is null then perform kasyno.fail('Nie grasz teraz w żadnym turnieju'); end if;
  perform kasyno.spin_tick(tid);
  select * into t from kasyno.spin_tables where id = tid;
  select * into s from kasyno.spin_seats where table_id = tid and user_id = u.id;
  if t.status <> 'playing' or t.to_act is distinct from s.seat or t.runout or t.stage = 'done' then
    perform kasyno.fail('Teraz nie Twój ruch');
  end if;
  if p_action not in ('fold', 'check', 'call', 'raise', 'allin') then perform kasyno.fail('Nieznany ruch'); end if;
  to_call := greatest(t.cur_bet - s.street_bet, 0);
  maxt := s.street_bet + s.stack;
  mint := least(maxt, t.cur_bet + greatest(t.min_raise, t.bb));
  if p_action = 'check' and to_call > 0 then perform kasyno.fail('Nie możesz czekać – sprawdź albo spasuj'); end if;
  if p_action = 'raise' then
    if p_amount is null or p_amount < mint then perform kasyno.fail('Minimalne podbicie: do ' || mint); end if;
    if p_amount > maxt then perform kasyno.fail('Masz tylko ' || maxt || ' żetonów turniejowych'); end if;
  end if;
  update kasyno.spin_seats set timeouts = 0 where table_id = tid and seat = s.seat;
  perform kasyno.spin_act(tid, s.seat, p_action, p_amount);
  return jsonb_build_object('now', kasyno.now_ms(), 'table', kasyno.spin_json(tid, u.id), 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ REKLAMY Z NAGRODĄ ═══════════════════════════
/** Gracz obejrzał reklamę „za nagrodę” (AdSense H5 Games). Potwierdzenie przychodzi z przeglądarki, więc pilnujemy
    dziennego limitu i przerwy między reklamami – oszukiwanie się nie opłaca, a żetony i tak nie mają wartości. */
create or replace function public.dk_ad_reward(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); st jsonb := kasyno.ad_status(u.id); amt bigint;
begin
  if st is null then perform kasyno.fail('Reklamy z nagrodą są wyłączone'); end if;
  if not u.is_approved then perform kasyno.fail('Konto czeka na akceptację administratora'); end if;
  if (st->>'left')::int <= 0 then perform kasyno.fail('Limit reklam na dziś wykorzystany – wróć później'); end if;
  if (st->>'nextAt')::bigint > kasyno.ms(now()) then perform kasyno.fail('Następną reklamę obejrzysz za chwilę'); end if;
  amt := (st->>'amount')::bigint;
  insert into kasyno.ad_rewards (user_id, amount) values (u.id, amt);
  perform kasyno.adjust(u.id, amt, 'ad', 'Nagroda za obejrzenie reklamy', null);
  return jsonb_build_object('amount', amt, 'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ PRESTIŻ ═══════════════════════════
/** Prestiż: dostępny dopiero na najwyższym poziomie VIP (Władca Piekieł). Gracz płaci (domyślnie 100 000 ŻK),
    zeruje obrót i wygrane (poziom VIP wraca do Grzesznika), statystyki liczą się od nowa.
    W zamian: jednorazowa nagroda (prestigeReward × nowy poziom), odznaka przy nicku oraz stałe przywileje –
    wyższe bonusy (kasyno.prestige_mult) i wyższa maksymalna stawka (kasyno.prestige_bet_mult).
    Saldo (poza opłatą), historia zakładów, osiągnięcia i wygrane wyzwania zostają. */
create or replace function public.dk_prestige(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
        s jsonb := kasyno.settings_all();
        cost bigint := round(coalesce((s->>'prestigeCost')::numeric, 100000) * 100)::bigint;
        lvl int := u.prestige + 1;
        reward bigint := round(coalesce((s->>'prestigeReward')::numeric, 25000) * 100)::bigint * (u.prestige + 1);
        lv jsonb := kasyno.vip_levels();
        top jsonb := lv -> (jsonb_array_length(lv) - 1);
        need bigint := round((top->>'from')::numeric * 100)::bigint;
begin
  if not u.is_approved then perform kasyno.fail('Konto czeka na akceptację administratora'); end if;
  if u.prestige_at > now() - interval '1 minute' then perform kasyno.fail('Poczekaj chwilę przed kolejnym prestiżem'); end if;
  if u.wagered < need then
    perform kasyno.fail('Prestiż wymaga poziomu VIP ' || (top->>'name') || ' – brakuje jeszcze '
      || replace(trim_scale(round((need - u.wagered) / 100.0, 2))::text, '.', ',') || ' ŻK obrotu');
  end if;
  if u.balance < cost then
    perform kasyno.fail('Prestiż kosztuje ' || replace(trim_scale(round(cost / 100.0, 2))::text, '.', ',') || ' ŻK – masz za mało na koncie');
  end if;
  perform kasyno.adjust(u.id, -cost, 'prestige', 'Prestiż ' || lvl, null);
  update kasyno.users set wagered = 0, won = 0, prestige = lvl, prestige_at = now() where id = u.id;
  if reward > 0 then
    perform kasyno.adjust(u.id, reward, 'prestige', 'Nagroda za prestiż ' || lvl, null);
  end if;
  perform kasyno.notify(u.id, 'prestige', 'Prestiż ' || lvl || '!',
    case when reward > 0 then 'Nagroda: ' || replace(trim_scale(round(reward / 100.0, 2))::text, '.', ',') || ' ŻK. ' else '' end
    || 'Bonusy ×' || replace(trim_scale(kasyno.prestige_mult(lvl))::text, '.', ',')
    || ', maks. stawka ×' || replace(trim_scale(kasyno.prestige_bet_mult(lvl))::text, '.', ',') || '. Poziom VIP wyzerowany.', '#/vip');
  perform kasyno.ach_grant(u.id, 'prestige1');
  return jsonb_build_object('prestige', lvl, 'cost', cost, 'reward', reward, 'user', kasyno.user_json(u.id));
end $$;

/** Odznaki prestiżu wszystkich graczy {nick: poziom} – do rysowania przy nickach (tylko dla zalogowanych). */
create or replace function public.dk_prestige_list(p_token text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(u.username, u.prestige), '{}'::jsonb)
  from kasyno.users u where u.prestige > 0 and u.is_approved and kasyno.viewer(p_token) is not null
$$;

/** Admin usuwa avatar gracza (np. nieodpowiedni obrazek). */
create or replace function public.dk_admin_avatar_remove(p_token text default null, p_user_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token);
begin
  if not exists (select 1 from kasyno.avatars where user_id = p_user_id) then perform kasyno.fail('Ten gracz nie ma avatara'); end if;
  delete from kasyno.avatars where user_id = p_user_id;
  update kasyno.users set avatar_v = 0 where id = p_user_id;
  if p_user_id <> a.id then
    perform kasyno.notify(p_user_id, 'avatar', 'Administrator usunął Twój avatar', 'Możesz ustawić nowy w profilu.', '#/profile');
  end if;
  return '{"ok":true}';
end $$;

-- Reset statystyk przez admina: jeden gracz albo wszyscy. Statystyki, rekordy w profilu i w rankingu wygranych
-- liczą się od tej chwili (historia gier zostaje). Opcjonalnie zeruje też obrót – poziom VIP wraca do początku.
-- Saldo, osiągnięcia i prestiż zostają bez zmian.
create or replace function public.dk_admin_reset_stats(p_token text default null, p_user_id bigint default null,
                                                       p_all boolean default false, p_vip boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); ids bigint[]; i bigint;
begin
  if coalesce(p_all, false) then
    select array_agg(id) into ids from kasyno.users;
  else
    if p_user_id is null or not exists (select 1 from kasyno.users where id = p_user_id) then perform kasyno.fail('Nie ma takiego gracza'); end if;
    ids := array[p_user_id];
  end if;
  update kasyno.users set stats_from = now(),
         wagered = case when p_vip then 0 else wagered end, won = case when p_vip then 0 else won end
  where id = any(ids);
  foreach i in array coalesce(ids, '{}') loop
    if i <> a.id then
      perform kasyno.notify(i, 'stats', 'Administrator zresetował statystyki',
        case when p_all then 'Nowy sezon! ' else '' end || 'Twoje statystyki i rekordy liczą się od nowa.'
          || case when p_vip then ' Obrót też wyzerowano – poziom VIP zaczyna się od początku.' else '' end, '#/stats');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'count', coalesce(cardinality(ids), 0));
end $$;

-- ═══════════════════════════ GRA: baccarat (wspólny but) ═══════════════════════════
-- Jeden but 8 talii (416 kart) dla wszystkich graczy: każde rozdanie zabiera kolejne karty, więc talia naprawdę się
-- wyczerpuje. Nowy but: gdy dojdzie do karty odcinającej (zostaje 60 kart) albo po 2 godzinach od tasowania.
-- Uczciwość: kolejność kart = shuffle_int(416) z HMAC(ziarno buta, "baccarat:<numer buta>:kursor"). Hash ziarna widać
-- przez cały czas gry butem, samo ziarno – po wymianie buta. Pierwsza karta buta jest odkryta i spala tyle kart,
-- ile wynosi jej wartość (figura i 10 → 10).
-- Wypłaty: Gracz 1:1, Bankier 0,95:1 (5% prowizji), Remis 8:1 (Gracz i Bankier wracają), pary 11:1.
create or replace function kasyno.bac_ttl() returns interval
language sql immutable set search_path = '' as $$ select interval '2 hours' $$;

create or replace function kasyno.bac_val(c text) returns int
language sql immutable set search_path = '' as $$
  select case left(c, length(c) - 1) when 'A' then 1 when '10' then 0 when 'J' then 0 when 'Q' then 0 when 'K' then 0
              else left(c, length(c) - 1)::int end
$$;

create or replace function kasyno.bac_total(cards text[]) returns int
language sql immutable set search_path = '' as $$
  select coalesce(sum(kasyno.bac_val(c)), 0)::int % 10 from unnest(cards) c
$$;

create or replace function kasyno.bac_pair(cards text[]) returns boolean
language sql immutable set search_path = '' as $$
  select left(cards[1], length(cards[1]) - 1) = left(cards[2], length(cards[2]) - 1)
$$;

/** Nowy but: tasowanie z ziarna buta, odkrycie pierwszej karty i spalenie kart. */
create or replace function kasyno.bac_new_shoe() returns kasyno.bac_shoes
language plpgsql volatile set search_path = '' as $$
declare s kasyno.bac_shoes; seed text := kasyno.new_seed(); base text[]; perm int[]; v int;
begin
  insert into kasyno.bac_shoes(seed, cards, pos, burn, cut) values (seed, '{}', 1, 0, 357) returning * into s;
  base := array(select r || su from generate_series(1, 8) d,
                  unnest(array['S','H','D','C']) with ordinality su_(su, so),
                  unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) with ordinality r_(r, ro)
                order by d, so, ro);
  perform kasyno.fair_start(seed, 'baccarat', s.id);
  perm := kasyno.shuffle_int(416);
  perform kasyno.fair_stop();
  s.cards := array(select base[perm[i] + 1] from generate_series(1, 416) i);
  v := kasyno.bac_val(s.cards[1]);
  if v = 0 then v := 10; end if;
  s.burn := v;
  s.pos := v + 2;                       -- odkryta karta + v spalonych
  update kasyno.bac_shoes set cards = s.cards, burn = s.burn, pos = s.pos where id = s.id;
  -- stare buty (razem z rozdaniami) trzymamy 60 dni – do sprawdzania w Uczciwości
  delete from kasyno.bac_shoes where ended_at < now() - interval '60 days';
  return s;
end $$;

/** Aktualny but; zużyty albo przeterminowany zamyka i tasuje nowy. */
create or replace function kasyno.bac_current() returns kasyno.bac_shoes
language plpgsql volatile set search_path = '' as $$
declare s kasyno.bac_shoes;
begin
  select * into s from kasyno.bac_shoes where ended_at is null order by id desc limit 1;
  if found and s.pos <= s.cut and s.created_at > now() - kasyno.bac_ttl() then return s; end if;
  -- wymiana buta: jedna naraz
  perform pg_advisory_xact_lock(7212001);
  select * into s from kasyno.bac_shoes where ended_at is null order by id desc limit 1;
  if found and s.pos <= s.cut and s.created_at > now() - kasyno.bac_ttl() then return s; end if;
  if found then
    update kasyno.bac_shoes set ended_at = now(), end_reason = case when s.pos > s.cut then 'cut' else 'time' end
    where ended_at is null;
  end if;
  return kasyno.bac_new_shoe();
end $$;

create or replace function kasyno.bac_view(s kasyno.bac_shoes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'hash', kasyno.sha256hex(s.seed), 'total', 416, 'left', 417 - s.pos, 'toCut', greatest(s.cut - s.pos + 1, 0),
    'first', s.cards[1], 'burned', s.burn, 'hands', s.hands,
    'started', kasyno.ms(s.created_at), 'expires', kasyno.ms(s.created_at + kasyno.bac_ttl()),
    'road', coalesce((select jsonb_agg(jsonb_build_object('w', r.winner, 'p', r.pt, 'b', r.bt, 'pp', r.ppair, 'bp', r.bpair, 'n', r.nat) order by r.id)
                      from kasyno.bac_rounds r where r.shoe_id = s.id), '[]'::jsonb))
$$;

create or replace function kasyno.bac_prev() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'hash', kasyno.sha256hex(x.seed), 'seed', x.seed, 'hands', x.hands,
           'reason', x.end_reason, 'started', kasyno.ms(x.created_at), 'ended', kasyno.ms(x.ended_at)) order by x.id desc), '[]'::jsonb)
  from (select * from kasyno.bac_shoes where ended_at is not null order by id desc limit 5) x
$$;

create or replace function public.dk_bac_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s kasyno.bac_shoes := kasyno.bac_current();   -- osobno: funkcje stable widzą stan sprzed zapytania
begin
  return jsonb_build_object('shoe', kasyno.bac_view(s), 'prev', kasyno.bac_prev(), 'now', kasyno.ms(now()));
end $$;

/** But do sprawdzenia w Uczciwości: ziarno tylko gdy but jest już zamknięty. */
create or replace function public.dk_bac_shoe(p_token text default null, p_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s kasyno.bac_shoes;
begin
  select * into s from kasyno.bac_shoes where id = p_id;
  if not found then perform kasyno.fail('Nie ma takiego buta (stare buty są usuwane po 60 dniach)'); end if;
  return jsonb_build_object('id', s.id, 'hash', kasyno.sha256hex(s.seed), 'seed', case when s.ended_at is not null then s.seed end,
    'ended', s.ended_at is not null);
end $$;

create or replace function public.dk_bac_deal(p_token text default null, p_bets jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  keys text[] := array['player', 'banker', 'tie', 'ppair', 'bpair'];
  k text; amt jsonb; b jsonb := '{}'; c bigint; total bigint := 0;
  s kasyno.bac_shoes; fresh boolean; pos0 int; i int;
  p text[]; bk text[]; pt int; bt int; p3 int; nat boolean := false; w text; pp boolean; bp boolean;
  payout bigint := 0; rid bigint; lines jsonb := '{}';
begin
  if p_bets is null or jsonb_typeof(p_bets) <> 'object' then perform kasyno.fail('Postaw żetony na stole'); end if;
  for k, amt in select key, value from jsonb_each(p_bets) loop
    if not k = any(keys) then perform kasyno.fail('Nieznany zakład: ' || k); end if;
    if jsonb_typeof(amt) <> 'number' then perform kasyno.fail('Nieprawidłowa kwota'); end if;
    c := kasyno.cents((amt #>> '{}')::numeric);
    if c < 0 then perform kasyno.fail('Nieprawidłowa kwota'); end if;
    if c > 0 then b := b || jsonb_build_object(k, c); total := total + c; end if;
  end loop;
  if total = 0 then perform kasyno.fail('Postaw żetony na stole'); end if;
  if b ? 'player' and b ? 'banker' then perform kasyno.fail('Nie można obstawić jednocześnie Gracza i Bankiera'); end if;
  perform kasyno.validate_stake(total, 'baccarat');
  perform kasyno.take_bet(u.id, total, 'baccarat');

  -- karty bierzemy po kolei z wierzchu wspólnego buta (blokada: jedno rozdanie naraz)
  perform kasyno.bac_current();
  select * into s from kasyno.bac_shoes where ended_at is null order by id desc limit 1 for update;
  fresh := s.hands = 0;
  pos0 := s.pos; i := s.pos;
  p := array[s.cards[i], s.cards[i + 2]];
  bk := array[s.cards[i + 1], s.cards[i + 3]];
  i := i + 4;
  pt := kasyno.bac_total(p); bt := kasyno.bac_total(bk);
  pp := kasyno.bac_pair(p); bp := kasyno.bac_pair(bk);
  if pt >= 8 or bt >= 8 then
    nat := true;
  else
    if pt <= 5 then
      p := p || s.cards[i]; i := i + 1;
      p3 := kasyno.bac_val(p[3]);
    end if;
    if (p3 is null and bt <= 5)
       or (p3 is not null and (bt <= 2 or (bt = 3 and p3 <> 8) or (bt = 4 and p3 between 2 and 7)
                               or (bt = 5 and p3 between 4 and 7) or (bt = 6 and p3 between 6 and 7))) then
      bk := bk || s.cards[i]; i := i + 1;
    end if;
    pt := kasyno.bac_total(p); bt := kasyno.bac_total(bk);
  end if;
  w := case when pt > bt then 'P' when bt > pt then 'B' else 'T' end;
  update kasyno.bac_shoes set pos = i, hands = hands + 1 where id = s.id;
  insert into kasyno.bac_rounds(shoe_id, user_id, player, banker, pt, bt, winner, ppair, bpair, nat)
  values (s.id, u.id, p, bk, pt, bt, w, pp, bp, nat) returning id into rid;

  -- wypłaty (z oddaniem stawki)
  for k, amt in select key, value from jsonb_each(b) loop
    c := (amt #>> '{}')::bigint;
    c := case k
      when 'player' then case w when 'P' then c * 2 when 'T' then c else 0 end
      when 'banker' then case w when 'B' then c + floor(c * 0.95)::bigint when 'T' then c else 0 end
      when 'tie' then case when w = 'T' then c * 9 else 0 end
      when 'ppair' then case when pp then c * 12 else 0 end
      when 'bpair' then case when bp then c * 12 else 0 end
    end;
    lines := lines || jsonb_build_object(k, c);
    payout := payout + c;
  end loop;
  perform kasyno.pay_win(u.id, payout, 'baccarat');
  perform kasyno.record_bet(u.id, 'baccarat', total, payout, jsonb_build_object(
    'bets', b, 'wins', lines, 'player', to_jsonb(p), 'banker', to_jsonb(bk), 'pt', pt, 'bt', bt, 'winner', w,
    'ppair', pp, 'bpair', bp, 'natural', nat, 'shoe', s.id, 'pos', pos0,
    'fair', jsonb_build_object('hash', kasyno.sha256hex(s.seed), 'client', 'baccarat', 'nonce', s.id)));
  select * into s from kasyno.bac_shoes where id = s.id;
  return jsonb_build_object(
    'round', jsonb_build_object('id', rid, 'player', to_jsonb(p), 'banker', to_jsonb(bk), 'pt', pt, 'bt', bt, 'winner', w,
      'ppair', pp, 'bpair', bp, 'natural', nat, 'pos', pos0, 'wins', lines, 'fresh', fresh),
    'bet', total, 'payout', payout, 'shoe', kasyno.bac_view(s), 'prev', case when fresh then kasyno.bac_prev() end,
    'user', kasyno.user_json(u.id));
end $$;

-- ═══════════════════════════ RAKEBACK (co tydzień) ═══════════════════════════
-- Zwrot rakebackPct% obrotu (suma stawek rozliczonych zakładów) z poprzedniego tygodnia. Liczony od obrotu, nie od
-- przegranej. W każdej grze oddajemy najwyżej połowę przewagi kasyna tej gry (blackjack ≈ 0,5% → 0,25%, gry z 1% → 0,5%),
-- więc rakeback zmniejsza straty, ale gracz nie może na nim zarobić. Do odebrania przez cały następny tydzień, potem przepada.
create or replace function kasyno.rakeback_pct() returns numeric
language sql stable set search_path = '' as $$
  select greatest(0, least(2, coalesce((kasyno.settings_all() ->> 'rakebackPct')::numeric, 0)))
$$;

/** Przewaga kasyna gry w % (ostrożnie: gdy niepewna lub zależna od gracza – przyjmujemy najniższą, 1%). */
create or replace function kasyno.game_edge(p_game text) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_game in ('roulette', 'live_roulette') then 2.7                 -- jedno zero: 1/37
    when p_game = 'race' then 3                                           -- Piekielny Wyścig: zwrot 97%
    when p_game in ('slots', 'zule', 'nvp', 'forge') then 3.4            -- automaty, RTP ≈ 96–96,6%
    when p_game = 'baccarat' then 1.06                                    -- najkorzystniejszy zakład: bankier
    when p_game in ('blackjack', 'live_blackjack') then 0.5               -- 6 talii, S17, 3:2, gra wg strategii
    else 1                                                                -- crash, miny, wieża, kości, wiertła, przeprawa, plinko, giełdy, coin pusher, poker spin
  end
$$;

/** Procent rakebacku w danej grze: ustawiony procent, ale najwyżej połowa przewagi kasyna tej gry. */
create or replace function kasyno.rakeback_rate(p_game text, p_pct numeric) returns numeric
language sql immutable set search_path = '' as $$
  select least(p_pct, kasyno.game_edge(p_game) / 2)
$$;

/** Stawki rakebacku dla wszystkich gier (do opisu na stronie). */
create or replace function kasyno.rakeback_rates() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(g, trim_scale(kasyno.rakeback_rate(g, kasyno.rakeback_pct()))), '{}'::jsonb)
  from jsonb_object_keys(kasyno.game_names()) g
$$;

/** Kwota rakebacku (grosze) za zakłady gracza w przedziale czasu: suma stawka × stawka rakebacku gry. */
create or replace function kasyno.rakeback_between(p_uid bigint, p_from timestamptz, p_to timestamptz, p_pct numeric) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(floor(sum(bet * kasyno.rakeback_rate(game, p_pct)) / 100), 0)::bigint
  from kasyno.bets where user_id = p_uid and created_at >= p_from and created_at < p_to
$$;

create or replace function kasyno.wagered_between(p_uid bigint, p_from timestamptz, p_to timestamptz) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(bet), 0)::bigint from kasyno.bets where user_id = p_uid and created_at >= p_from and created_at < p_to
$$;

/** Zamyka poprzedni tydzień gracza (raz): zapisuje obrót i kwotę, wysyła powiadomienie. Zwraca wiersz. */
create or replace function kasyno.rakeback_close(p_uid bigint) returns kasyno.rakeback
language plpgsql set search_path = '' as $$
declare r kasyno.rakeback; we timestamptz := kasyno.week_start(); ws timestamptz := kasyno.week_start(now() - interval '7 days');
        w bigint; pc numeric;
begin
  select * into r from kasyno.rakeback where user_id = p_uid and week_start = ws;
  if found then return r; end if;
  w := kasyno.wagered_between(p_uid, ws, we);
  pc := kasyno.rakeback_pct();
  insert into kasyno.rakeback(user_id, week_start, wagered, pct, amount) values (p_uid, ws, w, pc, kasyno.rakeback_between(p_uid, ws, we, pc))
    on conflict do nothing;
  select * into r from kasyno.rakeback where user_id = p_uid and week_start = ws;
  if r.amount >= 100 then
    perform kasyno.notify(p_uid, 'bonus', 'Rakeback do odebrania: ' || trim_scale(round(r.amount / 100.0, 2)) || ' ŻK',
      'Zwrot do ' || replace(trim_scale(r.pct)::text, '.', ',') || '% obrotu z zeszłego tygodnia. Odbierz w Portfelu do niedzieli.', '#/wallet');
  end if;
  return r;
end $$;

create or replace function kasyno.rakeback_json(p_uid bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare r kasyno.rakeback := kasyno.rakeback_close(p_uid); we timestamptz := kasyno.week_start(); w bigint; pc numeric := kasyno.rakeback_pct();
begin
  w := kasyno.wagered_between(p_uid, we, now() + interval '1 second');
  return jsonb_build_object(
    'pct', pc,
    'last', jsonb_build_object('weekStart', kasyno.ms(r.week_start), 'wagered', r.wagered, 'pct', r.pct, 'amount', r.amount,
                               'claimedAt', kasyno.ms(r.claimed_at), 'expiresAt', kasyno.ms(we + interval '7 days')),
    'current', jsonb_build_object('weekStart', kasyno.ms(we), 'wagered', w, 'amount', kasyno.rakeback_between(p_uid, we, now() + interval '1 second', pc),
                                  'endsAt', kasyno.ms(we + interval '7 days')));
end $$;

create or replace function public.dk_rakeback(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token);
begin
  return kasyno.rakeback_json(u.id);
end $$;

create or replace function public.dk_rakeback_claim(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); r kasyno.rakeback;
begin
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  r := kasyno.rakeback_close(u.id);
  if r.claimed_at is not null then perform kasyno.fail('Rakeback za zeszły tydzień już odebrany – kolejny w poniedziałek'); end if;
  if r.amount < 100 then perform kasyno.fail('Za mały obrót w zeszłym tygodniu – rakeback od 1 ŻK'); end if;
  update kasyno.rakeback set claimed_at = now() where user_id = u.id and week_start = r.week_start and claimed_at is null;
  if not found then perform kasyno.fail('Rakeback za zeszły tydzień już odebrany – kolejny w poniedziałek'); end if;
  perform kasyno.adjust(u.id, r.amount, 'bonus', 'Rakeback do ' || replace(trim_scale(r.pct)::text, '.', ',') || '% obrotu (tydzień od '
    || to_char(r.week_start at time zone 'Europe/Warsaw', 'DD.MM') || ')', null);
  return jsonb_build_object('amount', r.amount, 'user', kasyno.user_json(u.id), 'rakeback', kasyno.rakeback_json(u.id));
end $$;

-- ─────────────── Piekielny Wyścig (na żywo) ───────────────
-- Sześć szkieletowych koni, jeden wspólny bieg dla wszystkich graczy. Runda co 45 s:
-- 0–20 s zakłady, 20–23 s bramki, 23–39 s bieg, 39–45 s podium i wypłaty.
-- Kolejność na mecie losuje baza (kasyno.rand_int z ziarnem rundy, jak w Ruletce Live): miejsca po kolei
-- według wag 30/22/17/13/10/8, bez zwracania. Wynik nie wychodzi do przeglądarki przed zamknięciem zakładów.
create table if not exists kasyno.race_rounds (
  round_id    bigint primary key,           -- numer rundy = czas / 45 s
  seed        text,
  ord         int[],                        -- kolejność na mecie (numery koni 1–6)
  settled     boolean not null default false,
  created_at  timestamptz not null default now()
);
create table if not exists kasyno.race_bets (
  id          bigint generated always as identity primary key,
  round_id    bigint not null,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  type        text not null check (type in ('win', 'place', 'exacta')),
  h1          int not null check (h1 between 1 and 6),
  h2          int check (h2 between 1 and 6),
  mult        numeric(8,2) not null,        -- mnożnik ze stawką, ustalony przy zakładzie
  amount      bigint not null check (amount > 0),
  tok         bigint not null default 0,    -- część stawki z żetonów specjalnych
  payout      bigint,                       -- null = nierozliczony
  created_at  timestamptz not null default now()
);
create index if not exists race_bets_round on kasyno.race_bets(round_id);
create index if not exists race_bets_open on kasyno.race_bets(round_id) where payout is null;
-- Identyfikatory żądań zakładu: powtórzone żądanie (np. ponowione po zerwanym połączeniu) nie pobiera stawki drugi raz.
create table if not exists kasyno.race_reqs (
  round_id    bigint not null,
  user_id     bigint not null references kasyno.users(id) on delete cascade,
  req         text not null,
  primary key (round_id, user_id, req)
);
alter table kasyno.race_rounds enable row level security;
alter table kasyno.race_bets enable row level security;
alter table kasyno.race_reqs enable row level security;

/** Konie: numer, imię, waga (szansa na zwycięstwo w %), mnożnik za zwycięstwo i za miejsce w pierwszej dwójce (ze stawką). */
create or replace function kasyno.race_horses() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"id":1,"name":"Kościogrzmot","w":30,"win":3.23,"place":1.76},
           {"id":2,"name":"Popielec","w":22,"win":4.40,"place":2.22},
           {"id":3,"name":"Łańcuchowy","w":17,"win":5.70,"place":2.77},
           {"id":4,"name":"Zaraza","w":13,"win":7.46,"place":3.53},
           {"id":5,"name":"Mróz z Dna","w":10,"win":9.70,"place":4.50},
           {"id":6,"name":"Trzynoga","w":8,"win":12.12,"place":5.57}]'::jsonb
$$;
create or replace function kasyno.race_w(p_h int) returns int
language sql immutable set search_path = '' as $$ select (kasyno.race_horses()->(p_h - 1)->>'w')::int $$;

/** Mnożnik zakładu (ze stawką). Dokładna kolejność 1-2: 0,97 / P, P = p1·p2/(1−p1), w dół do 0,01 – liczone w liczbach całkowitych. */
create or replace function kasyno.race_mult(p_type text, p_h1 int, p_h2 int) returns numeric
language sql immutable set search_path = '' as $$
  select case p_type
    when 'win' then (kasyno.race_horses()->(p_h1 - 1)->>'win')::numeric
    when 'place' then (kasyno.race_horses()->(p_h1 - 1)->>'place')::numeric
    when 'exacta' then floor(9700 * (100 - kasyno.race_w(p_h1)) / (kasyno.race_w(p_h1) * kasyno.race_w(p_h2))::numeric) / 100
  end
$$;

create or replace function kasyno.race_phase(p_now bigint, out round_id bigint, out phase text, out start_ms bigint)
language plpgsql immutable set search_path = '' as $$
declare off bigint;
begin
  round_id := p_now / 45000;
  start_ms := round_id * 45000;
  off := p_now - start_ms;
  phase := case when off < 20000 then 'betting' when off < 23000 then 'gates' when off < 39000 then 'race' else 'podium' end;
end $$;

/** Ziarno rundy (tworzone przy pierwszym zapytaniu w rundzie; hash jest jawny od początku zakładów). */
create or replace function kasyno.race_seed(p_round bigint) returns text
language plpgsql set search_path = '' as $$
declare sd text;
begin
  select seed into sd from kasyno.race_rounds where round_id = p_round;
  if sd is null then
    sd := kasyno.new_seed();
    insert into kasyno.race_rounds(round_id, seed) values (p_round, sd)
    on conflict (round_id) do update set seed = coalesce(kasyno.race_rounds.seed, excluded.seed)
    returning seed into sd;
  end if;
  return sd;
end $$;

/** Losowanie kolejności w bieżącym kontekście uczciwości (kasyno.fair_start). Kolejne miejsca:
    rand_int(suma wag koni, które jeszcze nie są na mecie) → koń wg skumulowanych wag (w kolejności numerów);
    ostatni koń dopisany bez losowania. Ta sama procedura jest w js/fair.js (sprawdzanie w zakładce Uczciwość). */
create or replace function kasyno.race_draw() returns int[]
language plpgsql volatile set search_path = '' as $$
declare o int[] := '{}'; rest int[] := array[1,2,3,4,5,6]; w int[] := array[30,22,17,13,10,8]; tot int; r int; acc int; i int; h int;
begin
  while cardinality(rest) > 1 loop
    tot := 0;
    for i in 1..cardinality(rest) loop tot := tot + w[rest[i]]; end loop;
    r := kasyno.rand_int(tot);
    acc := 0;
    for i in 1..cardinality(rest) loop
      h := rest[i];
      acc := acc + w[h];
      exit when r < acc;
    end loop;
    o := o || h;
    rest := array_remove(rest, h);
  end loop;
  return o || rest[1];
end $$;

/** Kolejność na mecie (losowana raz, przy pierwszym zapytaniu po zamknięciu zakładów): ziarno gracza = "race", nonce = numer rundy. */
create or replace function kasyno.race_order(p_round bigint) returns int[]
language plpgsql set search_path = '' as $$
declare o int[]; sd text;
begin
  select ord into o from kasyno.race_rounds where round_id = p_round;
  if o is null then
    sd := kasyno.race_seed(p_round);
    perform kasyno.fair_start(sd, 'race', p_round);
    o := kasyno.race_draw();
    perform kasyno.fair_stop();
    update kasyno.race_rounds set ord = o where round_id = p_round;
  end if;
  return o;
end $$;

/** Czy zakład wygrał przy danej kolejności. */
create or replace function kasyno.race_hit(p_type text, p_h1 int, p_h2 int, p_ord int[]) returns boolean
language sql immutable set search_path = '' as $$
  select case p_type
    when 'win' then p_h1 = p_ord[1]
    when 'place' then p_h1 in (p_ord[1], p_ord[2])
    when 'exacta' then p_h1 = p_ord[1] and p_h2 = p_ord[2]
    else false end
$$;

/** Rozliczenie zakończonych rund. Każdy zakład dokładnie raz: wypłacamy tylko wiersze, które ta pętla właśnie rozliczyła
    (payout było null). Wszystko pod blokadą mp_lock, więc dwa zapytania naraz nie rozliczą tej samej rundy. */
create or replace function kasyno.race_settle() returns void
language plpgsql set search_path = '' as $$
declare cur record; r bigint; o int[]; p record;
begin
  select * into cur from kasyno.race_phase(kasyno.now_ms());
  for r in select distinct b.round_id from kasyno.race_bets b
           where b.payout is null and (b.round_id < cur.round_id or (b.round_id = cur.round_id and cur.phase = 'podium'))
           order by 1 loop
    o := kasyno.race_order(r);
    for p in with upd as (
               update kasyno.race_bets b
               set payout = case when kasyno.race_hit(b.type, b.h1, b.h2, o) then floor(b.amount * b.mult)::bigint else 0 end
               where b.round_id = r and b.payout is null
               returning b.user_id, b.type, b.h1, b.h2, b.mult, b.amount, b.payout)
             select u.user_id, sum(u.amount)::bigint bet, sum(u.payout)::bigint payout,
                    jsonb_agg(jsonb_build_object('type', u.type, 'h1', u.h1, 'h2', u.h2, 'mult', u.mult, 'amount', u.amount, 'payout', u.payout)) bets
             from upd u group by u.user_id order by u.user_id loop
      perform kasyno.pay_win(p.user_id, p.payout, 'race');
      perform kasyno.record_bet(p.user_id, 'race', p.bet, p.payout,
        jsonb_build_object('order', to_jsonb(o), 'round', r, 'bets', p.bets,
          'fair', (select jsonb_build_object('seed', seed, 'hash', kasyno.sha256hex(seed), 'client', 'race', 'nonce', r)
                   from kasyno.race_rounds where round_id = r)));
    end loop;
    update kasyno.race_rounds set settled = true where round_id = r;
  end loop;
end $$;

create or replace function kasyno.race_results(p_round bigint, p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select case when rr.ord is null then null else jsonb_build_object(
    'round', p_round, 'order', to_jsonb(rr.ord),
    'players', coalesce((select jsonb_agg(x order by x.payout desc, x.bet desc) from (
        select kasyno.nick(p_uid, u.username) username, (b.user_id = p_uid) mine, sum(b.amount)::bigint bet, coalesce(sum(b.payout), 0)::bigint payout
        from kasyno.race_bets b join kasyno.users u on u.id = b.user_id
        where b.round_id = p_round group by u.username, b.user_id) x), '[]'::jsonb)) end
  from (select 1) one left join kasyno.race_rounds rr on rr.round_id = p_round
$$;

/** Limity: własne ustawienie gry „race”, a bez niego – te same co w Ruletce Live. */
create or replace function kasyno.race_limits(out min_bet numeric, out max_bet numeric)
language sql stable set search_path = '' as $$
  select l.min_bet, l.max_bet from kasyno.game_limits(
    case when coalesce(kasyno.settings_all()->'gameLimits', '{}'::jsonb) ? 'race' then 'race' else 'live_roulette' end) l
$$;

create or replace function public.dk_race_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; uid bigint; o int[]; sd text; nowms bigint; lim record;
begin
  perform kasyno.mp_lock();
  perform kasyno.race_settle();
  nowms := kasyno.now_ms();
  select * into cur from kasyno.race_phase(nowms);
  uid := kasyno.session_uid(p_token);
  sd := kasyno.race_seed(cur.round_id);
  -- wynik i ziarno animacji dopiero po zamknięciu zakładów
  if cur.phase <> 'betting' then o := kasyno.race_order(cur.round_id); end if;
  select * into lim from kasyno.race_limits();
  return jsonb_build_object(
    'now', nowms, 'roundId', cur.round_id, 'phase', cur.phase, 'roundStart', cur.start_ms,
    'betMs', 20000, 'gatesMs', 3000, 'raceMs', 16000, 'cycleMs', 45000,
    'limits', jsonb_build_object('min', lim.min_bet, 'max', lim.max_bet),
    'horses', (select jsonb_agg(jsonb_build_object('id', h->'id', 'name', h->'name', 'p', (h->>'w')::numeric / 100, 'win', h->'win', 'place', h->'place'))
               from jsonb_array_elements(kasyno.race_horses()) h),
    'order', case when o is not null then to_jsonb(o) end,
    'anim', case when o is not null then kasyno.sha256hex(sd || ':anim') end,
    'fair', jsonb_build_object('round', cur.round_id, 'hash', kasyno.sha256hex(sd),
      'prev', (select jsonb_build_object('round', round_id, 'seed', seed, 'hash', kasyno.sha256hex(seed), 'order', to_jsonb(ord))
               from kasyno.race_rounds where round_id = cur.round_id - 1 and seed is not null and ord is not null)),
    'bets', coalesce((select jsonb_agg(x) from (
        select kasyno.nick(uid, u.username) username, (b.user_id = uid) mine, b.type, b.h1, b.h2, b.mult, sum(b.amount)::bigint amount
        from kasyno.race_bets b join kasyno.users u on u.id = b.user_id
        where b.round_id = cur.round_id group by u.username, b.user_id, b.type, b.h1, b.h2, b.mult) x), '[]'::jsonb),
    'players', (select count(distinct user_id) from kasyno.race_bets where round_id = cur.round_id),
    'results', case when cur.phase = 'podium' then kasyno.race_results(cur.round_id, uid) end,
    'lastResults', kasyno.race_results(cur.round_id - 1, uid),
    'history', coalesce((select jsonb_agg(jsonb_build_object('round', h.round_id, 'order', to_jsonb(h.ord)) order by h.round_id desc) from (
        select round_id, ord from kasyno.race_rounds
        where ord is not null   -- rundy bez widzów nie mają wylosowanej kolejności
          and (round_id < cur.round_id or (round_id = cur.round_id and cur.phase = 'podium'))
        order by round_id desc limit 10) h), '[]'::jsonb),
    'user', case when uid is not null then kasyno.user_json(uid) end);
end $$;

/** Zakłady: p_bets = [{ type: 'win'|'place'|'exacta', h1, h2 (tylko exacta), amount (ŻK) }], p_req – identyfikator żądania. */
create or replace function public.dk_race_bet(p_token text default null, p_bets jsonb default null, p_req text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; b jsonb; t text; h1 int; h2 int; a bigint; total bigint := 0; norm jsonb := '[]';
        existing bigint; lim record; used bigint; nowms bigint;
begin
  perform kasyno.mp_lock();
  nowms := kasyno.now_ms();
  select * into cur from kasyno.race_phase(nowms);
  if cur.phase <> 'betting' or nowms - cur.start_ms > 19700 then
    perform kasyno.fail('Zakłady na ten bieg są już zamknięte – poczekaj na następny');
  end if;
  u := kasyno.auth(p_token);
  if p_req is not null then
    if char_length(p_req) > 64 then perform kasyno.fail('Nieprawidłowe żądanie'); end if;
    insert into kasyno.race_reqs(round_id, user_id, req) values (cur.round_id, u.id, p_req) on conflict do nothing;
    if not found then return public.dk_race_state(p_token); end if;   -- to samo żądanie drugi raz: nic nie pobieramy
  end if;
  if jsonb_typeof(p_bets) is distinct from 'array' or jsonb_array_length(p_bets) = 0 or jsonb_array_length(p_bets) > 30 then
    perform kasyno.fail('Nieprawidłowy zakład');
  end if;
  for b in select * from jsonb_array_elements(p_bets) loop
    t := b->>'type';
    if t is null or t not in ('win', 'place', 'exacta') then perform kasyno.fail('Nieprawidłowy rodzaj zakładu'); end if;
    begin
      h1 := (b->>'h1')::int; h2 := case when t = 'exacta' then (b->>'h2')::int end;
    exception when others then perform kasyno.fail('Nieprawidłowy koń');
    end;
    if h1 is null or h1 not between 1 and 6 then perform kasyno.fail('Nieprawidłowy koń'); end if;
    if t = 'exacta' and (h2 is null or h2 not between 1 and 6 or h2 = h1) then perform kasyno.fail('Wybierz dwa różne konie: pierwszego i drugiego'); end if;
    a := kasyno.cents((b->>'amount')::numeric);
    if a <= 0 then perform kasyno.fail('Kwota zakładu musi być dodatnia'); end if;
    norm := norm || jsonb_build_array(jsonb_build_object('type', t, 'h1', h1, 'h2', h2, 'amount', a, 'mult', kasyno.race_mult(t, h1, h2)));
    total := total + a;
  end loop;
  existing := coalesce((select sum(amount) from kasyno.race_bets where round_id = cur.round_id and user_id = u.id), 0);
  select * into lim from kasyno.race_limits();
  if existing + total > round(lim.max_bet * 100) then
    perform kasyno.fail('Maksymalna łączna stawka w biegu to ' || replace(trim_scale(lim.max_bet)::text, '.', ',') || ' ŻK');
  end if;
  if existing + total < round(lim.min_bet * 100) then
    perform kasyno.fail('Minimalna łączna stawka w biegu to ' || replace(trim_scale(lim.min_bet)::text, '.', ',') || ' ŻK');
  end if;
  used := kasyno.take_bet(u.id, total, 'race');
  insert into kasyno.race_bets(round_id, user_id, type, h1, h2, mult, amount)
  select cur.round_id, u.id, x->>'type', (x->>'h1')::int, (x->>'h2')::int, (x->>'mult')::numeric, (x->>'amount')::bigint
  from jsonb_array_elements(norm) x;
  if used > 0 then
    update kasyno.race_bets set tok = tok + used
    where id = (select max(rb.id) from kasyno.race_bets rb where rb.round_id = cur.round_id and rb.user_id = u.id);
  end if;
  return public.dk_race_state(p_token);
end $$;

create or replace function public.dk_race_clear(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; s bigint; tk bigint; nowms bigint;
begin
  perform kasyno.mp_lock();
  nowms := kasyno.now_ms();
  select * into cur from kasyno.race_phase(nowms);
  if cur.phase <> 'betting' or nowms - cur.start_ms > 19700 then perform kasyno.fail('Zakłady są już zamknięte – nie można ich wycofać'); end if;
  u := kasyno.auth(p_token);
  select coalesce(sum(amount), 0), coalesce(sum(tok), 0) into s, tk
  from kasyno.race_bets where round_id = cur.round_id and user_id = u.id;
  delete from kasyno.race_bets where round_id = cur.round_id and user_id = u.id;
  perform kasyno.refund(u.id, s, 'race', tk);
  return public.dk_race_state(p_token);
end $$;

-- ───────────────────────────── uprawnienia ─────────────────────────────
do $$ declare r record; begin
  for r in select p.oid::regprocedure as f from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'dk\_%' loop
    execute 'revoke all on function ' || r.f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'grant execute on function ' || r.f || ' to anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function ' || r.f || ' to authenticated'; end if;
  end loop;
end $$;

-- Odśwież cache API Supabase (PostgREST).
notify pgrst, 'reload schema';
