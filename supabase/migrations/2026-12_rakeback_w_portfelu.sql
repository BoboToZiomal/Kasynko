-- Rakeback przeniesiony do Portfela (2026-12).
-- Uruchom raz w Supabase → SQL Editor. Idempotentny (create or replace), można puścić ponownie.
-- Zmienia tylko powiadomienie „Rakeback do odebrania”: tekst „Odbierz w Portfelu” i link #/wallet (otwiera portfel).
-- Ta sama treść jest już w supabase/schema.sql.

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
