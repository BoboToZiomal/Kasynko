-- Migracja: Ustawka 3D jako osobna gra (#/ustawka3d).
-- Najpierw baza testowa. Prawdziwa baza dopiero po zgodzie właściciela, na aktualnym supabase/schema.sql.
-- Można uruchomić ponownie: nie zmienia sald, transakcji ani starych wpisów w historii.
-- Funkcje są identyczne jak w supabase/schema.sql.
begin;

-- 1. Limity na start takie same jak w Kościach. Tylko przy pierwszym wgraniu, żeby nie cofnąć późniejszych zmian administratora.
--    Kości bez własnych limitów: nowa gra też używa stawki domyślnej.
do $$ begin
  if not kasyno.game_names() ? 'ustawka3d' then
    update kasyno.settings set value = value || jsonb_build_object('ustawka3d', value->'dice')
    where key = 'gameLimits' and value ? 'dice' and not value ? 'ustawka3d';
  end if;
end $$;

-- 2. Nowa gra w spisie gier: limity, włącznik, żetony specjalne, rakeback i nazwa w komunikatach.
create or replace function kasyno.game_names() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"crash":"Crash","mines":"Miny","tower":"Diabelska Wieża","roulette":"Ruletka","blackjack":"Blackjack","slots":"Siódemki","dice":"Kości","live_roulette":"Ruletka na żywo","live_blackjack":"Blackjack przy stole","plinko":"Plinko","zule":"Łódzka Ustawka","nvp":"Drezdenko kontra Chybice","stock":"Diabelska Giełda","stock24":"Giełda 24/7","coinpush":"Coin Pusher","forge":"Piekielna Kuźnia","drill":"Diabelskie Wiertła","cross":"Piekielna Przeprawa","spin":"Poker Spin","baccarat":"Baccarat","race":"Piekielny Wyścig","ustawka3d":"Ustawka 3D"}'::jsonb
$$;

-- 3. Walka: stawka, losowanie, wypłata i wpis w historii w jednym kroku.
create or replace function public.dk_ustawka3d_fight(p_token text default null, p_amount numeric default null, p_side int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u kasyno.users := kasyno.auth(p_token);
  bet bigint := kasyno.cents(p_amount);
  mult constant numeric := 1.98;
  winner int; won boolean; payout bigint;
begin
  perform kasyno.validate_stake(bet, 'ustawka3d');
  if p_side is null or p_side not in (0, 1) then perform kasyno.fail('Wybierz ekipę: Bałuty albo Widzew'); end if;

  perform kasyno.take_bet(u.id, bet, 'ustawka3d');
  perform kasyno.fair_user(u.id);
  winner := kasyno.rand_int(2);
  won := winner = p_side;
  payout := case when won then floor(bet * mult) else 0 end;
  perform kasyno.pay_win(u.id, payout, 'ustawka3d');
  perform kasyno.record_bet(u.id, 'ustawka3d', bet, payout,
    jsonb_build_object('side', p_side, 'winner', winner, 'multiplier', mult));
  return jsonb_build_object('side', p_side, 'winner', winner, 'multiplier', mult,
    'won', won, 'payout', payout, 'bet', bet, 'user', kasyno.user_json(u.id));
end $$;

-- 4. Ukryte kody: adres strony gry może zawierać cyfry (ustawka3d, stock24).
create or replace function public.dk_admin_code_save(p_token text default null, p_code text default null, p_amount numeric default null,
  p_max_uses int default null, p_expires_at timestamptz default null, p_active boolean default true, p_note text default null,
  p_hidden_spot text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); code text := kasyno.norm_code(p_code); amt bigint := kasyno.cents(p_amount);
  spot text := nullif(btrim(coalesce(p_hidden_spot, '')), '');
begin
  if spot is not null and spot !~ '^(footer|sidebar|page:[a-z0-9_]{0,30})$' then perform kasyno.fail('Nieprawidłowe miejsce ukrycia kodu'); end if;
  if code !~ '^[A-Z0-9_-]{3,32}$' then perform kasyno.fail('Kod: 3–32 znaki – litery A–Z, cyfry, _ lub -'); end if;
  if amt <= 0 then perform kasyno.fail('Kwota kodu musi być większa od zera'); end if;
  if p_max_uses is not null and p_max_uses < 1 then perform kasyno.fail('Limit użyć musi być co najmniej 1 (puste = bez limitu)'); end if;
  insert into kasyno.promo_codes(code, amount, max_uses, expires_at, active, note, created_by, hidden_spot)
  values (code, amt, p_max_uses, p_expires_at, coalesce(p_active, true), nullif(left(coalesce(p_note, ''), 200), ''), a.id, spot)
  on conflict on constraint promo_codes_pkey do update set amount = excluded.amount, max_uses = excluded.max_uses,
    expires_at = excluded.expires_at, active = excluded.active, note = excluded.note, hidden_spot = excluded.hidden_spot;
  return public.dk_admin_codes(p_token);
end $$;

-- 5. Uprawnienia do nowej funkcji i odświeżenie API.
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

commit;
