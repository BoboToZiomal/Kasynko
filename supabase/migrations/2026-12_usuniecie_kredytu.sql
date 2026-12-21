-- Wycofanie kredytów i skrócenie komunikatów o limitach rejestracji.
-- Uruchomić w całości. Powtórzenie nie zmienia zamkniętych wpisów ani sald.
begin;

create or replace function kasyno.settings_all() returns jsonb
language sql stable set search_path = '' as $$
  select '{"startBalance":100,"hourlyBonus":50,"dailyBonus":10,"weeklyBonus":50,"monthlyBonus":150,"minBet":0.5,"maxBet":1000,"registrationOpen":true,"gameLimits":{},"requireApproval":true,"maxAccountsPerDevice":1,"maxRegistrationsPerIp":3,"loansEnabled":false,"loanLateFeePct":0,"prestigeCost":100000,"prestigeReward":25000,"achRewardMult":1,"rakebackPct":1,"adsEnabled":false,"adsTest":false,"adsClient":"ca-pub-5399189990508356","adsSlot":"","adsRewardEnabled":false,"adsReward":20,"adsRewardDaily":5,"adsRewardGap":3,"disabledGames":[],"challengePrizes":{"mult":[2000,1000,500],"win":[2000,1000,500],"loss":[2000,1000,500]}}'::jsonb
         || coalesce((select jsonb_object_agg(key, value) from kasyno.settings
                      where key not in ('loansEnabled', 'loanLateFeePct')), '{}'::jsonb)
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
    'tokens', coalesce((select jsonb_object_agg(t.game, t.amount) from kasyno.game_tokens t where t.user_id = u.id and t.amount > 0), '{}'::jsonb),
    'unread', (select count(*) from kasyno.notifications n where n.user_id = u.id and n.read_at is null and n.kind <> 'loan' and n.link is distinct from '#/credit'),
    'ach', jsonb_build_object('n', (select count(*) from kasyno.user_achievements a where a.user_id = u.id),
                              'claim', (select count(*) from kasyno.user_achievements a where a.user_id = u.id and a.claimed_at is null)),
    'badge', u.badge);
end $$;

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
      perform kasyno.fail('Na tym urządzeniu jest już konto w kasynie. Zaloguj się na nie.');
    end if;
    lim := coalesce((s->>'maxRegistrationsPerIp')::int, 0);
    if v_ip is not null and lim > 0
       and (select count(*) from kasyno.access_log al where al.ip = v_ip and al.kind = 'register'
            and al.created_at > now() - interval '24 hours') >= lim then
      perform kasyno.fail('Z tej sieci założono dziś już za dużo kont. Spróbuj jutro.');
    end if;
  end if;
  uid := kasyno.create_user(p_username, p_password, false, first or not coalesce((s->>'requireApproval')::boolean, false));
  perform kasyno.log_access(uid, 'register', dev);
  return jsonb_build_object('token', kasyno.new_session(uid), 'user', kasyno.user_json(uid));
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

create or replace function kasyno.notif_json(p_uid bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'unread', (select count(*) from kasyno.notifications where user_id = p_uid and kind <> 'loan' and link is distinct from '#/credit' and read_at is null),
    'items', coalesce((select jsonb_agg(x order by x.id desc) from (
        select id, kind, title,
               case when kind = 'achievement' then
                 regexp_replace(body, '^Spłać kredyt (w terminie|w mniej niż godzinę)', 'Odznaka archiwalna')
               else body end as body,
               link, kasyno.ms(created_at) at, read_at is not null as read
        from kasyno.notifications where user_id = p_uid and kind <> 'loan' and link is distinct from '#/credit' order by id desc limit 30) x), '[]'::jsonb))
