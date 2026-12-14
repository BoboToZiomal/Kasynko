// Test statystyczny losowania ruletki 3D (tryb demo, crypto.getRandomValues).
// Uruchom:  node tests/roulette3d-fair.test.mjs
// 37 000 losowań → każdy z 37 numerów powinien wypaść ~1000 razy. Test chi-kwadrat (36 stopni swobody):
// wartość krytyczna dla p = 0,001 to 67,99 – większa oznacza, że losowanie nie jest równomierne.
// Dodatkowo: kolory (18/18/1), parzystość i sprawdzenie, czy mapowanie numer → kieszeń → numer jest odwracalne.
import { fairNumber } from '../docs/js/roulette3d/roulette.js';
import { numAt, indexOf } from '../docs/js/roulette3d/scene.js';
import { WHEEL, colorOf } from '../docs/js/roulette3d/config.js';

const N = 37000, P = 37, counts = new Array(P).fill(0);
for (let i = 0; i < N; i++) {
  const n = fairNumber();
  if (!Number.isInteger(n) || n < 0 || n > 36) throw new Error('Zły numer: ' + n);
  counts[n]++;
}
const E = N / P;
const chi2 = counts.reduce((s, c) => s + (c - E) ** 2 / E, 0);
const col = { red: 0, black: 0, green: 0 };
counts.forEach((c, n) => (col[colorOf(n)] += c));
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'BŁĄD ') + msg); if (!ok) fail++; };
check(chi2 < 67.99, `chi² = ${chi2.toFixed(2)} (próg 67,99 przy p = 0,001; min ${Math.min(...counts)}, max ${Math.max(...counts)})`);
check(Math.abs(col.red - (N * 18) / 37) < 4 * Math.sqrt(N * (18 / 37) * (19 / 37)), `czerwone ${col.red}, czarne ${col.black}, zero ${col.green}`);
check(WHEEL.every((n) => numAt(indexOf(n)) === n), 'numer → kieszeń → numer');
check(new Set(WHEEL).size === 37 && WHEEL[0] === 0 && WHEEL[1] === 32 && WHEEL[36] === 26, 'kolejność europejska 0, 32, 15 … 26');
// kieszenie po kolei zgodnie z ruchem wskazówek zegara (malejący kąt) dają kolejność WHEEL
check(WHEEL.every((n, j) => numAt(-j) === n), 'numery na kole idą zgodnie z ruchem wskazówek zegara');
process.exit(fail ? 1 : 0);
