-- Ruletka Live. Cofanie całego ostatniego postawienia w jednym zwrocie.
-- Sygnatury i uprawnienia trzech dotychczasowych funkcji zostają bez zmian.
begin;

-- Pola wysłane jednym ruchem (np. 2×) muszą wrócić razem, z właściwej puli żetonów.
alter table kasyno.lr_bets add column if not exists move_id uuid;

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
    'lastMove', (select b.move_id from kasyno.lr_bets b
                 where b.round_id = cur.round_id and b.user_id = uid and b.payout is null
                 order by b.id desc limit 1),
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
        move_key uuid := gen_random_uuid();
begin
  perform kasyno.mp_lock();
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  if cur.phase <> 'betting' or kasyno.ms(clock_timestamp()) - cur.start_ms > 21700
     or coalesce(p_bets->0->>'roundId', cur.round_id::text) <> cur.round_id::text then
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
  insert into kasyno.lr_bets(round_id, user_id, type, value, numbers, amount, move_id)
  select cur.round_id, u.id, x->>'type', (x->>'value')::int,
         case when jsonb_typeof(x->'numbers') = 'array' then array(select y::int from jsonb_array_elements_text(x->'numbers') y) end,
         (x->>'amount')::bigint, move_key
  from jsonb_array_elements(parsed->'bets') x;
  if used > 0 then
    update kasyno.lr_bets set tok = tok + used
    where id = (select max(b.id) from kasyno.lr_bets b where b.round_id = cur.round_id and b.user_id = u.id);
  end if;
  return public.dk_lr_state(p_token);
end $$;

create or replace function public.dk_lr_remove(p_token text default null, p_bet jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur record; u kasyno.users; b jsonb; want bigint; have bigint; left_ bigint; rest bigint; tk bigint; tkleft bigint;
        r record; take bigint; lim record; last_move uuid;
begin
  perform kasyno.mp_lock();
  select * into cur from kasyno.lr_phase(kasyno.now_ms());
  u := kasyno.auth(p_token);
  if cur.phase <> 'betting' or kasyno.ms(clock_timestamp()) - cur.start_ms >= 22000
     or coalesce(p_bet->>'roundId', cur.round_id::text) <> cur.round_id::text then
    perform kasyno.fail('Zakłady są już zamknięte – nie można zdjąć żetonu');
  end if;
  -- Cofnij: klient wskazuje widoczny ruch. Serwer ustala pola i obie kwoty zwrotu.
  -- Ta sama prośba ponowiona po zwrocie nie może wycofać poprzedniego ruchu.
  if p_bet ? 'undoMove' then
    select l.move_id into last_move from kasyno.lr_bets l
    where l.round_id = cur.round_id and l.user_id = u.id and l.payout is null
    order by l.id desc limit 1;
    if last_move is null or p_bet->>'undoMove' is distinct from last_move::text
       or p_bet->>'roundId' is distinct from cur.round_id::text then
      perform kasyno.fail('Zakłady się zmieniły. Sprawdź stół przed cofnięciem.');
    end if;
    with removed as (
      delete from kasyno.lr_bets
      where round_id = cur.round_id and user_id = u.id and payout is null and move_id = last_move
      returning amount, tok
    ) select sum(amount), sum(tok) into want, tk from removed;
    select coalesce(sum(amount), 0) into rest from kasyno.lr_bets
    where round_id = cur.round_id and user_id = u.id;
    select * into lim from kasyno.game_limits('live_roulette');
    if rest > 0 and rest < round(lim.min_bet * 100) then
      perform kasyno.fail('Pozostałaby stawka poniżej minimum. Użyj „Wycofaj moje”, aby zdjąć wszystko.');
    end if;
    perform kasyno.refund(u.id, want, 'live_roulette', tk);
    return public.dk_lr_state(p_token);
  end if;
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
  -- Ręczne zdjęcie z pola zmienia podział żetonów specjalnych między ruchami.
  -- Starszych ruchów już nie cofamy, nowe znów będą miały własne identyfikatory.
  update kasyno.lr_bets set tok = 0, move_id = null
  where round_id = cur.round_id and user_id = u.id and (tok > 0 or move_id is not null);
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

notify pgrst, 'reload schema';
commit;
