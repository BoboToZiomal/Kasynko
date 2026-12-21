// Piekielny Wyścig – test przebiegów (node tests/race-sim.mjs [n]): kolejność na mecie = serwer, bez cofania i skoków,
// zmiany prowadzenia, wszyscy na mecie przed końcem fazy biegu, determinizm (ten sam anim → to samo).
import { createHash } from 'crypto';
import { createRace, RACE } from '../docs/js/race3d/sim.js';

const n = +(process.argv[2] || 1000);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const W = [30, 22, 17, 13, 10, 8];
let bad = 0, back = 0, late = 0, fewLead = 0, maxJump = 0, minV = Infinity;
const lc = {}, leaderWin = { start: 0 }, gapsAtMid = [];
for (let i = 0; i < n; i++) {
  const anim = sha('seed' + i + ':anim');
  // kolejność ważona jak na serwerze (do testu wystarczy Math.random)
  const rest = [1, 2, 3, 4, 5, 6], order = [];
  while (rest.length) { const tot = rest.reduce((s, h) => s + W[h - 1], 0); let r = Math.random() * tot, k = 0; while ((r -= W[rest[k] - 1]) > 0) k++; order.push(rest.splice(k, 1)[0]); }
  const R = createRace(anim, order), R2 = createRace(anim, order);
  // meta: każdy koń dokładnie na D w swoim T, czasy rosną zgodnie z order
  for (let k = 0; k < 6; k++) {
    const h = order[k];
    if (Math.abs(R.x(h, 0) - 0) > 1e-9) bad++;
    if (k && !(R.T[h] > R.T[order[k - 1]])) bad++;
  }
  // przebieg co 1/60 s: droga rośnie, brak skoków, ten sam wynik w drugiej instancji
  const prev = {};
  for (let ms = 0; ms <= RACE.RACE_MS; ms += 1000 / 60) {
    const s = R.at(ms), s2 = R2.at(ms);
    for (const p of s.horses) {
      if (p.x !== s2.horses[p.id - 1].x) bad++;
      if (prev[p.id] !== undefined) {
        const d = p.x - prev[p.id];
        if (d < 0) back++;
        maxJump = Math.max(maxJump, d);
        if (ms > 1500 && ms < R.finishMs) minV = Math.min(minV, p.v / s.rate);
      }
      prev[p.id] = p.x;
    }
    if (Math.abs(ms - 8000) < 9) { const xs = s.horses.map((p) => p.x); gapsAtMid.push(Math.max(...xs) - Math.min(...xs)); }
  }
  const end = R.at(RACE.RACE_MS);
  if (end.ranks.join() !== order.join()) bad++;
  if (R.lastFinishMs > RACE.RACE_MS) late++;
  // ranks w chwili tuż po mecie zwycięzcy: zwycięzca pierwszy
  if (R.at(R.finishMs + 1).ranks[0] !== order[0]) bad++;
  lc[R.leadChanges] = (lc[R.leadChanges] || 0) + 1;
  if (R.leadChanges < 2) fewLead++;
  if (R.at(3000).leader === order[0]) leaderWin.start++;
}
gapsAtMid.sort((a, b) => a - b);
console.log({ races: n, bledy: bad, mniejNiz2Zmiany: fewLead, cofniecia: back, poKoncuFazy: late, maxSkokNaKlatke_m: +maxJump.toFixed(3), minPredkosc_ms: +minV.toFixed(2),
  zmianyProwadzenia: lc, zwyciezcaProwadziPo3s: leaderWin.start, rozrzutWPolowie_m: { med: +gapsAtMid[n >> 1].toFixed(1), max: +gapsAtMid[n - 1].toFixed(1) } });
if (bad || back || late || fewLead) process.exit(1);
