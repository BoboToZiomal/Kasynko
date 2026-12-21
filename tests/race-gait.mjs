// Piekielny Wyścig – kontrola galopu (node tests/race-gait.mjs): zasięg IK, poślizg i wysokość kopyt w podporze, kopyta pod ziemią w locie, skoki między klatkami.
import { pose, DIM, LEGS } from '../docs/js/race3d/gait.js';
const N = 4000, L = +(process.argv[2] || 0.82);
const st = Object.fromEntries(LEGS.map((l) => [l.id, { reach: 0, slip: 0, lift: 0, under: 9, jump: 0, swingMinY: 9 }]));
let prev = null;
for (let i = 0; i <= N; i++) {
  const P = pose(i / N, { L });
  for (const g of P.legs) {
    const s = st[g.id];
    s.reach = Math.max(s.reach, g.reach);
    if (g.stance) {
      const tx = (g.fore ? DIM.fore.x0 : DIM.hind.x0) + L / 2 - L * g.u;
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
for (const [id, s] of Object.entries(st)) console.log(id, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, +v.toFixed(4)])));
