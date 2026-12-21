-- Darmowe koło (Promocje): jedno kręcenie na 24 godziny dla zaakceptowanego konta, nagrody od 500 do 1000 ŻK.
-- Uruchom w całości w Supabase → SQL Editor. Wszystko dzieje się w jednej transakcji, a powtórzenie niczego nie psuje:
-- nie zmienia sald, zapisanych nagród ani czasu ostatniego kręcenia. Ta sama treść jest już w supabase/schema.sql.
-- Domyślne nagrody na 10 równych polach: 500 ×3 (30%), 600 ×3 (30%), 700 ×2 (20%), 800 (10%), 1000 (10%).
begin;

alter table kasyno.users add column if not exists last_wheel timestamptz;                -- darmowe koło: ostatnie kręcenie (jedno na 24 godziny)
alter table kasyno.users add column if not exists last_wheel_amount bigint;              -- darmowe koło: ostatnia nagroda (w setnych ŻK)

create or replace function kasyno.settings_all() returns jsonb
language sql stable set search_path = '' as $$
  select '{"startBalance":100,"hourlyBonus":50,"dailyBonus":10,"weeklyBonus":50,"monthlyBonus":150,"minBet":0.5,"maxBet":1000,"registrationOpen":true,"gameLimits":{},"requireApproval":true,"maxAccountsPerDevice":1,"maxRegistrationsPerIp":3,"loansEnabled":false,"loanLateFeePct":0,"prestigeCost":100000,"prestigeReward":25000,"achRewardMult":1,"rakebackPct":1,"adsEnabled":false,"adsTest":false,"adsClient":"ca-pub-5399189990508356","adsSlot":"","adsRewardEnabled":false,"adsReward":20,"adsRewardDaily":5,"adsRewardGap":3,"disabledGames":[],"challengePrizes":{"mult":[2000,1000,500],"win":[2000,1000,500],"loss":[2000,1000,500]},"wheelPrizes":[1000,500,600,700,500,800,600,500,700,600]}'::jsonb
         || coalesce((select jsonb_object_agg(key, value) from kasyno.settings
                      where key not in ('loansEnabled', 'loanLateFeePct')), '{}'::jsonb)
$$;

-- 10 pól, na każdym pełna kwota od 500 do 1000 ŻK.
create or replace function kasyno.wheel_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'array' then (
    select count(*) = 10 and bool_and(case when jsonb_typeof(x) = 'number'
             then (x #>> '{}')::numeric between 500 and 1000 and (x #>> '{}')::numeric % 1 = 0 else false end)
    from jsonb_array_elements(p) x) else false end
$$;

-- Ile milisekund do następnego kręcenia i ostatnia nagroda.
create or replace function kasyno.wheel_json(u kasyno.users) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'waitMs', greatest(0, coalesce(kasyno.ms(u.last_wheel + interval '24 hours') - kasyno.ms(now()), 0)),
    'last', u.last_wheel_amount)
$$;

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
    'wheel', kasyno.wheel_json(u),
    'tokens', coalesce((select jsonb_object_agg(t.game, t.amount) from kasyno.game_tokens t where t.user_id = u.id and t.amount > 0), '{}'::jsonb),
    'unread', (select count(*) from kasyno.notifications n where n.user_id = u.id and n.read_at is null and n.kind <> 'loan' and n.link is distinct from '#/credit'),
    'ach', jsonb_build_object('n', (select count(*) from kasyno.user_achievements a where a.user_id = u.id),
                              'claim', (select count(*) from kasyno.user_achievements a where a.user_id = u.id and a.claimed_at is null)),
    'badge', u.badge);
end $$;

-- Kręcenie: wynik losuje serwer, z dwóch kliknięć naraz nagrodę daje tylko jedno.
create or replace function public.dk_wheel_spin(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u kasyno.users := kasyno.auth(p_token); prizes jsonb := kasyno.settings_all() -> 'wheelPrizes'; f int; amt bigint;
begin
  if not u.is_approved then perform kasyno.fail('Twoje konto czeka na akceptację administratora'); end if;
  if not kasyno.wheel_ok(prizes) then perform kasyno.fail('Darmowe koło jest chwilowo niedostępne'); end if;
  f := kasyno.rand_int(jsonb_array_length(prizes));
  amt := round((prizes ->> f)::numeric * 100)::bigint;
  -- czas sprawdza ten sam UPDATE, który go zapisuje: z dwóch kliknięć naraz nagrodę daje tylko jedno
  update kasyno.users set last_wheel = now(), last_wheel_amount = amt
  where id = u.id and (last_wheel is null or last_wheel <= now() - interval '24 hours');
  if not found then perform kasyno.fail('Darmowe kręcenie już wykorzystane. Następne jest 24 godziny po poprzednim.'); end if;
  perform kasyno.adjust(u.id, amt, 'bonus', 'Darmowe koło', null);
  return jsonb_build_object('field', f, 'amount', amt, 'prizes', prizes, 'user', kasyno.user_json(u.id));
end $$;

create or replace function public.dk_config(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s jsonb := kasyno.settings_all();
begin
  return jsonb_build_object(
    'minBet', s->'minBet', 'maxBet', s->'maxBet',
    'registrationOpen', s->'registrationOpen', 'hourlyBonus', s->'hourlyBonus', 'dailyBonus', s->'dailyBonus',
    'weeklyBonus', s->'weeklyBonus', 'monthlyBonus', s->'monthlyBonus', 'prestigeCost', s->'prestigeCost', 'prestigeReward', s->'prestigeReward', 'achRewardMult', s->'achRewardMult',
    'rakebackPct', s->'rakebackPct', 'rakebackRates', kasyno.rakeback_rates(),
    'wheelPrizes', case when kasyno.wheel_ok(s->'wheelPrizes') then s->'wheelPrizes' end,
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

create or replace function public.dk_admin_settings(p_token text default null, p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a kasyno.users := kasyno.auth_admin(p_token); k text; v jsonb; n numeric; s jsonb;
        gk text; gv jsonb; mn numeric; mx numeric; newgl jsonb; lim record;
begin
  if p_settings is not null then
    for k, v in select * from jsonb_each(p_settings) loop
      if k in ('registrationOpen', 'requireApproval', 'adsEnabled', 'adsTest', 'adsRewardEnabled') then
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
      elsif k = 'wheelPrizes' then
        if not kasyno.wheel_ok(v) then perform kasyno.fail('Darmowe koło: na każdym z 10 pól pełna kwota od 500 do 1000 ŻK'); end if;
        insert into kasyno.settings values (k, v) on conflict (key) do update set value = excluded.value;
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

-- Uprawnienia jak przy pozostałych funkcjach dk_* (zastąpione funkcje zachowują swoje).
revoke all on function public.dk_wheel_spin(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then grant execute on function public.dk_wheel_spin(text) to anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.dk_wheel_spin(text) to authenticated; end if;
end $$;

notify pgrst, 'reload schema';
commit;