$$;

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
           {"code":"loan_repaid","name":"Wypłacalny","desc":"Odznaka archiwalna","icon":"🏦","r":"c","cat":"inne"},
           {"code":"loan_fast","name":"Szybki zwrot","desc":"Odznaka archiwalna","icon":"⚡","r":"r","cat":"inne"},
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
  left join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code'
  -- Zachowaj zdobyte odznaki, ich punkty i prawo do odbioru nagrody.
  where ua.code is not null or a.value->>'code' not in ('loan_repaid', 'loan_fast');
  select coalesce(sum(kasyno.ach_points(a.value->>'r')), 0) into pts
  from jsonb_array_elements(kasyno.ach_list()) a join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code';
  select value into ttl from jsonb_array_elements(kasyno.ach_titles()) where (value->>'from')::int <= pts order by (value->>'from')::int desc limit 1;
  select value into nxt from jsonb_array_elements(kasyno.ach_titles()) where (value->>'from')::int > pts order by (value->>'from')::int limit 1;
  return jsonb_build_object('list', list, 'points', pts,
    'maxPoints', (select sum((value->>'points')::int) from jsonb_array_elements(list)),
    'title', ttl->>'name', 'titleFrom', (ttl->>'from')::int, 'next', nxt, 'badge', u.badge,
    'toClaim', (select coalesce(sum(kasyno.ach_reward(a.value->>'r')), 0) from jsonb_array_elements(kasyno.ach_list()) a
                join kasyno.user_achievements ua on ua.user_id = p_uid and ua.code = a.value->>'code' and ua.claimed_at is null));
end $$;

-- KREDYTY: archiwum. Stare wersje strony nadal odpytują oba widoki.
create or replace function public.dk_credit_state(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth(p_token);
  return '{"enabled":false,"loan":null,"history":[],"lateFeePct":0,
           "credit":{"score":0,"limit":0,"rate":0,"level":{"name":"Archiwum","from":0},"levels":[],"next":null}}'::jsonb;
end $$;

create or replace function public.dk_admin_loans(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth_admin(p_token);
  return '{"loans":[],"levels":[],"lateFeePct":0,
           "stats":{"active":0,"overdue":0,"outstanding":0,"lent":0,"interest":0}}'::jsonb;
end $$;

-- Te same sygnatury dla zapisanych stron. Żadna operacja nie zmienia salda.
create or replace function public.dk_credit_request(p_token text default null, p_amount numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

create or replace function public.dk_credit_accept(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

create or replace function public.dk_credit_cancel(p_token text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

create or replace function public.dk_credit_repay(p_token text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

create or replace function public.dk_admin_loan_offer(p_token text default null, p_user_id bigint default null,
  p_amount numeric default null, p_rate numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth_admin(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

create or replace function public.dk_admin_loan_decide(p_token text default null, p_id bigint default null, p_action text default null,
  p_amount numeric default null, p_rate numeric default null, p_days int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasyno.auth_admin(p_token);
  perform kasyno.fail('Kredyty zostały wycofane.');
  return null;
end $$;

-- Po zastąpieniu wszystkich wywołujących usuń także wewnętrzne drogi rozliczeń.
drop function if exists kasyno.loans_tick(bigint);
drop function if exists kasyno.loan_pay(bigint, bigint, boolean);
drop function if exists kasyno.loan_brief(bigint);
drop function if exists kasyno.credit_state(bigint);
drop function if exists kasyno.loan_json(kasyno.loans);
drop function if exists kasyno.loan_interest(bigint, numeric);
drop function if exists kasyno.loan_terms_check(bigint, numeric, int);
drop function if exists kasyno.credit_json(bigint);
drop function if exists kasyno.credit_score(bigint);
drop function if exists kasyno.credit_levels();

-- Zachowaj kwoty, spłaty i historię. Zablokuj także spóźnione zapisy ze starych wywołań.
do $archive$
begin
  lock table kasyno.loans in access exclusive mode;
  update kasyno.loans
     set status = case when status = 'active' then 'forgiven' else 'cancelled' end,
         closed_at = now()
   where status in ('active', 'offered', 'pending');
  if not exists (select 1 from pg_constraint where conrelid = 'kasyno.loans'::regclass
                 and conname = 'loans_closed_only') then
    alter table kasyno.loans add constraint loans_closed_only
      check (status not in ('active', 'offered', 'pending'));
  end if;
end $archive$;

notify pgrst, 'reload schema';
commit;
