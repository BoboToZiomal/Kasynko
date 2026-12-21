// Piekielny Wyścig – zgodność animacji z serwerem: node tests/race-server.mjs <plik>
// Plik: wiersze „runda|kolejność|anim|ziarno” wygenerowane w bazie (kasyno.race_order, sha256(seed||':anim')).
// Dla każdego biegu: (1) Fair.raceOrder z ujawnionego ziarna daje tę samą kolejność co baza,
// (2) przebieg z sim.js kończy się dokładnie w tej kolejności (ranks na końcu fazy biegu i kolejność przekraczania mety),
// (3) wszyscy na mecie przed końcem fazy biegu (16 s).
import { readFileSync } from 'fs';
import { webcrypto } from 'crypto';
import vm from 'vm';
import { createRace, RACE } from '../docs/js/race3d/sim.js';

// fair.js to zwykły skrypt przeglądarki; poza przeglądarką (bez App) eksportuje Fair przez module.exports
const ctx = { crypto: webcrypto, TextEncoder, console, module: { exports: null } };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../docs/js/fair.js', import.meta.url), 'utf8'), ctx);
const Fair = ctx.module.exports;
if (!Fair) throw new Error('Brak Fair w fair.js');

const rows = readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => /^\d+\|/.test(l)).map((l) => l.split('|'));
let n = 0, fairBad = 0, rankBad = 0, crossBad = 0, late = 0;
for (const [round, ord, anim, seed] of rows) {
  const order = ord.split('').map(Number);
  const rng = await Fair.makeRng(seed, 'race', round);
  const fo = await Fair.raceOrder(rng);
  if (fo.join('') !== ord) fairBad++;
  const R = createRace(anim, order);
  if (R.at(RACE.RACE_MS).ranks.join('') !== ord) rankBad++;
  // kolejność przekraczania mety w czasie (co 1/120 s)
  const crossed = [];
  for (let ms = 0; ms <= RACE.RACE_MS && crossed.length < 6; ms += 1000 / 120) {
    for (const p of R.at(ms).horses) if (p.x >= RACE.D && !crossed.includes(p.id)) crossed.push(p.id);
  }
  if (crossed.join('') !== ord) crossBad++;
  if (R.lastFinishMs > RACE.RACE_MS) late++;
  n++;
}
console.log(`biegów: ${n} · Fair ≠ baza: ${fairBad} · koniec ≠ baza: ${rankBad} · kolejność na linii mety ≠ baza: ${crossBad} · po czasie: ${late}`);
if (fairBad || rankBad || crossBad || late || !n) process.exit(1);
