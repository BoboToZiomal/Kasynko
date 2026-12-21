/* Piekielny Wyścig – podgląd całej rundy (race-scena.html). Udaje serwer: anim = sha256('podglad:' + runda),
   kolejność ważona 30/22/17/13/10/8 z tego samego skrótu. Parametry: ?round=N, ?t=ms (zatrzymany czas rundy), ?order=314265,
   ?low=1 (niska jakość), ?ui=0. Do zrzutów: window.__scn.seek(ms), .info(). */
import { createRaceScene } from './scene.js';
import { TIMING, RACE_START } from './camera.js';
import { VARIANTS } from './variants.js';

const q = new URLSearchParams(location.search);
const cv = document.getElementById('cv');
const sc = createRaceScene(cv, { low: q.get('low') === '1' });
if (q.get('ui') === '0') { document.getElementById('ui').style.display = 'none'; document.getElementById('hud').style.display = 'none'; }

async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function weightedOrder(hex) {
  const W = { 1: 30, 2: 22, 3: 17, 4: 13, 5: 10, 6: 8 }, rest = [1, 2, 3, 4, 5, 6], out = [];
  let k = 0;
  while (rest.length > 1) {
    const tot = rest.reduce((s, h) => s + W[h], 0), r = parseInt(hex.slice(k, k + 6), 16) % tot; k += 6;
    let acc = 0, i = 0; while ((acc += W[rest[i]]) <= r) i++;
    out.push(rest.splice(i, 1)[0]);
  }
  return [...out, rest[0]];
}

let round = +(q.get('round') || 1), t = +(q.get('t') || 0), playing = !q.has('t');
async function load() {
  const anim = await sha('podglad:' + round);
  const order = q.get('order') ? q.get('order').split('').map(Number) : weightedOrder(anim.slice(8));
  sc.setRound({ roundId: round, anim, order });
}
await load();

const time = document.getElementById('time'), hud = document.getElementById('hud');
function resize() { sc.resize(innerWidth, innerHeight); }
addEventListener('resize', resize); resize();

const standButton = document.getElementById('stands');
let standView = q.get('stands') === '1';
function showStands(on) {
  standView = on;
  standButton.setAttribute('aria-pressed', String(on));
}
showStands(standView);
standButton.onclick = () => {
  if (!standView && t >= RACE_START + TIMING.RACE) t = RACE_START;
  showStands(!standView);
};
let last = performance.now(), fpsN = 0, fpsT = 0, fps = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (playing) { t += dt * 1000; if (t >= TIMING.CYCLE) { t = 0; round++; load(); } }
  if (standView && t >= RACE_START + TIMING.RACE) showStands(false);
  sc.frame(t, playing ? dt : 0, standView);
  fpsN++; fpsT += dt; if (fpsT > 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
  time.value = t;
  const inf = sc.info(t), r = sc.race;
  const phase = t < TIMING.BET ? 'zakłady' : t < RACE_START ? 'bramki' : t < RACE_START + TIMING.RACE ? 'bieg' : 'podium';
  hud.innerHTML = `<b>Runda ${round}</b> · ${phase} · ${(t / 1000).toFixed(1)} s · ${fps.toFixed(0)} fps`
    + (r ? `<br>Serwer: ${r.order.join('-')} · zmiany prowadzenia: ${r.leadChanges}` : '')
    + (inf.ranks ? `<ol>${inf.ranks.map((h) => `<li>${VARIANTS[h].name}${inf.finished.includes(h) ? ' ✓' : ''}</li>`).join('')}</ol>` : '');
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

document.getElementById('play').onclick = (e) => { playing = !playing; e.target.textContent = playing ? 'Pauza' : 'Graj'; };
time.oninput = () => { t = +time.value; };
document.querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => { showStands(false); const j = b.dataset.jump; t = j === 'fin' ? RACE_START + sc.race.slowFrom - 400 : +j; }));
document.getElementById('next').onclick = () => { round++; t = 0; load(); };
window.__scn = {
  renderer: sc.renderer, sc,
  seek: (ms) => { t = ms; playing = false; sc.frame(t, 0, standView); },
  info: () => ({ t, round, order: sc.race?.order, finishMs: sc.race?.finishMs, slowFrom: sc.race?.slowFrom, ...sc.info(t) }),
  get fps() { return fps; },
  setRound: async (n) => { round = n; await load(); },
};
