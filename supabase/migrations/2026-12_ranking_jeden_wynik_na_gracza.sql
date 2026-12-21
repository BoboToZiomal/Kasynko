-- TOP wygrane: jeden, najlepszy wynik na gracza (2026-12).
-- Uruchom raz w Supabase → SQL Editor. Idempotentny (create or replace), można puścić ponownie.
-- Zmienia tylko odczyt rankingu; nie rusza sald, zakładów ani żadnych danych.
-- Ta sama treść jest już w supabase/schema.sql.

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
