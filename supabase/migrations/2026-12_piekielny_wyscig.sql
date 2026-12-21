-- Migracja: Piekielny Wyścig (gra na żywo #/race).
-- Uruchom raz w Supabase → SQL Editor, na bazie z aktualnym supabase/schema.sql (z gałęzi fix/testy-gracza).
-- Idempotentna: tabele „if not exists”, funkcje „create or replace” – można uruchomić ponownie.
-- To samo jest już w supabase/schema.sql; ten plik zawiera tylko zmiany potrzebne do dodania gry.

-- 1. Nowa gra w spisie gier (limity, wyłączanie gier, komunikaty), pokój czatu i przewaga kasyna do rakebacku.
create or replace function kasyno.game_names() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"crash":"Crash","mines":"Miny","tower":"Diabelska Wieża","roulette":"Ruletka","blackjack":"Blackjack","slots":"Siódemki","dice":"Kości","live_roulette":"Ruletka na żywo","live_blackjack":"Blackjack przy stole","plinko":"Plinko","zule":"Łódzka Ustawka","nvp":"Drezdenko kontra Chybice","stock":"Diabelska Giełda","stock24":"Giełda 24/7","coinpush":"Coin Pusher","forge":"Piekielna Kuźnia","drill":"Diabelskie Wiertła","cross":"Piekielna Przeprawa","spin":"Poker Spin","baccarat":"Baccarat","race":"Piekielny Wyścig"}'::jsonb
$$;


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


-- 2. Rundy, zakłady i rozliczenie wyścigu.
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

-- 3. Uprawnienia do nowych funkcji dk_* i odświeżenie API.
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
