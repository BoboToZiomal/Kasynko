// Piekielny Wyścig – kontrola galopu (node tests/race-gait.mjs): zasięg IK, poślizg i wysokość kopyt w podporze, kopyta pod ziemią w locie, skoki między klatkami.
import assert from 'node:assert/strict';
import { pose, DIM, GAITS } from '../docs/js/race3d/gait.js';
const N = 4000, L = +(process.argv[2] || 0.82);
for (const [name, gait] of Object.entries(GAITS)) {
console.log('chód:', name);
const st = Object.fromEntries(gait.legs.map((l) => [l.id, { reach: 0, slip: 0, lift: 0, jump: 0, swingMinY: 9 }]));
let prev = null;
for (let i = 0; i <= N; i++) {
  const P = pose(i / N, { L, gait });
  for (const g of P.legs) {
    const s = st[g.id];
    s.reach = Math.max(s.reach, g.reach);
    if (g.stance) {
      const tx = (g.fore ? DIM.fore.x0 : DIM.hind.x0) + L / 2 - L * g.u;   // przesuw w podporze = L, czyli stride·duty
      s.slip = Math.max(s.slip, Math.abs(g.hoof.x - tx));
      s.lift = Math.max(s.lift, Math.abs(g.hoof.y - DIM.hoofH));
    } else s.swingMinY = Math.min(s.swingMinY, g.hoof.y);
    if (prev) {
      const q = prev.legs.find((x) => x.id === g.id);
      for (const k of ['knee', 'mid', 'fet', 'hoof']) s.jump = Math.max(s.jump, Math.hypot(g[k].x - q[k].x, g[k].y - q[k].y));
    }
  }
  prev = P;
}
for (const [id, s] of Object.entries(st)) {
  console.log(id, JSON.stringify(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, +v.toFixed(4)]))));
  if (L !== 0.82) continue; // alternatywne długości kroku są tylko diagnostyczne
  assert.ok(s.reach <= 1, name + ' ' + id + ' poza zasięgiem IK');
  assert.ok(s.slip < 1e-6 && s.lift < 1e-6, name + ' ' + id + ' utrata podparcia');
  assert.ok(s.jump < 0.003, name + ' ' + id + ' skok stawu');
}
}
// przejście stój → galop: bez skoków stawów między sąsiednimi wartościami stand
let sj = 0;
for (let i = 1; i <= 200; i++) { const a = pose(0.3, { stand: (i - 1) / 200 }), b = pose(0.3, { stand: i / 200 });
  a.legs.forEach((g, k) => { for (const key of ['knee', 'mid', 'fet', 'hoof']) sj = Math.max(sj, Math.hypot(g[key].x - b.legs[k][key].x, g[key].y - b.legs[k][key].y)); }); }
console.log('stój→galop: największy skok stawu na 1/200 przejścia', +sj.toFixed(4));
assert.ok(sj < 0.01, 'skok stawu przy przejściu do galopu');
