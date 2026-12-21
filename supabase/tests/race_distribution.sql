-- Piekielny Wyścig – rozkład wyników: milion biegów funkcją kasyno.race_draw() (ok. 2 min), udział zwycięstw vs tabela, zwrot zakładów.
-- Tylko na bazie testowej: psql -d <baza> -f supabase/tests/race_distribution.sql
\timing on
create temp table res(n int, o int[]);
do $$ declare i int; sd text;
begin
  for i in 0..999999 loop
    if i % 1000 = 0 then sd := kasyno.new_seed(); end if;
    perform kasyno.fair_start(sd, 'race', i);
    insert into res values (i, kasyno.race_draw());
  end loop;
  perform kasyno.fair_stop();
end $$;
select 'wygrane', h, count(*) filter (where o[1] = h) * 100.0 / count(*) pct,
       (array[30,22,17,13,10,8])[h] tab,
       round(count(*) filter (where o[1] = h) * 100.0 / count(*) - (array[30,22,17,13,10,8])[h], 3) roznica_pp,
       round(count(*) filter (where h in (o[1], o[2])) * 100.0 / count(*), 3) top2_pct
from res, generate_series(1, 6) h group by h order by h;
select 'poprawne permutacje', count(*) filter (where (select array_agg(x order by x) from unnest(o) x) = array[1,2,3,4,5,6]), count(*) from res;
-- zwrot (RTP) z wyników: zwycięzca, pierwsza dwójka, dokładna kolejność (średnio po wszystkich 30 parach)
select 'RTP win', h, round(avg(case when o[1] = h then kasyno.race_mult('win', h, null) else 0 end), 4) from res, generate_series(1,6) h group by h order by h;
select 'RTP place', h, round(avg(case when h in (o[1], o[2]) then kasyno.race_mult('place', h, null) else 0 end), 4) from res, generate_series(1,6) h group by h order by h;
select 'RTP exacta (min/śr/max po parach)', round(min(r), 4), round(avg(r), 4), round(max(r), 4) from (
  select a, b, avg(case when o[1] = a and o[2] = b then kasyno.race_mult('exacta', a, b) else 0 end) r
  from res, generate_series(1,6) a, generate_series(1,6) b where a <> b group by a, b) x;
