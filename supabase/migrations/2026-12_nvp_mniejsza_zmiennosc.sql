-- Drezdenko kontra Chybice: mniejsza zmienność przy zwrocie ≈ 96% (2026-12).
-- Uruchom raz w Supabase → SQL Editor. Plik jest idempotentny (same create or replace), można go puścić ponownie.
-- Ta sama treść jest już w supabase/schema.sql.
--
-- Co się zmienia:
--   • wyższe wypłaty za linie i częstsze tanie symbole → wygrana w ~37% spinów (było ~30%), ≥ stawki w ~20% (było ~9%);
--   • rzadsze i mniejsze mnożniki bębnów żuli w grze podstawowej (Drezdenko ×2–×3, Chybice ×2–×5);
--   • bonus częściej (~1 na 180 spinów zamiast ~1 na 250), ale mniejszy (średnio ~30× zamiast ~95×);
--   • w bonusie Chybice mnożniki do ×10 (było do ×25), Drezdenko bez zmian ×2–×5;
--   • kupno bitki kosztuje 30× stawki (było 100×);
--   • w historii zakładu zapisuje się cena bonusu ('price'), żeby strona liczyła mnożnik względem właściwej ceny.
-- Zwrot (symulacja 20 mln spinów + 3 mln kupionych bonusów): Drezdenko ≈ 96,3%, Chybice ≈ 96,1%.

/** Wypłaty (× stawka całkowita) za 3, 4 i 5 symboli na linii. */
create or replace function kasyno.nv_pay() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"h1":[4.5,10,20],"h2":[3,7.5,15],"h3":[2.4,5,10],"h4":[1.7,3.8,7.5],
           "l1":[1,2,4],"l2":[0.75,1.7,3.5],"l3":[0.6,1.4,3],"l4":[0.45,1.1,2.5]}'::jsonb
$$;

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
