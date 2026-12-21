-- Piekielny Wyścig – testy salda: spóźniony, powtórzony i błędny zakład, rozliczenie dokładnie raz, wycofanie.
-- Tylko na bazie testowej: psql -d <baza> -f supabase/tests/race_test.sql
-- Wszystko w jednej transakcji z podmienionym zegarem (kasyno.now_ms czyta test.now) i ROLLBACK na końcu.
begin;
create or replace function kasyno.now_ms() returns bigint language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('test.now', true), '')::bigint, kasyno.ms(now())) $$;
do $$
declare tok text := 'test-race-' || md5(random()::text); uid bigint; R bigint := (kasyno.ms(now()) / 45000) + 1000; b0 bigint; b1 bigint; b2 bigint; st jsonb; o int[];
        exp bigint; n int; nb int; err text;
begin
  -- dowolne zatwierdzone konto z saldem ≥ 100 ŻK + tymczasowa sesja (znika przy ROLLBACK)
  select id into uid from kasyno.users where is_approved and not is_blocked and balance >= 10000 order by id limit 1;
  assert uid is not null, 'brak konta testowego z saldem ≥ 100 ŻK';
  insert into kasyno.sessions(token, user_id, expires_at) values (tok, uid, now() + interval '1 hour');
  update kasyno.game_tokens set amount = 0 where user_id = uid and game = 'race';
  perform set_config('test.now', (R * 45000 + 5000)::text, true);
  select balance into b0 from kasyno.users where id = uid;
  -- 1. zakłady w czasie przyjmowania; w odpowiedzi nie ma wyniku ani ziarna animacji
  st := public.dk_race_bet(tok, '[{"type":"win","h1":1,"amount":10},{"type":"exacta","h1":1,"h2":2,"amount":5}]', 'req-A');
  assert st->'order' = 'null'::jsonb or st->'order' is null, 'order w fazie zakładów!';
  assert st->'anim' = 'null'::jsonb or st->'anim' is null, 'anim w fazie zakładów!';
  assert st->>'phase' = 'betting', 'faza';
  select balance into b1 from kasyno.users where id = uid;
  assert b1 = b0 - 1500, format('pobrano %s zamiast 1500', b0 - b1);
  -- 2. to samo żądanie drugi raz: bez zmian
  st := public.dk_race_bet(tok, '[{"type":"win","h1":1,"amount":10},{"type":"exacta","h1":1,"h2":2,"amount":5}]', 'req-A');
  select balance into b2 from kasyno.users where id = uid;
  assert b2 = b1, 'podwójne żądanie zmieniło saldo';
  select count(*) into nb from kasyno.race_bets where round_id = R and user_id = uid;
  assert nb = 2, format('zakładów %s zamiast 2', nb);
  -- 3. drugie, inne żądanie: miejsce w dwójce
  st := public.dk_race_bet(tok, '[{"type":"place","h1":3,"amount":2.5}]', 'req-B');
  select balance into b1 from kasyno.users where id = uid;
  assert b1 = b0 - 1750, 'drugie żądanie';
  -- 4. błędne zakłady: odrzucone, saldo bez zmian
  foreach err in array array['[{"type":"win","h1":7,"amount":1}]', '[{"type":"exacta","h1":2,"h2":2,"amount":1}]', '[{"type":"foo","h1":1,"amount":1}]',
                             '[{"type":"win","h1":1,"amount":0}]', '[{"type":"win","h1":1,"amount":5000}]', '[]'] loop
    begin perform public.dk_race_bet(tok, err::jsonb, null); raise exception 'przyjęto błędny zakład %', err;
    exception when sqlstate 'P0001' then null; end;
  end loop;
  select balance into b2 from kasyno.users where id = uid;
  assert b2 = b1, 'błędny zakład zmienił saldo';
  -- 5. spóźnione zakłady (19,8 s, bramki, bieg, podium): odrzucone
  foreach n in array array[19800, 20500, 30000, 40000] loop
    perform set_config('test.now', (R * 45000 + n)::text, true);
    begin perform public.dk_race_bet(tok, '[{"type":"win","h1":2,"amount":1}]', 'late-' || n); raise exception 'przyjęto spóźniony zakład (%)', n;
    exception when sqlstate 'P0001' then null; end;
    begin perform public.dk_race_clear(tok); raise exception 'wycofano po zamknięciu (%)', n;
    exception when sqlstate 'P0001' then null; end;
  end loop;
  select balance into b2 from kasyno.users where id = uid;
  assert b2 = b1, 'spóźniony zakład zmienił saldo';
  -- 6. bramki: wynik i ziarno animacji już są; jeszcze bez wypłat
  perform set_config('test.now', (R * 45000 + 21000)::text, true);
  st := public.dk_race_state(tok);
  assert st->>'phase' = 'gates' and jsonb_array_length(st->'order') = 6 and length(st->>'anim') = 64, 'bramki: brak order/anim';
  o := array(select x::int from jsonb_array_elements_text(st->'order') x);
  perform set_config('test.now', (R * 45000 + 30000)::text, true);
  st := public.dk_race_state(tok);
  assert st->'results' is null or st->'results' = 'null'::jsonb, 'wyniki w trakcie biegu';
  select balance into b2 from kasyno.users where id = uid;
  assert b2 = b1, 'wypłata przed metą';
  -- 7. podium: rozliczenie; wypłata = suma floor(stawka × mnożnik) trafionych zakładów
  perform set_config('test.now', (R * 45000 + 39500)::text, true);
  st := public.dk_race_state(tok);
  exp := (case when o[1] = 1 then floor(1000 * 3.23) else 0 end) + (case when o[1] = 1 and o[2] = 2 then floor(500 * 10.28) else 0 end)
       + (case when 3 in (o[1], o[2]) then floor(250 * 2.77) else 0 end);
  select balance into b2 from kasyno.users where id = uid;
  assert b2 = b1 + exp, format('wypłata %s zamiast %s', b2 - b1, exp);
  assert (st->'results'->'players'->0->>'payout')::bigint = exp, 'wyniki: zła wypłata';
  -- 8. ponowne rozliczenie (kolejne zapytania, następna runda): bez zmian
  perform kasyno.race_settle(); perform public.dk_race_state(tok);
  perform set_config('test.now', ((R + 1) * 45000 + 1000)::text, true);
  perform kasyno.race_settle(); st := public.dk_race_state(tok);
  select balance into b1 from kasyno.users where id = uid;
  assert b1 = b2, 'podwójne rozliczenie zmieniło saldo';
  select count(*) into n from kasyno.bets where user_id = uid and game = 'race' and (details->>'round')::bigint = R;
  assert n = 1, format('wpisów w historii %s zamiast 1', n);
  assert (st->'lastResults'->>'round')::bigint = R and (st->'history'->0->>'round')::bigint = R, 'historia/lastResults';
  assert st->'fair'->'prev'->>'seed' is not null, 'brak ujawnionego ziarna poprzedniej rundy';
  -- 9. wycofanie w czasie zakładów oddaje wszystko
  select balance into b0 from kasyno.users where id = uid;
  perform public.dk_race_bet(tok, '[{"type":"win","h1":6,"amount":3}]', 'req-C');
  perform public.dk_race_clear(tok);
  select balance into b1 from kasyno.users where id = uid;
  assert b1 = b0, 'wycofanie nie oddało stawki';
  raise notice 'WSZYSTKIE TESTY SALDA OK (kolejność %, wypłata %)', o, exp;
end $$;
rollback;
